# Online Ebook Reader

Upload EPUB books and read them in the browser. ASP.NET Core and PostgreSQL on the server, React and Vite on the client.

## Setup

You need the .NET 9 SDK, Node.js 22 or later, and Docker or your own PostgreSQL.

For development on Linux or macOS, start the database, then let one script build everything, update the database and
start the app:

```bash
docker compose up -d --wait
./dev.sh
```

The first run creates a key for signing login tokens. Add `--build-only` to
build without starting the app.

### Setting the secrets yourself

The token key is never kept in the repository; in development it is stored as a user secret. The connection to the
development database in `compose.yaml` is in `appsettings.Development.json`, and a user secret overrides it if you use
another one:

```bash
cd OnlineEbookReader.Server
dotnet user-secrets set "Jwt:Secret" "$(openssl rand -base64 48)"
# Only for a database other than the one in compose.yaml
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Username=postgres;Password=<your password>"
```

User secrets are only read in development. In production, set the environment variables
`ConnectionStrings__DefaultConnection` and `Jwt__Secret` instead.

Without the script, create the database tables and start the app with:

```bash
dotnet tool restore
dotnet ef database update
dotnet run --launch-profile https
```

## Publishing

```bash
dotnet publish OnlineEbookReader.Server -c Release -o publish
```

This builds the website and the server into `publish`.

Before starting a new version, create or update the production database. Back it up first, stop the running app, set the
two environment variables above, then run this from the source code:

```bash
dotnet tool restore
dotnet ef database update --project OnlineEbookReader.Server
```

If the update finds accounts whose names differ only by case or surrounding spaces, it changes nothing and lists them, so
you can rename or delete the extra ones and run it again.

Start the app from inside the `publish` folder, with the same two environment variables:

```bash
cd publish && dotnet OnlineEbookReader.Server.dll
```

Behind a reverse proxy, also set `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`, so that the limit on login attempts sees
each visitor's own address. Only do this if visitors cannot reach the app except through the proxy.

Books and covers are stored in an `uploads` folder where the server runs: `OnlineEbookReader.Server/uploads` in
development, `publish/uploads` once published. Keep that folder when you deploy a new version.

## Tests

```bash
dotnet test OnlineEbookReader.Server.Tests
cd onlineebookreader.client && npm test
```

The server tests use an in-memory database and skip the few that need PostgreSQL. To run them all, on databases that are
created and removed for each test:

```bash
TEST_POSTGRES="Host=127.0.0.1;Port=5433;Username=postgres;Password=saltedpork" dotnet test OnlineEbookReader.Server.Tests
```
