# Online Ebook Reader

Upload EPUB books and read them in the browser. ASP.NET Core and PostgreSQL on the server, React and Vite on the client.

## Setup

You need the .NET 9 SDK, Node.js 22 or later and PostgreSQL.

For development on Linux or macOS, one script builds everything, updates the database and starts the app:

```bash
./dev.sh
```

The first run asks for your database connection and creates a key for signing login tokens. Add `--build-only` to
build without starting the app.

### Setting the secrets yourself

The database connection and token key are never kept in the repository. In development they are stored as user secrets:

```bash
cd OnlineEbookReader.Server
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Username=postgres;Password=<your password>"
dotnet user-secrets set "Jwt:Secret" "$(openssl rand -base64 48)"
```

User secrets are only read in development. In production, set the environment variables
`ConnectionStrings__DefaultConnection` and `Jwt__Secret` instead.

Without the script, create the database tables and start the app with:

```bash
dotnet tool restore
dotnet ef database update
dotnet run --launch-profile https
```

Books and covers are stored in `OnlineEbookReader.Server/uploads`. Keep that folder when you deploy a new version.

## Tests

```bash
dotnet test OnlineEbookReader.Server.Tests
cd onlineebookreader.client && npm test
```
