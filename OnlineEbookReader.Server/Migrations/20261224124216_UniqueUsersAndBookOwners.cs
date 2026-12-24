using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineEbookReader.Server.Migrations
{
    /// <inheritdoc />
    public partial class UniqueUsersAndBookOwners : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Which account keeps a name, or a book, is not something to guess: stop and let the owner of the database decide
            migrationBuilder.Sql("""
                DO $$
                DECLARE clash text;
                BEGIN
                    SELECT string_agg(names, '; ') INTO clash FROM (
                        SELECT string_agg(format('"%s" (id %s)', "Name", "Id"), ', ' ORDER BY "Id") AS names FROM "Users"
                        GROUP BY lower(regexp_replace("Name", '^\s+|\s+$', '', 'g')) HAVING count(*) > 1) d;
                    IF clash IS NOT NULL THEN
                        RAISE EXCEPTION 'Usernames must differ by more than case or surrounding spaces. Rename or delete these accounts in the Users table, then update again: %', clash;
                    END IF;
                    SELECT string_agg(b::text, ', ') INTO clash FROM (
                        SELECT b FROM "Users" u, unnest(u."BookIds") b GROUP BY b HAVING count(DISTINCT u."Id") > 1) d;
                    IF clash IS NOT NULL THEN
                        RAISE EXCEPTION 'A book can only have one owner. Remove these book ids from "BookIds" of all but one user, then update again: %', clash;
                    END IF;
                END $$;
                """);

            migrationBuilder.Sql("""UPDATE "Users" SET "Name" = regexp_replace("Name", '^\s+|\s+$', '', 'g');""");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:PostgresExtension:citext", ",,");

            migrationBuilder.AlterColumn<string>(
                name: "Name",
                table: "Users",
                type: "citext",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "text");

            migrationBuilder.AddColumn<int>(
                name: "UserId",
                table: "Books",
                type: "integer",
                nullable: true);

            migrationBuilder.Sql("""UPDATE "Books" b SET "UserId" = u."Id" FROM "Users" u WHERE b."Id" = ANY(u."BookIds");""");

            migrationBuilder.DropColumn(
                name: "BookIds",
                table: "Users");

            // Ids used to be chosen by the app, so the database's own counters have never moved
            foreach (var table in new[] { "Books", "Users" })
            {
                migrationBuilder.Sql($"""
                    SELECT setval(pg_get_serial_sequence('"{table}"', 'Id'), COALESCE(max("Id"), 0) + 1, false) FROM "{table}";
                    """);
            }

            migrationBuilder.CreateIndex(
                name: "IX_Users_Name",
                table: "Users",
                column: "Name",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Books_UserId",
                table: "Books",
                column: "UserId");

            migrationBuilder.AddForeignKey(
                name: "FK_Books_Users_UserId",
                table: "Books",
                column: "UserId",
                principalTable: "Users",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Books_Users_UserId",
                table: "Books");

            migrationBuilder.DropIndex(
                name: "IX_Users_Name",
                table: "Users");

            migrationBuilder.DropIndex(
                name: "IX_Books_UserId",
                table: "Books");

            migrationBuilder.AlterDatabase()
                .OldAnnotation("Npgsql:PostgresExtension:citext", ",,");

            migrationBuilder.AlterColumn<string>(
                name: "Name",
                table: "Users",
                type: "text",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "citext");

            migrationBuilder.AddColumn<int[]>(
                name: "BookIds",
                table: "Users",
                type: "integer[]",
                nullable: false,
                defaultValue: new int[0]);

            migrationBuilder.Sql("""
                UPDATE "Users" u SET "BookIds" = ARRAY(SELECT b."Id" FROM "Books" b WHERE b."UserId" = u."Id" ORDER BY b."Id");
                """);

            migrationBuilder.DropColumn(
                name: "UserId",
                table: "Books");
        }
    }
}
