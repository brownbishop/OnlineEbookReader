using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using OnlineEbookReader.Server.Data;

namespace OnlineEbookReader.Server.Tests;

public sealed class ApiTests : IDisposable
{
    private readonly string _root = Directory.CreateTempSubdirectory("ebook-tests").FullName;
    private readonly WebApplicationFactory<Program> _factory;

    public ApiTests()
    {
        Directory.CreateDirectory(Path.Combine(_root, "wwwroot", "uploads"));
        File.WriteAllText(Path.Combine(_root, "wwwroot", "uploads", "1.png"), "cover");
        File.WriteAllText(Path.Combine(_root, "wwwroot", "app.js"), "app");

        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Production");
            builder.UseContentRoot(_root);
            builder.UseWebRoot(Path.Combine(_root, "wwwroot"));
            builder.UseSetting("ConnectionStrings:DefaultConnection", "Host=unused");
            builder.UseSetting("Jwt:Secret", new string('s', 32));
            builder.ConfigureServices(services =>
            {
                services.Remove(services.Single(d => d.ServiceType == typeof(IDbContextOptionsConfiguration<AppDbContext>)));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(_root));
            });
        });
    }

    public void Dispose()
    {
        _factory.Dispose();
        Directory.Delete(_root, recursive: true);
    }

    private HttpClient Client() =>
        _factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<HttpClient> SignedIn(string name)
    {
        var client = Client();
        var credentials = new { name, password = "Passw0rd!" };
        (await client.PostAsJsonAsync("/api/auth/signup", credentials)).EnsureSuccessStatusCode();
        var login = await client.PostAsJsonAsync("/api/auth/login", credentials);
        var token = (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private static byte[] Epub(string title)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create))
        {
            void Add(string path, string text)
            {
                using var writer = new StreamWriter(zip.CreateEntry(path).Open());
                writer.Write(text);
            }
            Add("mimetype", "application/epub+zip");
            Add("META-INF/container.xml", """<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>""");
            Add("c.opf", $"""<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">x</dc:identifier><dc:title>{title}</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="nav"/></spine></package>""");
            Add("nav.xhtml", """<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="nav.xhtml">One</a></li></ol></nav></body></html>""");
        }
        return buffer.ToArray();
    }

    private static Task<HttpResponseMessage> Upload(HttpClient client, byte[] content, string fileName) =>
        client.PostAsync("/api/books/upload", new MultipartFormDataContent { { new ByteArrayContent(content), "file", fileName } });

    private static async Task<int> UploadBook(HttpClient client, string title)
    {
        var response = await Upload(client, Epub(title), "book.EPUB");
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    [Fact]
    public async Task Books_are_private_to_their_owner()
    {
        var ana = await SignedIn("ana");
        var ben = await SignedIn("ben");
        var id = await UploadBook(ana, "Secret Diary");

        Assert.Contains("Secret Diary", await ana.GetStringAsync("/api/books/search?searchParam=secret"));
        Assert.Equal("[]", await ben.GetStringAsync("/api/books/search?searchParam=secret"));
        Assert.Equal("[]", await ben.GetStringAsync("/api/books"));
        Assert.Equal(HttpStatusCode.BadRequest, (await ben.GetAsync($"/api/books/download/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ben.DeleteAsync($"/api/books/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync($"/api/books/download/{id}")).StatusCode);
    }

    [Fact]
    public async Task Clients_cannot_point_a_book_at_a_server_path_or_see_one()
    {
        var ana = await SignedIn("ana");
        var create = await ana.PostAsJsonAsync("/api/books", new { id = 99, title = "x", fileUrl = "/etc/passwd" });
        Assert.Equal(HttpStatusCode.MethodNotAllowed, create.StatusCode);

        await UploadBook(ana, "Mine");
        Assert.DoesNotContain(_root, await ana.GetStringAsync("/api/books"));
    }

    [Theory]
    [InlineData("/uploads/1.png")]
    [InlineData("/Uploads/1.png")]
    [InlineData("//uploads/1.png")]
    [InlineData("/%75ploads/1.png")]
    public async Task Old_public_uploads_are_not_served(string path)
    {
        var client = Client();
        Assert.Equal("app", await client.GetStringAsync("/app.js"));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(new Uri("https://localhost" + path))).StatusCode);
    }

    [Fact]
    public async Task Damaged_epub_is_explained_and_not_kept()
    {
        var ana = await SignedIn("ana");
        var response = await Upload(ana, [1, 2, 3], "broken.epub");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("could not be read", await response.Content.ReadAsStringAsync());
        Assert.Empty(Directory.GetFiles(Path.Combine(_root, "uploads")));
    }

    [Fact]
    public async Task Progress_keeps_decimals_and_rejects_impossible_values()
    {
        var ana = await SignedIn("ana");
        var id = await UploadBook(ana, "Long Book");
        (await ana.PostAsJsonAsync($"/api/books/{id}/progress", new { progress = 42.1234 })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PostAsJsonAsync($"/api/books/{id}/progress", new { progress = 101 })).StatusCode);

        var book = await ana.GetFromJsonAsync<JsonElement>($"/api/books/{id}");
        Assert.Equal(42.1234m, book.GetProperty("progress").GetDecimal());
    }
}
