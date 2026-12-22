using System.ComponentModel.DataAnnotations;

namespace OnlineEbookReader.Server.Models
{
    public class ProgressRequest
    {
        [Range(0, 100)]
        public decimal Progress { get; set; } = 0;
    }
}
