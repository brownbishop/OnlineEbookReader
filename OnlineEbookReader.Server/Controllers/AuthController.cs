using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using OnlineEbookReader.Server.Data;
using OnlineEbookReader.Server.Models;
using static BCrypt.Net.BCrypt;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    // Checked when a username does not exist, so the response time does not give that away
    private static readonly string UnknownUserHash = HashPassword(Guid.NewGuid().ToString());

    private readonly AppDbContext _context;
    private readonly IConfiguration _configuration;
    private readonly PartitionedRateLimiter<string> _loginLimiter;

    public AuthController(AppDbContext context, IConfiguration configuration, PartitionedRateLimiter<string> loginLimiter)
    {
        _context = context;
        _configuration = configuration;
        _loginLimiter = loginLimiter;
    }

    [HttpPost("login")]
    public IActionResult Login([FromBody] UserLogin user)
    {
        var name = user.Name.Trim();
        using var lease = _loginLimiter.AttemptAcquire($"{HttpContext.Connection.RemoteIpAddress} {name.ToLowerInvariant()}");
        if (!lease.IsAcquired)
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, "Too many sign-in attempts. Try again in a few minutes.");
        }

        var dbUser = _context.Users.FirstOrDefault(x => x.Name == name);
        var passwordMatches = Verify(user.Password, dbUser?.PassowrdHash ?? UnknownUserHash);
        if (dbUser == null || !passwordMatches)
        {
            return BadRequest("incorrect username or password");
        }

        return Ok(new { token = GenerateJwtToken(dbUser.Name) });
    }

    [HttpPost("signup")]
    public IActionResult Signup([FromBody] UserLogin user)
    {
        var name = user.Name.Trim();
        if (name == "" || user.Password.Length < 8)
        {
            return BadRequest("A username and a password of at least 8 characters are required");
        }

        if (_context.Users.Any(x => x.Name == name))
        {
            return BadRequest("User already exists");
        }

        _context.Users.Add(new User { Name = name, PassowrdHash = HashPassword(user.Password) });
        try
        {
            _context.SaveChanges();
        }
        // Someone else took the name since it was checked
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return BadRequest("User already exists");
        }

        return Ok(new { token = GenerateJwtToken(name) });
    }

    private string GenerateJwtToken(string username)
    {
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, username),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString())
        };

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_configuration["Jwt:Secret"]!));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            issuer: "OnlineEbookReader.issuer.com",
            audience: "OnlineEbookReader.audience",
            claims: claims,
            expires: DateTime.UtcNow.AddDays(7),
            signingCredentials: creds);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
