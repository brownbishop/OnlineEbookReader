#!/usr/bin/env bash
# Builds the app for development and runs it. Use --build-only to stop before running.
set -euo pipefail
cd "$(dirname "$0")"

server=OnlineEbookReader.Server
client=onlineebookreader.client

case "${1:-}" in
    ''|--build-only) ;;
    *) echo "Usage: ./dev.sh [--build-only]" >&2; exit 2 ;;
esac

for tool in dotnet node npm; do
    command -v "$tool" >/dev/null || { echo "$tool is not installed. See README.md." >&2; exit 1; }
done

export ASPNETCORE_ENVIRONMENT=Development

# Secrets live outside the repository; anything missing is set up once here
secrets=$(dotnet user-secrets list --project "$server")
has_secret() { grep -q "^$1 = " <<<"$secrets"; }
# Read from stdin so values do not show up in the process list
set_secret() {
    node -e 'console.log(JSON.stringify({[process.argv[1]]: require("fs").readFileSync(0, "utf8")}))' "$1" |
        dotnet user-secrets set --project "$server" >/dev/null
}

if [[ -z "${Jwt__Secret:-}" ]] && ! has_secret Jwt:Secret; then
    node -p 'require("crypto").randomBytes(48).toString("base64")' | tr -d '\n' | set_secret Jwt:Secret
    echo "Created a token secret for this machine."
fi

echo "==> Client packages"
# Only reinstall when the lockfile is newer than the last install
if [[ ! "$client/node_modules/.package-lock.json" -nt "$client/package-lock.json" ]]; then
    npm ci --prefix "$client"
fi

echo "==> Client type check"
(cd "$client" && npx tsc -b)

echo "==> Server build"
dotnet tool restore
dotnet build "$server" -c Debug

echo "==> Database"
dotnet ef database update --project "$server" --no-build || {
    echo "The database could not be updated. Is it running? Start it with: docker compose up -d --wait" >&2
    exit 1
}

if [[ "${1:-}" == --build-only ]]; then
    echo "Dev build finished."
    exit
fi

echo "==> Starting. Open https://localhost:55942 once Vite is ready; Ctrl+C stops everything."
exec dotnet run --project "$server" --no-build --launch-profile https
