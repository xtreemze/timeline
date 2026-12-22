#!/usr/bin/env bash
set -euo pipefail
version=$(jq -er .version package.json)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
tag="v$version"
repo="repos/$GITHUB_REPOSITORY"
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]]
[[ "$(gh api "$repo/git/ref/heads/main" --jq .object.sha)" == "$GITHUB_SHA" ]] || {
  echo "Skipped superseded release candidate"
  exit 0
}
if git show-ref --verify --quiet "refs/tags/$tag"; then
  target=$(git rev-parse "$tag^{commit}")
  if [[ "$target" != "$GITHUB_SHA" ]]; then
    # An unchanged version on later main commits is not a new release.
    git merge-base --is-ancestor "$target" HEAD
    git diff --exit-code "$target" HEAD -- site/{embed,project-site}-public.d.ts
    gh release view "$tag" --json isDraft --jq '.isDraft' | grep -Fx false
    echo "Keeping published ancestor $tag at $target"
    exit 0
  fi
else
  gh api -X POST "$repo/git/refs" -f ref="refs/tags/$tag" -f sha="$GITHUB_SHA" >/dev/null
fi
[[ "$(gh api "$repo/git/ref/tags/$tag" --jq .object.sha)" == "$GITHUB_SHA" ]]
if ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --verify-tag --draft --title "Lūm $tag — Embed SDK + Project Site Kit" \
    --notes-file docs/PROJECT-SITE-KIT.md release/*.zip release/*.tar.gz
fi
gh release view "$tag" --json assets --jq '.assets[].name' | sort > "$RUNNER_TEMP/assets"
printf '%s\n' "luum-embed-$version".{tar.gz,zip} "xtreemze-project-site-$version".{tar.gz,zip} | sort | diff - "$RUNNER_TEMP/assets"
if [[ "$(gh release view "$tag" --json isDraft --jq .isDraft)" == true ]]; then
  gh release edit "$tag" --draft=false
fi
