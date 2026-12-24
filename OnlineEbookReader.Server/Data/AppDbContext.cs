using Microsoft.EntityFrameworkCore;
using OnlineEbookReader.Server.Models;
namespace OnlineEbookReader.Server.Data {
    public class AppDbContext : DbContext {
        public AppDbContext(DbContextOptions<AppDbContext> options)
            : base(options)
        {}

        public DbSet<Book> Books {get; set; }
        public DbSet<User> Users {get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            // citext compares without regard to case, so "Ana" and "ana" are the same user
            modelBuilder.HasPostgresExtension("citext");
            modelBuilder.Entity<User>().Property(x => x.Name).HasColumnType("citext");
            modelBuilder.Entity<User>().HasIndex(x => x.Name).IsUnique();
            modelBuilder.Entity<Book>().HasOne<User>().WithMany().HasForeignKey(x => x.UserId);
        }
    }

}

