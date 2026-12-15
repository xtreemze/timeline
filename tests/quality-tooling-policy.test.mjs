import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

const root = new URL("../", import.meta.url);

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, root), "utf8"));
}

test("Biome is the authoritative formatter and strict multi-language quality tool", async () => {
  const biome = await readJson("biome.json");

  assert.equal(biome.formatter?.enabled, true);
  assert.equal(biome.formatter?.indentStyle, "space");
  assert.equal(biome.formatter?.lineWidth, 100);
  assert.equal(biome.linter?.enabled, true);
  assert.equal(biome.linter?.rules?.preset, "recommended");
  assert.equal(biome.assist?.actions?.source?.organizeImports, "on");

  assert.equal(biome.linter?.rules?.a11y?.useGenericFontNames, "error");
  assert.equal(biome.linter?.rules?.complexity?.noImportantStyles, "error");
  assert.equal(biome.linter?.rules?.complexity?.noExcessiveSelectorClasses, "error");
  assert.equal(biome.linter?.rules?.suspicious?.noShorthandPropertyOverrides, "error");
  assert.equal(biome.linter?.rules?.suspicious?.noUnknownAtRules, "error");

  for (const ignored of ["!!dist"]) {
    assert.ok(
      biome.files?.includes?.includes(ignored),
      `Biome must ignore generated artifact: ${ignored}`,
    );
  }

  const parityOverride = biome.overrides?.find((override) =>
    override.includes?.includes("src/**/*.js"),
  );
  assert.deepEqual(parityOverride?.includes, [
    "src/**/*.js",
    "site/**/*.js",
    "tests/**/*.mjs",
    "benchmarks/**/*.mjs",
  ]);
  assert.equal(parityOverride?.linter?.rules?.correctness?.noUndeclaredVariables, "error");
  assert.equal(parityOverride?.linter?.rules?.correctness?.noUnusedVariables, "error");
  assert.equal(parityOverride?.linter?.rules?.complexity?.noImplicitCoercions, "error");
  assert.equal(parityOverride?.linter?.rules?.complexity?.useArrowFunction, "error");
  assert.equal(parityOverride?.linter?.rules?.style?.noParameterAssign, "error");
  assert.equal(parityOverride?.linter?.rules?.style?.useConst, "error");
  assert.equal(parityOverride?.linter?.rules?.suspicious?.noConsole?.level, "error");
  assert.deepEqual(parityOverride?.linter?.rules?.suspicious?.noConsole?.options?.allow, [
    "warn",
    "error",
  ]);
  assert.equal(
    parityOverride?.linter?.rules?.suspicious?.noDoubleEquals?.options?.ignoreNull,
    false,
  );
  assert.equal(parityOverride?.linter?.rules?.suspicious?.noUnusedExpressions, "error");

  const strictOverride = biome.overrides?.find((override) =>
    override.includes?.includes("src/domain/**"),
  );
  assert.equal(strictOverride?.linter?.rules?.preset, "all");
});

test("strict changed-file config ratchets style debt without weakening new work", async () => {
  const strict = await readJson("biome.strict.json");
  assert.deepEqual(strict.extends, ["./biome.json"]);
  assert.equal(strict.linter?.rules?.style?.noDescendingSpecificity, "error");

  const script = await readFile(new URL("scripts/check-quality-changed.mjs", root), "utf8");
  assert.match(script, /QUALITY_BASE_SHA/);
  assert.match(script, /--config-path=biome\.strict\.json/);
  assert.match(script, /--diff-filter=ACMR/);
  assert.match(script, /--cached/);
  assert.match(script, /ls-files/);
});

test("descending-specificity debt is baselined per file and never raised", async () => {
  const strict = await readJson("biome.strict.json");
  const exempt = (strict.overrides ?? []).filter(
    (override) => override.linter?.rules?.style?.noDescendingSpecificity === "off",
  );

  assert.equal(strict.linter?.rules?.style?.noDescendingSpecificity, "error");
  assert.equal(exempt.length, 1, "one explicit baseline override");
  assert.deepEqual(
    [...exempt[0].includes].sort(),
    ["**/site/spatial-shell.css", "**/site/timeline-view.css"],
    "baseline is limited to the two stylesheets that already carried the debt",
  );
});

test("package scripts expose one Biome quality pipeline plus architecture policy", async () => {
  const pkg = await readJson("package.json");
  const scripts = pkg.scripts ?? {};

  assert.equal(scripts.format, "biome format --write .");
  assert.equal(scripts["format:check"], "biome format .");
  assert.equal(scripts.lint, "pnpm lint:biome && pnpm lint:architecture");
  assert.equal(scripts["lint:fix"], "biome lint --write .");
  assert.match(scripts["lint:biome"] ?? "", /^biome lint /);
  assert.equal(scripts.fix, "biome check --write . && pnpm lint:architecture");
  assert.match(scripts["lint:styles"] ?? "", /--config-path=biome\.strict\.json/);
  assert.match(scripts["lint:styles"] ?? "", /\.css/);
  assert.equal(scripts["check:quality"], "pnpm lint && node scripts/check-quality-changed.mjs");
  assert.doesNotMatch(Object.values(scripts).join("\n"), /eslint/i);
  assert.equal(pkg.devDependencies?.eslint, undefined);
  assert.equal(pkg.devDependencies?.["@eslint/js"], undefined);
  assert.doesNotMatch(scripts.format ?? "", /disabled|echo/i);
});

test("CI treats migrated TypeScript and the full test suite as fatal", async () => {
  const timeline = await readFile(new URL(".github/workflows/timeline-view.yml", root), "utf8");
  const pages = await readFile(new URL(".github/workflows/pages.yml", root), "utf8");

  assert.match(timeline, /run: pnpm types:migrated/);
  assert.match(pages, /run: pnpm types:migrated/);
  const typeGate = pages.match(/\n  migrated-types:\n([\s\S]*?)(?=\n {2}[a-z][a-z0-9-]*:|$)/)?.[1];
  assert.ok(typeGate, "Pages must independently run migrated TypeScript checks");
  assert.match(typeGate, /run: pnpm types:migrated/);
  assert.doesNotMatch(typeGate, /continue-on-error:\s*true/);
  assert.match(typeGate, /github\.event\.workflow_run\.head_sha \|\| github\.sha/);
  assert.match(pages, /\n  deploy:\n    needs: \[build, migrated-types\]/);
  assert.doesNotMatch(pages, /types:migrated[^\n]*\|\|/);
  assert.doesNotMatch(timeline, /pnpm test[^\n]*\|\|\s*echo/);
});
