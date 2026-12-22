#!/usr/bin/env bash
# Synthetic only. No operator endpoint, source dump or runtime credentials accepted.
set -euo pipefail
umask 077
[[ $# == 0 ]]
tmp=$(mktemp -d /tmp/lum-restore.XXXXXXXX)
cd "$tmp"
export PGHOST="$tmp" PGUSER=drill PGDATABASE=postgres
unset PGHOSTADDR PGSERVICE PGPASSWORD PGPORT SURREAL_TOKEN
cleanup() {
  if [[ -n "${pid:-}" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  if [[ -f pg/postmaster.pid ]]; then pg_ctl -D pg -m fast -w stop >/dev/null; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
age-keygen -o key 2>/dev/null
recipient=$(age-keygen -y key)
initdb -U drill -A trust -D pg >/dev/null
pg_ctl -D pg -o "-h '' -k $tmp" -l pg.log -w start >/dev/null
createdb source
createdb restored
psql -X -v ON_ERROR_STOP=1 -d source -qc "CREATE TABLE grants (reader text, allowed boolean); INSERT INTO grants VALUES ('sample', true), ('revoked',false)"
export SURREAL_USER=drill SURREAL_PASS
SURREAL_PASS=$(openssl rand -hex 32)
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
url="http://127.0.0.1:$port"
surreal db start --bind "127.0.0.1:$port" --deny-net -- memory >surreal.log 2>&1 &
pid=$!
for _ in {1..100}; do
  kill -0 "$pid"
  if curl -fs "$url/health" >/dev/null; then break; fi
  sleep .1
done
kill -0 "$pid"
args=(--endpoint "$url" --namespace drill)
query() {
  surreal db sql "${args[@]}" --database "$1" --hide-welcome --json <<<"$2" | sed "s@^drill/$1> @@" | jq -cS .
}
query source "CREATE item:a SET revision=7; CREATE item:b SET revision=6; RELATE item:a->link:one->item:b;" >/dev/null
snapshot='SELECT * FROM item ORDER BY id; SELECT * FROM link;'
query source "$snapshot" > baseline
grep -q 'item:a' baseline
grep -q 'item:b' baseline
grep -q 'link:one' baseline
grep -Eq '"revision": *7' baseline
pg_dump -Fc source | age -r "$recipient" -o identity.age
surreal db export "${args[@]}" --database source - | age -r "$recipient" -o graph.age
sha256sum graph.age identity.age > SHA256SUMS
sha256sum -c SHA256SUMS
start=$SECONDS
query source 'UPDATE item:a SET revision=8;' >/dev/null
age -d -i key graph.age > synthetic.surql
surreal db import "${args[@]}" --database restored synthetic.surql
age -d -i key identity.age | pg_restore --exit-on-error -d restored
query restored "$snapshot" > actual
diff -u baseline actual
[[ "$(psql -XAt -d restored -c 'SELECT reader, allowed FROM grants ORDER BY reader')" == $'revoked|f\nsample|t' ]]
query source 'SELECT * FROM item:a;' | grep -Eq '"revision": *8'
printf 'Restored synthetic revision 7, two nodes, one edge, two grants. Source retained revision 8. Restore seconds %s. Digest ' "$((SECONDS-start))"
sha256sum actual
