using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.JsonWebTokens;
using OnlineEbookReader.Server.Models;
using OnlineEbookReader.Server.Data;
using VersOne.Epub;

namespace OnlineEbookReader.Server.Controllers
{
    [Authorize]
    [ApiController]
    [Route("api/[controller]")]
    public class BooksController : ControllerBase
    {
        private const long MaxFileSize = 100 * 1024 * 1024;

        private readonly AppDbContext _context;
        private readonly IWebHostEnvironment _env;

        private readonly ILogger<BooksController> _logger;

        public BooksController(IWebHostEnvironment env, AppDbContext context, ILogger<BooksController> logger)
        {
            _logger = logger;
            _env = env;
            _context = context;
        }

        private string? Username => User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        // Every endpoint goes through this, so nobody can reach another user's books
        private IQueryable<Book> OwnBooks()
        {
            var username = Username;
            return _context.Books.Where(x => _context.Users.Any(u => u.Id == x.UserId && u.Name == username));
        }

        // GET: BooksController
        [HttpGet(Name = "GetBooks")]
        public IEnumerable<Book> GetBooks()
        {
            return OwnBooks().ToArray();
        }

        [HttpGet("{id}")]
        public ActionResult<Book> GetBookById(int id)
        {
            var book = OwnBooks().FirstOrDefault(x => x.Id == id);
            if (book == null)
                return BadRequest("Book not found");

            return book;
        }

        [HttpGet("download/{id}")]
        public ActionResult DownloadBookById(int id)
        {
            var book = OwnBooks().FirstOrDefault(x => x.Id == id);
            if (book == null)
                return BadRequest("Book not found");

            if (!System.IO.File.Exists(book.FileUrl))
                return BadRequest($"No file associated with book {book.Title}");

            return File(System.IO.File.OpenRead(book.FileUrl), "application/octet-stream", Path.GetFileName(book.FileUrl));
        }

        [HttpGet("downloadcover/{id}")]
        public ActionResult DownloadBookCoverById(int id)
        {
            var book = OwnBooks().FirstOrDefault(x => x.Id == id);
            if (book == null)
                return BadRequest("Book not found");

            if (!System.IO.File.Exists(book.CoverImageUrl))
                return BadRequest($"No file associated with book {book.Title}");

            // A book's cover never changes and ids are not reused
            Response.Headers.CacheControl = "private, max-age=604800, immutable";
            Response.Headers.Vary = "Authorization";
            return File(System.IO.File.OpenRead(book.CoverImageUrl), "application/octet-stream", Path.GetFileName(book.FileUrl));
        }

        [HttpGet]
        [Route("search")]
        public IEnumerable<Book> GetBookByTitleOrAuthor(string searchParam) {
            var search = searchParam.ToLower();
            return OwnBooks().Where(x =>
                    x.Title.ToLower().Contains(search)
                    || x.Author.ToLower().Contains(search)
                    || x.Description.ToLower().Contains(search)).ToArray();
        }

        [HttpPost("Upload")]
        // Leaves room for the multipart framing around a file of MaxFileSize
        [RequestSizeLimit(MaxFileSize + 1024 * 1024)]
        [RequestFormLimits(MultipartBodyLengthLimit = MaxFileSize + 1024 * 1024)]
        public async Task<IActionResult> Post(IFormFile file)
        {
            var username = Username;
            var user = _context.Users.FirstOrDefault(x => x.Name == username);
            if (user == null)
            {
                return BadRequest("failed to find user in database");
            }

            if (file == null || file.Length == 0)
                return BadRequest("No file uploaded");

            if (file.Length > MaxFileSize)
                return BadRequest("File is too large. Maximum size is 100 MB.");

            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (fileExtension != ".epub" && fileExtension != ".epub3")
                return BadRequest("File format not supported, please upload epub files next time!");

            var uniqueFileName = $"{Guid.NewGuid()}{fileExtension}";
            // Outside wwwroot, so files are only reachable through the authorized endpoints
            var uploadsPath = Path.Combine(_env.ContentRootPath, "uploads");

            if (!Directory.Exists(uploadsPath))
            {
                Directory.CreateDirectory(uploadsPath);
            }
            var filePath = Path.Combine(uploadsPath, uniqueFileName);

            await using (var stream = new FileStream(filePath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            Book book = new Book {
                UserId = user.Id,
                FileUrl = filePath,
            };
            byte[]? cover = null;
            try
            {
                using EpubBookRef bookRef = EpubReader.OpenBook(filePath);
                book.Author = bookRef.Author;
                book.Description = bookRef.Description ?? "";
                book.Title = string.IsNullOrWhiteSpace(bookRef.Title)
                    ? Path.GetFileNameWithoutExtension(file.FileName)
                    : bookRef.Title;
                cover = ReadCover(bookRef);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Rejected an upload that could not be read as an EPUB");
                System.IO.File.Delete(filePath);
                return BadRequest("This file could not be read as an EPUB. It may be damaged.");
            }

            try
            {
                if (cover != null) {
                    book.CoverImageUrl = Path.Combine(uploadsPath, $"{Guid.NewGuid()}.png");
                    await System.IO.File.WriteAllBytesAsync(book.CoverImageUrl, cover);
                }

                _context.Books.Add(book);
                await _context.SaveChangesAsync();
            }
            catch
            {
                // Without a saved book nothing would ever remove these files
                System.IO.File.Delete(filePath);
                if (book.HasCover) System.IO.File.Delete(book.CoverImageUrl);
                throw;
            }
            return Ok(book);
        }

        // A broken cover should not stop the book itself from being added
        private byte[]? ReadCover(EpubBookRef bookRef)
        {
            try
            {
                return bookRef.ReadCover();
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not read the cover of an uploaded EPUB");
                return null;
            }
        }

        [HttpDelete("{id}")]
        public async Task<IActionResult> DeleteBook(int id)
        {
            var book = OwnBooks().FirstOrDefault(x => x.Id == id);
            if (book == null)
            {
                return BadRequest("Book not found");
            }

            // Delete the book files
            if (!string.IsNullOrEmpty(book.FileUrl) && System.IO.File.Exists(book.FileUrl))
            {
                System.IO.File.Delete(book.FileUrl);
            }

            if (!string.IsNullOrEmpty(book.CoverImageUrl) && System.IO.File.Exists(book.CoverImageUrl))
            {
                System.IO.File.Delete(book.CoverImageUrl);
            }

            // Delete book from database
            _context.Books.Remove(book);
            await _context.SaveChangesAsync();

            return Ok("Book deleted successfully");
        }

        [HttpPost("{id}/progress")]
        public async Task<IActionResult> UpdateBookProgress(int id, [FromBody] ProgressRequest progressData)
        {
            var book = OwnBooks().FirstOrDefault(x => x.Id == id);
            if (book == null)
            {
                return BadRequest("Book not found");
            }

            try
            {
                book.Progress = progressData.Progress;
                await _context.SaveChangesAsync();
                return Ok(new { message = "Progress updated successfully", progress = book.Progress });
            }
            catch (Exception ex)
            {
                return BadRequest($"Failed to update progress: {ex.Message}");
            }
        }

    }
}
