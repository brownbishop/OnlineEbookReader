using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OnlineEbookReader.Server.Data;

namespace OnlineEbookReader.Server.Tests;

/// <summary>For what the in-memory database cannot show, such as unique names and simultaneous requests.</summary>
public sealed class PostgresFactAttribute : FactAttribute
{
    public PostgresFactAttribute()
    {
        if (ApiTests.Postgres == null) Skip = "Set TEST_POSTGRES to run this. See README.md.";
    }
}

/// <summary>Runs on an in-memory database, or on a new PostgreSQL database per test if TEST_POSTGRES is set.</summary>
public sealed class ApiTests : IDisposable
{
    public static readonly string? Postgres = Environment.GetEnvironmentVariable("TEST_POSTGRES") is { Length: > 0 } value ? value : null;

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
                services.AddDbContext<AppDbContext>(o =>
                {
                    if (Postgres == null) o.UseInMemoryDatabase(_root);
                    else o.UseNpgsql(new NpgsqlConnectionStringBuilder(Postgres) { Database = Path.GetFileName(_root), Pooling = false }.ToString());
                });
            });
        });
        if (Postgres != null) WithDatabase(db => db.Migrate());
    }

    private void WithDatabase(Action<DatabaseFacade> action)
    {
        using var scope = _factory.Services.CreateScope();
        action(scope.ServiceProvider.GetRequiredService<AppDbContext>().Database);
    }

    public void Dispose()
    {
        if (Postgres != null) WithDatabase(db => db.EnsureDeleted());
        _factory.Dispose();
        Directory.Delete(_root, recursive: true);
    }

    private HttpClient Client() =>
        _factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<HttpClient> SignedIn(string name)
    {
        var client = Client();
        var credentials = new { name, password = "Passw0rd!" };
        var signup = await client.PostAsJsonAsync("/api/auth/signup", credentials);
        signup.EnsureSuccessStatusCode();
        var token = (await signup.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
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

    private static Task<HttpResponseMessage> Login(HttpClient client, string name, string password) =>
        client.PostAsJsonAsync("/api/auth/login", new { name, password });

    [Fact]
    public async Task Login_ignores_spaces_around_the_name_and_limits_guessing()
    {
        await SignedIn("ana");
        await SignedIn("ben");
        var client = Client();
        Assert.Equal(HttpStatusCode.OK, (await Login(client, " ana ", "Passw0rd!")).StatusCode);

        for (var i = 0; i < 9; i++)
            Assert.Equal(HttpStatusCode.BadRequest, (await Login(client, "ana", "wrong")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(client, "ANA", "Passw0rd!")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(client, "ben", "Passw0rd!")).StatusCode);
    }

    [Theory]
    [InlineData("/", "no-cache")]
    [InlineData("/library", "no-cache")]
    [InlineData("/app.js", "no-cache")]
    [InlineData("/assets/app-1a2b.js", "immutable")]
    public async Task Only_files_that_never_change_are_cached(string path, string expected)
    {
        Directory.CreateDirectory(Path.Combine(_root, "wwwroot", "assets"));
        File.WriteAllText(Path.Combine(_root, "wwwroot", "assets", "app-1a2b.js"), "app");
        File.WriteAllText(Path.Combine(_root, "wwwroot", "index.html"), "home");
        var request = new HttpRequestMessage(HttpMethod.Get, path) { Headers = { { "Accept-Encoding", "gzip" } } };
        var response = await Client().SendAsync(request);
        Assert.Contains(expected, response.Headers.CacheControl!.ToString());
        Assert.Equal("gzip", Assert.Single(response.Content.Headers.ContentEncoding));
    }

    [PostgresFact]
    public async Task Names_that_differ_only_in_case_or_spaces_are_the_same_user()
    {
        var ana = await SignedIn("ana");
        foreach (var name in new[] { "ana", "Ana", " ana " })
        {
            var response = await Client().PostAsJsonAsync("/api/auth/signup", new { name, password = "Passw0rd!" });
            Assert.Equal("User already exists", await response.Content.ReadAsStringAsync());
        }
        Assert.Equal(HttpStatusCode.OK, (await Login(ana, "ANA", "Passw0rd!")).StatusCode);
    }

    [PostgresFact]
    public async Task Simultaneous_signups_and_uploads_all_work()
    {
        var users = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => SignedIn($"user{i}")));
        await Task.WhenAll(Enumerable.Range(0, 8).Select(i => UploadBook(users[0], $"Book {i}")));
        Assert.Equal(8, (await users[0].GetFromJsonAsync<JsonElement>("/api/books")).GetArrayLength());

        var sameName = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ =>
            Client().PostAsJsonAsync("/api/auth/signup", new { name = "same", password = "Passw0rd!" })));
        Assert.Single(sameName, x => x.IsSuccessStatusCode);
        Assert.All(sameName, x => Assert.True((int)x.StatusCode < 500));
    }

    [PostgresFact]
    public async Task Updating_an_old_database_keeps_books_with_their_owner()
    {
        const string before = "20251116180735_AddBookProgressAsDecimal";
        void Migrate(string? target) => WithDatabase(db => db.GetService<IMigrator>().Migrate(target));
        void Sql(string sql) => WithDatabase(db => db.ExecuteSqlRaw(sql));
        Migrate(before);
        Sql("""
            INSERT INTO "Users" ("Id", "Name", "Email", "PassowrdHash", "BookIds") VALUES
                (1, 'ana ', '', '', ARRAY[2, 7]), (2, 'ben', '', '', ARRAY[3]), (3, 'Ben', '', '', ARRAY[]::int[]);
            INSERT INTO "Books" ("Id", "Title", "Author", "Description", "CoverImageUrl", "FileUrl")
                SELECT id, 'Book ' || id, '', '', '', '' FROM unnest(ARRAY[2, 3, 7, 8]) id;
            """);

        Assert.Contains("\"ben\" (id 2), \"Ben\" (id 3)", Assert.Throws<PostgresException>(() => Migrate(null)).MessageText);
        Sql("""DELETE FROM "Users" WHERE "Id" = 3""");
        Migrate(null);

        List<(int, int?)> Owners()
        {
            using var scope = _factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Books.OrderBy(x => x.Id)
                .Select(x => new { x.Id, x.UserId }).AsEnumerable().Select(x => (x.Id, x.UserId)).ToList();
        }
        List<(int, int?)> expected = [(2, 1), (3, 2), (7, 1), (8, null)];
        Assert.Equal(expected, Owners());
        Assert.Equal(9, await UploadBook(await SignedIn("cy"), "New"));

        Migrate(before);
        Migrate(null);
        Assert.Equal([.. expected, (9, 3)], Owners());
    }
}
