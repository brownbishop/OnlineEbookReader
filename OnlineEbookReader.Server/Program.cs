using Microsoft.EntityFrameworkCore;
using OnlineEbookReader.Server.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using OnlineEbookReader.Server.Models;
using System.IO.Compression;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.ResponseCompression;

var builder = WebApplication.CreateBuilder(args);

// Secrets are not kept in appsettings.json; see README.md for how to set them
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
var jwtSecret = builder.Configuration["Jwt:Secret"];
if (string.IsNullOrEmpty(connectionString) || Encoding.UTF8.GetByteCount(jwtSecret ?? "") < 32)
{
    throw new InvalidOperationException(
        "Set ConnectionStrings:DefaultConnection and Jwt:Secret (at least 32 characters) with "
        + "'dotnet user-secrets' or environment variables. See README.md.");
}

// Add services to the container.

// Learn more about configuring OpenAPI at https://aka.ms/aspnet/openapi
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddOpenApi();

builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseNpgsql(connectionString));

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
   .AddJwtBearer(options =>
   {
       options.TokenValidationParameters = new TokenValidationParameters
       {
           ValidateIssuer = true,
           ValidateAudience = true,
           ValidateLifetime = true,
           ValidateIssuerSigningKey = true,
           ValidIssuer = "OnlineEbookReader.issuer.com",
           ValidAudience = "OnlineEbookReader.audience",
           IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret!))
       };
   });

builder.Services.AddAuthorization();

// Login attempts, counted per username and address so that guessing cannot lock the owner out from elsewhere
builder.Services.AddSingleton(PartitionedRateLimiter.Create<string, string>(key =>
    RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
    {
        PermitLimit = 10,
        Window = TimeSpan.FromMinutes(5),
    })));

// Only the website's own files: compressing API responses over HTTPS can leak secrets in them
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.MimeTypes = ["text/html", "text/css", "text/javascript", "image/svg+xml"];
});
builder.Services.Configure<BrotliCompressionProviderOptions>(options => options.Level = CompressionLevel.Optimal);

builder.Services.AddControllers();

var app = builder.Build();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();

if (!app.Environment.IsDevelopment())
{
    // Books are rendered in same-origin frames that inherit this policy, so it stops
    // scripts inside an EPUB from reading the reader's auth token
    app.Use((context, next) =>
    {
        context.Response.Headers.ContentSecurityPolicy = "script-src 'self'; object-src 'none'; base-uri 'self'";
        return next();
    });
}

// Older versions stored books and covers in wwwroot/uploads; never serve those as static files
app.Use((context, next) =>
{
    var firstSegment = (context.Request.Path.Value ?? "")
        .Split(['/', '\\'], StringSplitOptions.RemoveEmptyEntries)
        .FirstOrDefault();
    if (string.Equals(firstSegment, "uploads", StringComparison.OrdinalIgnoreCase))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return Task.CompletedTask;
    }
    return next();
});

app.UseResponseCompression();
app.UseDefaultFiles();

// Files in assets have a hash of their content in their name; anything else can change with a new version
var staticFiles = new StaticFileOptions
{
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl =
        ctx.Context.Request.Path.StartsWithSegments("/assets") ? "public, max-age=31536000, immutable" : "no-cache"
};
app.UseStaticFiles(staticFiles);

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

// Fallback to index.html for client-side routing (must be last)
app.MapFallbackToFile("/index.html", staticFiles);

app.Run();

public partial class Program { }
