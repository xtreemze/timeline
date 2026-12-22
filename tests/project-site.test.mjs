import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vite-plus/test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("presentation and onboarding entry is part of the Vite build", async () => {
  const vite = await read("vite.config.ts");
  assert.match(vite, /presentation:\s*new URL\("\.\/site\/presentation\.html"/);
});

test("presentation page explains history, onboarding, ambitions, and use cases", async () => {
  const html = await read("site/presentation.html");
  for (const id of [
    "history",
    "onboarding",
    "ambitions",
    "conventional-uses",
    "unconventional-uses",
    "embedded-examples",
  ]) {
    assert.match(html, new RegExp(`id=["']${id}["']`));
  }
  assert.match(html, /Weave the threads\. Explore the continuum\./);
  assert.match(html, /Open Lūm/);
});

test("embedded examples use canonical Lūm concepts and remain inspectable without JavaScript", async () => {
  const html = await read("site/presentation.html");
  const script = await read("site/presentation.ts");

  for (const concept of ["entity", "occurrence", "place", "evidence", "story"]) {
    assert.match(html.toLowerCase(), new RegExp(concept));
    assert.match(script.toLowerCase(), new RegExp(concept));
  }

  assert.match(html, /class="example-fallback"/);
  assert.match(script, /conventionalExamples/);
  assert.match(script, /unconventionalExamples/);
});

test("presentation page has a dedicated responsive stylesheet", async () => {
  const html = await read("site/presentation.html");
  const css = await read("site/presentation.css");
  assert.match(html, /presentation\.css/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /focus-visible/);
  assert.match(css, /@media/);
});

test("Lūm presentation is the primary Pages landing page and the application has a dedicated build entry", async () => {
  const index = await read("site/index.html");
  const lum = await read("site/lum/index.html");
  const vite = await read("vite.config.ts");

  assert.match(index, /id=["']history["']/);
  assert.match(index, /id=["']onboarding["']/);
  assert.match(index, /href=["']\.\/lum\/["']/);
  assert.match(lum, /id=["']app-shell["']/);
  assert.match(vite, /lum:\s*new URL\("\.\/site\/lum\/index\.html"/);
});

test("Pages deploy certifies the Lūm app route while Lighthouse audits the root landing page", async () => {
  const workflow = await read(".github/workflows/pages.yml");
  assert.match(workflow, /test -s dist\/lum\/index\.html/);
  assert.match(
    workflow,
    /LUM_DEPLOYED_URL:\s*["']?\$\{\{ needs\.deploy\.outputs\.page_url \}\}lum\//,
  );
  assert.match(workflow, /LIGHTHOUSE_URL:\s*\$\{\{ needs\.deploy\.outputs\.page_url \}\}/);
});

test("GitHub Pages root is the Lūm landing page and points to the dedicated Lūm app route", async () => {
  const index = await read("site/index.html");
  const lum = await read("site/lum/index.html");

  assert.match(index, /<title>Lūm — weave the threads, explore the continuum<\/title>/);
  assert.match(
    index,
    /rel=["']canonical["'] href=["']https:\/\/xtreemze\.github\.io\/timeline\/["']/,
  );
  assert.match(index, /href=["']\.\/lum\/["'][^>]*>Open Lūm<\/a>/);
  assert.doesNotMatch(index, /id=["']app-shell["']/);
  assert.match(lum, /id=["']app-shell["']/);

  const landingScript = await read("site/landing.ts");
  assert.match(landingScript, /getRegistrations/);
  assert.match(landingScript, /unregister/);
});

test("legacy workspace route forwards to the canonical Lūm app route without Vite treating the route as an asset", async () => {
  const workspace = await read("site/workspace.html");
  assert.match(workspace, /url=\.\/lum\//i);
  assert.match(workspace, /<a href=["']\.\/lum\/["']/);
  assert.match(
    workspace,
    /rel=["']canonical["'] href=["']https:\/\/xtreemze\.github\.io\/timeline\/lum\/["']/,
  );
  assert.doesNotMatch(workspace, /<link rel=["']canonical["'] href=["']\.\/lum\/["']/);
});

test("Pages deployment verifies the live root landing and Lūm application routes", async () => {
  const workflow = await read(".github/workflows/pages.yml");
  assert.match(workflow, /Certify deployed landing page/);
  assert.match(workflow, /curl -fsSL "\$LANDING_URL"/);
  assert.match(workflow, /Weave the threads/);
  assert.match(workflow, /href="\.\/lum\/"/);
  assert.match(workflow, /curl -fsSL "\$LUM_URL"/);
  assert.match(workflow, /id="app-shell"/);
});

test("Pages deployment independently requires the migrated types and deployable site artifact", async () => {
  const workflow = await read(".github/workflows/pages.yml");

  const typeGate = workflow.match(/^ {2}migrated-types:\n[\s\S]*?(?=^ {2}build:)/m)?.[0] ?? "";
  const buildGate = workflow.match(/^ {2}build:\n[\s\S]*?(?=^ {2}deploy:)/m)?.[0] ?? "";
  assert.match(typeGate, /run:\s*pnpm types:migrated/);
  assert.match(buildGate, /pnpm build/);
  assert.doesNotMatch(buildGate, /pnpm types:migrated/);
  assert.match(workflow, /^ {2}deploy:\n\s+needs: \[build, migrated-types\]/m);
  assert.match(workflow, /data-site-generator="vite"/);
  assert.match(workflow, /id="app-shell"/);
});

test("Lūm subroute keeps Vite inputs root-resolved without rewriting deployed asset URLs through a base tag", async () => {
  const lum = await read("site/lum/index.html");
  const pwa = await read("site/pwa.ts");

  assert.doesNotMatch(lum, /<base\b/i);
  assert.match(lum, /src=["']\/time-scale-shim\.ts["']/);
  assert.match(lum, /src=["']\/app\.ts["']/);
  assert.match(lum, /href=["']\/styles\.css["']/);
  assert.match(lum, /rel=["']manifest["'] href=["']\.\.\/manifest\.webmanifest["']/);
  assert.match(lum, /rel=["']apple-touch-icon["'] href=["']\.\.\/pwa-icon-192\.png["']/);
  assert.match(lum, /rel=["']icon["'] href=["']\.\.\/icon\.svg["']/);
  assert.match(pwa, /SERVICE_WORKER_URL\s*=\s*["']\.\/sw\.js["']/);
  assert.match(pwa, /SERVICE_WORKER_SCOPE\s*=\s*["']\.\/["']/);
});

test("Pages serializes certification and never publishes a stale candidate", async () => {
  const workflow = await read(".github/workflows/pages.yml");
  const concurrency = workflow.match(/^concurrency:\n([\s\S]*?)^jobs:/m)?.[1] ?? "";
  assert.match(concurrency, /^ {2}queue: max$/m);
  assert.match(concurrency, /^ {2}cancel-in-progress: false$/m);

  const deploy = workflow.match(/^ {2}deploy:\n([\s\S]*?)^ {2}deployed-landing:/m)?.[1] ?? "";
  assert.match(
    deploy,
    /steps\.candidate\.outputs\.current == 'true'\n\s+uses: actions\/deploy-pages@[a-f0-9]{40}/,
  );
  const guard = deploy.match(/id: candidate[\s\S]*?run: \|\n((?: {10}[^\n]*\n)+)/)?.[1] ?? "";
  assert.ok(guard, "Freshness must be checked immediately before deployment");
  for (const job of ["deployed-landing", "deployed-world", "lighthouse"]) {
    assert.match(
      workflow,
      new RegExp(
        `^  ${job}:\\n    needs: deploy\\n    if: needs\\.deploy\\.outputs\\.page_url != ''$`,
        "m",
      ),
    );
  }
  const current = "a".repeat(40);
  const directory = await mkdtemp(join(tmpdir(), "lum-pages-guard-"));
  const output = join(directory, "github-output");
  try {
    for (const [main, candidate, lookupStatus, expectedStatus, expectedOutput] of [
      [current, current, 0, 0, "current=true"],
      [current, "b".repeat(40), 0, 0, "current=false"],
      ["", current, 0, 1, ""],
      [current, current, 1, 1, ""],
    ]) {
      await writeFile(output, "");
      const result = spawnSync(
        "bash",
        ["-c", `gh() { printf '%s\\n' "$MOCK_MAIN"; return "$MOCK_STATUS"; }\n${guard}`],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            CANDIDATE_SHA: candidate,
            GITHUB_OUTPUT: output,
            GITHUB_REPOSITORY: "test/lum",
            MOCK_MAIN: main,
            MOCK_STATUS: String(lookupStatus),
          },
        },
      );
      assert.equal(result.status, expectedStatus, result.stderr);
      assert.equal((await readFile(output, "utf8")).trim(), expectedOutput);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
