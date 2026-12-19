#!/usr/bin/env bash
# Stage an operator-owned release from the exact reviewed Git commit, not
# from a mutable agent checkout. No credentials or runtime files are read.
set -euo pipefail
umask 077
die() { printf '%s\n' "$1" >&2; exit 1; }
[[ $# == 3 ]] || die 'Usage: stage-release.sh /trusted/repo FULL_COMMIT /private/releases/new-release'
repo=$(realpath -e -- "$1") || die 'Invalid source repository'
commit=$2
[[ "$commit" =~ ^[a-f0-9]{40}$ ]] || die 'Require exact reviewed commit SHA'
actual=$(git -C "$repo" rev-parse --verify "$commit^{commit}") || die 'Reviewed commit unavailable'
[[ "$actual" == "$commit" ]] || die 'Commit identity mismatch'
[[ "$(git -C "$repo" rev-parse --show-toplevel)" == "$repo" ]] || die 'Source must be repository root'
parent=$(realpath -e -- "$(dirname -- "$3")") || die 'Create a private release parent first'
name=$(basename -- "$3")
[[ "$name" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$ ]] || die 'Invalid release directory name'
target="$parent/$name"
case "$target/" in "$repo/"*) die 'Release must be outside the mutable checkout';; esac
[[ -d "$parent" && "$(stat -c %u -- "$parent")" == "$(id -u)" ]] || die 'Release parent must be owned by operator'
mode=$(stat -c %a -- "$parent")
(( (8#$mode & 077) == 0 )) || die 'Release parent must be private (0700)'
[[ ! -e "$target" && ! -L "$target" ]] || die 'Release destination already exists'
pending=$(mktemp -d -- "$parent/.lum-release-XXXXXXXX")
trap '[[ -z "${pending:-}" ]] || rm -rf -- "$pending"' EXIT
# Include only reviewed application code and deployment/agent tooling.
# A Git archive ignores modifications, .git, untracked secrets and caches.
git -C "$repo" archive --format=tar "$commit" -- hosted infra/local site/hosted site/occurrence-composer-model.ts src scripts/lib/lum-agent-proposal.mjs tools/agent-hosted docs |
  tar --no-same-owner --no-same-permissions -xf - -C "$pending"
[[ -f "$pending/hosted/server/main.mjs" && -f "$pending/infra/local/compose.yaml" ]] || die 'Missing hosted release components'
# Install exactly the lockfile's server-only dependency tree before marking the
# release offerable to the read-only container. Do not execute package scripts.
[[ -f "$pending/hosted/server/package-lock.json" ]] || die 'Missing hosted server dependency lock'
npm --prefix "$pending/hosted/server" ci --omit=dev --ignore-scripts --no-audit --no-fund \
  --cache "$pending/.npm-cache" >/dev/null
rm -rf -- "$pending/.npm-cache"
printf '%s\n' "$commit" > "$pending/.lum-reviewed-release"
chmod 400 "$pending/.lum-reviewed-release"
chmod 700 "$pending"
# Never replace an existing release; if a race occurs leave it untouched.
mv -T --no-clobber -- "$pending" "$target"
[[ ! -e "$pending" ]] || die 'Release destination appeared during staging'
pending=''
printf 'Staged reviewed operator release %s\n' "$commit"
