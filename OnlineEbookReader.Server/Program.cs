using Microsoft.EntityFrameworkCore;
using OnlineEbookReader.Server.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using OnlineEbookReader.Server.Models;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.StaticFiles;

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

app.UseDefaultFiles();

// Serve static files with proper cache headers
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        // Cache static assets (JS, CSS, images) for 1 year
        if (ctx.File.Name.EndsWith(".js") || 
            ctx.File.Name.EndsWith(".css") || 
            ctx.File.Name.EndsWith(".jpg") || 
            ctx.File.Name.EndsWith(".png") || 
            ctx.File.Name.EndsWith(".svg"))
        {
            ctx.Context.Response.Headers.Append("Cache-Control", "public, max-age=31536000, immutable");
        }
        // Don't cache HTML files
        else if (ctx.File.Name.EndsWith(".html"))
        {
            ctx.Context.Response.Headers.Append("Cache-Control", "no-cache, no-store, must-revalidate");
            ctx.Context.Response.Headers.Append("Pragma", "no-cache");
            ctx.Context.Response.Headers.Append("Expires", "0");
        }
    }
});

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

// Fallback to index.html for client-side routing (must be last)
app.MapFallbackToFile("/index.html");

app.Run();

public partial class Program { }
