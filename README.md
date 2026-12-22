# Online Ebook Reader

Upload EPUB books and read them in the browser. ASP.NET Core and PostgreSQL on the server, React and Vite on the client.

## Setup

You need the .NET 9 SDK, Node.js 22 or later and PostgreSQL.

The database connection and the key that signs login tokens are not kept in the repository. Set them once per machine:

```bash
cd OnlineEbookReader.Server
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Username=postgres;Password=<your password>"
dotnet user-secrets set "Jwt:Secret" "$(openssl rand -base64 48)"
```

User secrets are only read in development. In production, set the environment variables
`ConnectionStrings__DefaultConnection` and `Jwt__Secret` instead.

Create the database tables and start the app:

```bash
dotnet ef database update
dotnet run --launch-profile https
```

Books and covers are stored in `OnlineEbookReader.Server/uploads`. Keep that folder when you deploy a new version.

## Tests

```bash
dotnet test OnlineEbookReader.Server.Tests
cd onlineebookreader.client && npm test
```
