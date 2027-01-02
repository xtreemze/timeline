import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const read = (file) => readFileSync(file, "utf8").trim();
const version = JSON.parse(read("package.json")).version;
const kit = read("site/project-site-entry.ts").match(/PROJECT_SITE_KIT_VERSION = "([^"]+)"/)?.[1];
for (const value of [version, kit]) assert.match(value, /^\d+\.\d+\.\d+$/);
const embed = "site/embed-public.d.ts";
const project = "site/project-site-public.d.ts";
const geographic = "site/embed-geographic-public.d.ts";
assert.ok(read("site/embed-entry.ts").includes(`LUUM_EMBED_VERSION = "${version}"`));
assert.ok(read(embed).includes(`LUUM_EMBED_VERSION: "${version}"`));
assert.ok(
  read("site/embed-geographic-entry.ts").includes(`LUUM_GEOGRAPHIC_EMBED_VERSION = "${version}"`),
);
assert.ok(read(geographic).includes(`LUUM_GEOGRAPHIC_EMBED_VERSION: "${version}"`));
for (const file of [embed, project]) {
  assert.ok(read(file).includes(`PROJECT_SITE_KIT_VERSION: "${kit}"`));
}

// Compare with the most recent published ancestor, even on a PR merge ref.
const tag = git("describe", "--tags", "--match", "v[0-9]*", "--abbrev=0", "HEAD");
const previous = (file) => git("show", `${tag}:${file}`);
const newer = (next, old) => next.localeCompare(old, "en", { numeric: true }) > 0;
if (tag !== `v${version}`) assert.ok(newer(version, tag.slice(1)), "Release version regressed");
if (previous(project) !== read(project)) {
  const priorKit = previous(project).match(/PROJECT_SITE_KIT_VERSION: "([^"]+)"/)?.[1];
  assert.ok(priorKit && newer(kit, priorKit), "Bump the kit for declaration changes");
}
if ([embed, project].some((file) => previous(file) !== read(file))) {
  assert.ok(newer(version, tag.slice(1)), "Bump the SDK release for public API changes");
}
