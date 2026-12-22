#!/usr/bin/env bash
# The owner must first establish a maintenance window, stop project writes,
# and keep this backup off the SEL VM on protected storage.
set -euo pipefail
umask 077
if [[ $# != 3 ]]; then
    printf '%s\n' 'Usage: bash infra/local/backup.sh RUNTIME_DIR PRIVATE_BACKUP_DIR AGE_PUBLIC_RECIPIENT' >&2
    exit 2
fi
runtime="$(realpath "$1")"
destination="$(realpath "$2")"
recipient="$3"
# The local export must never be treated as an external database backup.
if [[ -n "${LUM_EXTERNAL_DB_URL:-}" ]] || grep -Eq '^[[:space:]]*(export +)?(LUM_EXTERNAL_DB_URL|LUM_DB_MODE=surreal-cloud)' "$runtime/compose.env"; then
    echo 'External database configuration detected. Use the cloud recovery runbook.' >&2
    exit 2
fi
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
if [[ "$destination" == "$repo" || "$destination" == "$repo/"* || "$runtime" == "$repo" || "$runtime" == "$repo/"* ]]; then
    echo 'Runtime and encrypted backup destination must be outside the checkout.' >&2
    exit 2
fi
[[ -d "$destination" && "$(stat -c '%a' "$destination")" == 700 && "$recipient" == age1* ]] || {
    echo 'Destination must already exist with mode 0700 and recipient must be an age public key.' >&2
    exit 2
}
command -v age >/dev/null
command -v docker >/dev/null
compose=(docker compose --env-file "$runtime/compose.env" -f "$repo/infra/local/compose.yaml")
partial="$(mktemp -d "$destination/.lum-backup-XXXXXXXX")"
trap 'rm -rf -- "$partial"' EXIT
# Raw dump streams go directly into encryption. No plaintext backup files.
"${compose[@]}" exec -T surrealdb /surreal export --endpoint http://127.0.0.1:8000 --namespace lum --database projects - |
    age -r "$recipient" -o "$partial/projects.surql.age"
"${compose[@]}" exec -T identity-db pg_dump -U keycloak -d keycloak -Fc |
    age -r "$recipient" -o "$partial/identity.dump.age"
(
    cd "$partial"
    sha256sum projects.surql.age identity.dump.age > SHA256SUMS
)
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$destination/lum-$stamp"
[[ ! -e "$final" ]] || { echo 'Backup destination already exists.' >&2; exit 1; }
mv -- "$partial" "$final"
trap - EXIT
echo 'Encrypted graph and identity backup complete. Verify checksums and test an isolated restore.'
