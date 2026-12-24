using System.Text.Json.Serialization;

namespace OnlineEbookReader.Server.Models
{
    public class Book
    {
        public int Id { get; set; }
        // Null only for books that had no owner when this column was added; nobody can open those
        [JsonIgnore]
        public int? UserId { get; set; }
        public string Title { get; set; } = "";
        public string Author { get; set; } = "";
        public string Description { get; set; } = "";
        // Paths on the server: never sent to or accepted from clients
        [JsonIgnore]
        public string CoverImageUrl { get; set; } = "";
        [JsonIgnore]
        public string FileUrl { get; set; } = "";
        public decimal Progress { get; set; } = 0;
        public bool HasCover => CoverImageUrl != "";
    }
}
