import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const workflow = readFileSync(
  new URL("../.github/workflows/timeline-view.yml", import.meta.url),
  "utf8",
);
const mediaWorkflow = readFileSync(
  new URL("../.github/workflows/e2e-media.yml", import.meta.url),
  "utf8",
);
const config = readFileSync(new URL("../playwright.config.ts", import.meta.url), "utf8");
const pagesConfig = readFileSync(new URL("../playwright.pages.config.ts", import.meta.url), "utf8");
const pagesWorkflow = readFileSync(
  new URL("../.github/workflows/pages.yml", import.meta.url),
  "utf8",
);
const buildPages = readFileSync(new URL("../scripts/build-pages.mjs", import.meta.url), "utf8");
const pnpmWorkspace = readFileSync(new URL("../pnpm-workspace.yaml", import.meta.url), "utf8");
const pnpmLock = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
const workspaceHtml = readFileSync(new URL("../site/workspace.html", import.meta.url), "utf8");
const highlightConfig = readFileSync(
  new URL("../playwright.highlight.config.ts", import.meta.url),
  "utf8",
);
const highlightSpec = readFileSync(
  new URL("./highlight/highlight-reel.spec.ts", import.meta.url),
  "utf8",
);
const highlightRenderer = readFileSync(
  new URL("../scripts/render-e2e-highlight.mjs", import.meta.url),
  "utf8",
);
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const showcaseDocs = readFileSync(
  new URL("../docs/E2E-HIGHLIGHT-REEL.md", import.meta.url),
  "utf8",
);
const formalPresentation = readFileSync(
  new URL("../docs/FORMAL-PRESENTATION.md", import.meta.url),
  "utf8",
);

test("all browser specs use one authoritative Playwright discovery root", () => {
  const scripts = Object.values(packageJson.scripts ?? {}).join("\n");
  assert.doesNotMatch(scripts, /playwright\.config\.mjs/);
  assert.match(config, /testDir:\s*['"]\.\/tests['"]/);
  assert.match(
    config,
    /testMatch:\s*\[['"]\*\*\/\*\.spec\.ts['"],\s*['"]\*\*\/\*\.spec\.mjs['"]\]/,
  );
  assert.match(
    config,
    /testIgnore:\s*\[['"]\*\*\/pages-runtime\.spec\.ts['"],\s*['"]\*\*\/highlight\/\*\*['"]\]/,
  );
});

test("certification matrix includes desktop, portrait and landscape phones, tablet touch, and reduced motion", () => {
  for (const project of [
    "Desktop Chrome",
    "Mobile Chrome",
    "Mobile Chrome Landscape",
    "Tablet Touch",
    "Reduced Motion",
  ]) {
    assert.ok(config.includes(`name: "${project}"`), `missing Playwright project: ${project}`);
  }

  for (const touchProject of ["Mobile Chrome", "Mobile Chrome Landscape", "Tablet Touch"]) {
    const projectStart = config.indexOf(`name: "${touchProject}"`);
    assert.ok(projectStart >= 0);
    const nextProject = config.indexOf("name:", projectStart + 6);
    const block = config.slice(projectStart, nextProject >= 0 ? nextProject : undefined);
    assert.match(block, /hasTouch:\s*true/, `${touchProject} must explicitly be touch-capable`);
  }
});

test("CI discovers core browser contracts and runs each browser lane fatally", () => {
  assert.doesNotMatch(workflow, /playwright\.config\.mjs/);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.doesNotMatch(workflow, /playwright install --with-deps chromium webkit/);
  assert.doesNotMatch(config, /Mobile Safari|iPhone 12|iPad Pro/);

  for (const spec of [
    "retained-structural-composition.spec.ts",
    "semantic-chronology.spec.ts",
    "playwright/layout.spec.ts",
    "playwright/mobile-screen.spec.ts",
    "playwright/interaction.spec.ts",
    "playwright/graph-touch.spec.ts",
    "evidence-media-viewer.spec.ts",
  ]) {
    assert.ok(workflow.includes(spec), `workflow discovery gate is missing ${spec}`);
  }

  for (const project of [
    "[Desktop Chrome]",
    "[Mobile Chrome]",
    "[Mobile Chrome Landscape]",
    "[Tablet Touch]",
    "[Reduced Motion]",
  ]) {
    assert.ok(workflow.includes(project), `workflow discovery gate is missing ${project}`);
  }

  for (const lane of [
    "structural-composition-browser:",
    "pages-runtime-browser:",
    "application-shell-browser:",
    "interaction-browser:",
    "graph-touch-browser:",
  ]) {
    assert.ok(workflow.includes(lane), `missing fatal browser lane: ${lane}`);
  }
});

test("guided navigation has a dedicated fatal mobile browser lane", () => {
  const lane =
    workflow.match(/guided-overview-browser:[\s\S]*?(?=\n {2}[a-z][a-z0-9-]+:|$)/)?.[0] ?? "";
  assert.ok(lane, "missing guided navigation certification lane");
  assert.match(lane, /pnpm exec playwright test --config=playwright\.config\.ts/);
  assert.match(lane, /tests\/browser\/guided-overview\.spec\.ts/);
  assert.match(lane, /--project="Mobile Chrome"/);
  assert.doesNotMatch(lane, /continue-on-error:\s*true/);
  assert.ok(workflow.includes("- 'tests/browser/guided-overview.spec.ts'"));
});

test("viewport calendar context has a dedicated fatal mobile certification lane", () => {
  const lane =
    workflow.match(/viewport-date-browser:[\s\S]*?(?=\n {2}[a-z][a-z0-9-]+:|$)/)?.[0] ?? "";
  assert.ok(lane, "missing anchored viewport calendar certification lane");
  for (const spec of [
    "anchored-viewport-dates.spec.ts",
    "deep-zoom-labels.spec.ts",
    "colour-scheme-contrast.spec.ts",
  ]) {
    assert.ok(lane.includes(spec), `missing ${spec}`);
    assert.ok(workflow.includes(`- 'tests/browser/${spec}'`));
  }
  assert.match(lane, /--project="Mobile Chrome"/);
  assert.doesNotMatch(lane, /continue-on-error:\s*true/);
});

test("compiled Pages runtime is owned only by the production preview config", () => {
  assert.match(pagesConfig, /testMatch:\s*\[['"]pages-runtime\.spec\.ts['"]\]/);
  assert.match(pagesConfig, /baseURL:\s*['"]http:\/\/127\.0\.0\.1:4173\/timeline\/['"]/);
  assert.match(workflow, /playwright\.pages\.config\.ts/);
  const pagesRuntimeLane =
    workflow.match(/pages-runtime-browser:[\s\S]*?(?=\n {2}[a-z][a-z0-9-]+:|$)/)?.[0] ?? "";
  assert.ok(pagesRuntimeLane, "missing Pages runtime browser lane");
  assert.doesNotMatch(
    pagesRuntimeLane,
    /continue-on-error:\s*true/,
    "Pages runtime certification must fail CI when the built Lūm route is broken",
  );
  assert.match(pagesWorkflow, /path:\s*dist/);
  const developmentTestMatch = config.split("\n").find((line) => line.includes("testMatch:"));
  assert.ok(developmentTestMatch);
  assert.doesNotMatch(developmentTestMatch, /pages-runtime\.spec\.ts/);
});

test("graph touch certification covers portrait and landscape phone projects", () => {
  const command = packageJson.scripts?.["test:graph-touch-browser"] || "";
  for (const project of ["Mobile Chrome", "Mobile Chrome Landscape", "Tablet Touch"]) {
    assert.ok(command.includes(`--project="${project}"`), `graph touch missing ${project}`);
  }
});

test("CI produces separate desktop and mobile visual showcase evidence", () => {
  assert.match(
    packageJson.scripts?.["test:e2e:showcase"] || "",
    /playwright\.highlight\.config\.ts/,
  );
  assert.match(packageJson.scripts?.["render:e2e:showcase"] || "", /render-e2e-highlight\.mjs/);

  assert.match(highlightConfig, /testDir:\s*['"]\.\/tests\/highlight['"]/);
  assert.match(config, /\*\*\/highlight\/\*\*/);
  assert.match(highlightConfig, /name:\s*['"]Desktop Showcase['"]/);
  assert.match(highlightConfig, /name:\s*['"]Mobile Showcase['"]/);
  assert.match(highlightConfig, /viewport:\s*\{\s*width:\s*1440,\s*height:\s*900\s*\}/);
  assert.match(highlightConfig, /viewport:\s*\{\s*width:\s*390,\s*height:\s*844\s*\}/);
  assert.match(highlightConfig, /hasTouch:\s*true/);
  assert.match(highlightConfig, /headless:\s*false/);
  assert.match(highlightConfig, /--disable-background-timer-throttling/);
  assert.match(highlightConfig, /--disable-renderer-backgrounding/);
  assert.match(highlightConfig, /--disable-backgrounding-occluded-windows/);
  assert.match(highlightConfig, /--disable-frame-rate-limit/);
  assert.match(highlightConfig, /--disable-gpu-vsync/);
  assert.match(highlightConfig, /--window-position=0,0/);
  assert.doesNotMatch(highlightConfig, /auto-accept-this-tab-capture/);

  assert.match(highlightSpec, /records source-native Lūm showcase media per form factor/);
  assert.match(highlightSpec, /x11grab/);
  assert.match(highlightSpec, /-fps_mode/);
  assert.match(highlightSpec, /passthrough/);
  assert.match(highlightSpec, /libx264/);
  assert.match(highlightSpec, /best_effort_timestamp_time/);
  assert.match(highlightSpec, /requestAnimationFrame/);
  assert.match(highlightSpec, /CAPTURE_FPS\s*=\s*60/);
  assert.match(highlightSpec, /MIN_CAPTURE_FPS\s*=\s*CAPTURE_FPS\s*-\s*1/);
  assert.match(highlightSpec, /captured\.fps\s*<\s*MIN_CAPTURE_FPS/);
  assert.match(highlightSpec, /browser\.fps\s*<\s*MIN_CAPTURE_FPS/);
  assert.match(highlightSpec, /\.frames\.json/);
  assert.doesNotMatch(highlightSpec, /getDisplayMedia|MediaRecorder/);
  assert.match(highlightSpec, /page\.screencast\.showChapter/);
  assert.match(highlightSpec, /page\.screencast\.showOverlay/);
  assert.match(highlightSpec, /captureX11Png/);
  assert.match(highlightSpec, /touchDrag/);
  for (const scene of [
    "01-timeline-navigation",
    "02-focused-context",
    "03-evidence",
    "04-relation-graph",
    "05-story-browser",
  ]) {
    assert.ok(highlightSpec.includes(scene), `showcase intent missing ${scene}`);
  }

  assert.match(highlightRenderer, /lum-\$\{formFactor\}-highlight\.mp4/);
  assert.match(highlightRenderer, /path\.join\(showcaseRoot, formFactor\)/);
  assert.match(highlightRenderer, /probeVisualSource/);
  assert.match(highlightRenderer, /verifyMeasuredCapture/);
  assert.match(highlightRenderer, /best_effort_timestamp_time/);
  assert.match(highlightRenderer, /probeFrameTimestamps/);
  assert.match(highlightRenderer, /raw Matroska decodes at/);
  assert.match(highlightRenderer, /browser animation clock is/);
  assert.match(highlightRenderer, /video\.codec !== "h264"/);
  assert.match(highlightRenderer, /minimumMeasuredCaptureFps/);
  assert.match(highlightRenderer, /animatedWebpArgs/);
  assert.match(
    readFileSync(new URL("../scripts/lib/animated-webp.mjs", import.meta.url), "utf8"),
    /libwebp_anim/,
  );
  assert.match(highlightRenderer, /copyFile/);
  assert.match(highlightRenderer, /mediaMode === "static"/);
  assert.match(highlightRenderer, /combinedShowcaseBytes/);
  assert.match(highlightRenderer, /README-showcase\.md/);
  assert.doesNotMatch(highlightRenderer, /palettegen|paletteuse|gifFps|gifWidth/);
  assert.match(highlightRenderer, /desktop/);
  assert.match(highlightRenderer, /mobile/);

  assert.match(mediaWorkflow, /Record source-native showcase media/);
  assert.match(mediaWorkflow, /xserver-xorg-video-dummy/);
  assert.match(mediaWorkflow, /Xorg :99/);
  assert.match(mediaWorkflow, /SHOWCASE_X11_WIDTH=1920/);
  assert.match(mediaWorkflow, /SHOWCASE_X11_HEIGHT=1080/);
  assert.doesNotMatch(mediaWorkflow, /continue-on-error:\s*true/);
  assert.match(mediaWorkflow, /pnpm test:e2e:showcase/);
  assert.match(mediaWorkflow, /pnpm render:e2e:showcase/);
  assert.match(mediaWorkflow, /raw\/desktop/);
  assert.match(mediaWorkflow, /raw\/mobile/);
  assert.match(mediaWorkflow, /showcase\/desktop/);
  assert.match(mediaWorkflow, /showcase\/mobile/);
  assert.match(mediaWorkflow, /lum-desktop-highlight\.mp4/);
  assert.match(mediaWorkflow, /lum-mobile-highlight\.mp4/);
  assert.match(mediaWorkflow, /name:\s*lum-e2e-showcase/);
  assert.match(
    mediaWorkflow,
    /cancel-in-progress:\s*\$\{\{\s*github\.event_name == 'pull_request'\s*\}\}/,
    "main showcase runs must not be cancelled because Pages depends on their successful artifact",
  );

  assert.match(pagesWorkflow, /workflow_run:/);
  assert.match(pagesWorkflow, /workflows:\s*\["E2E media showcase"\]/);
  assert.match(pagesWorkflow, /github\.event\.workflow_run\.conclusion == 'success'/);
  for (const job of ["migrated-types", "build"]) {
    const gate =
      pagesWorkflow.match(new RegExp(`^  ${job}:\\n([\\s\\S]*?)^    runs-on:`, "m"))?.[1] ?? "";
    assert.match(
      gate,
      /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/,
    );
    assert.match(
      gate,
      /github\.event\.workflow_run\.event == 'push' \|\| github\.event\.workflow_run\.event == 'workflow_dispatch'/,
    );
  }
  assert.match(pagesWorkflow, /select\(\.event == "push" or \.event == "workflow_dispatch"\)/);
  assert.match(
    pagesWorkflow,
    /queue:\s*max\s+cancel-in-progress:\s*false/,
    "the showcase must queue without interrupting live Pages certification",
  );
  assert.match(
    pagesWorkflow,
    /group:\s*pages-\$\{\{\s*github\.event_name == 'workflow_run' && github\.event\.workflow_run\.conclusion != 'success' && github\.run_id \|\| 'deploy'\s*\}\}/,
    "failed showcase completion runs must not cancel the real Pages deployment concurrency group",
  );
  assert.match(
    pagesWorkflow,
    /ref:\s*\$\{\{\s*github\.event_name == 'workflow_run' && github\.event\.workflow_run\.head_sha \|\| github\.sha\s*\}\}/,
    "showcase-triggered Pages builds must checkout the commit that produced the certified artifact",
  );
  assert.match(pagesWorkflow, /gh run download/);
  assert.match(pagesWorkflow, /SHOWCASE_RUN_ID:/);
  assert.match(pagesWorkflow, /github\.event\.workflow_run\.id/);
  assert.match(pagesWorkflow, /artifacts\/e2e-media\/showcase\/desktop/);
  assert.match(pagesWorkflow, /artifacts\/e2e-media\/showcase\/mobile/);
  assert.match(pagesWorkflow, /cp -R artifacts\/e2e-media\/showcase\/\. dist\/showcase\//);
  assert.doesNotMatch(pagesWorkflow, /pnpm test:e2e:showcase/);
  assert.doesNotMatch(
    pagesWorkflow,
    /rm -rf site\/workspace\.html site\/presentation\.html/,
    "Pages must not delete Vite HTML entry points before the production build",
  );
  assert.match(
    workspaceHtml,
    /<link rel="canonical" href="https:\/\/xtreemze\.github\.io\/timeline\/lum\/">/,
    "workspace canonical must be an absolute Pages URL so Vite does not read the lum directory as an asset",
  );
  assert.doesNotMatch(workspaceHtml, /<link rel="canonical" href="\.\/lum\/">/);
  assert.equal(packageJson.devDependencies?.astro, undefined);
  // Contract change (design system): Storybook 11 hard-depends on esbuild, so it may appear in the
  // lockfile, but only as a blocked build script and only through Storybook. The production site
  // build stays on Rolldown/Oxc.
  assert.doesNotMatch(
    pnpmWorkspace,
    /esbuild:\s*true/,
    "project policy must not enable esbuild lifecycle scripts",
  );
  assert.match(buildPages, /run\("pnpm", \["exec", "vp", "build"\]\)/);
  assert.doesNotMatch(buildPages, /astro|esbuild/i);
  if (/^ {2}(?:'@esbuild\/|esbuild@)/m.test(pnpmLock)) {
    assert.match(
      pnpmLock,
      /^ {2}storybook@/m,
      "esbuild may only be in the dependency graph as a Storybook dependency",
    );
    assert.match(pnpmWorkspace, /esbuild:\s*false/, "esbuild build scripts must stay blocked");
  }

  for (const formFactor of ["desktop", "mobile"]) {
    for (const asset of [
      "01-timeline-navigation.webp",
      "02-focused-context.png",
      "03-evidence.png",
      "04-relation-graph.webp",
      "05-story-browser.png",
    ]) {
      assert.ok(
        readme.includes(`showcase/${formFactor}/${asset}`),
        `README showcase missing ${formFactor}/${asset}`,
      );
    }
  }

  assert.match(showcaseDocs, /five desktop scenes/i);
  assert.match(showcaseDocs, /five mobile scenes/i);
  assert.match(showcaseDocs, /lum-desktop-highlight\.mp4/);
  assert.match(showcaseDocs, /lum-mobile-highlight\.mp4/);
  assert.match(formalPresentation, /CI-generated product showcase media/);
});

test("application shell CI explicitly certifies narrow mobile screen contracts", () => {
  assert.match(workflow, /playwright\/mobile-screen\.spec\.ts/);
  assert.match(workflow, /mobile-screen\.spec\.ts --project="Mobile Chrome"/);
});

test("generated project import review has a fatal full Chromium certification lane", () => {
  const command = packageJson.scripts?.["test:project-import-review-browser"] || "";
  assert.match(command, /project-import-review\.spec\.ts/);
  for (const project of [
    "Desktop Chrome",
    "Mobile Chrome",
    "Mobile Chrome Landscape",
    "Tablet Touch",
    "Reduced Motion",
  ]) {
    assert.ok(command.includes(`--project="${project}"`), `import review missing ${project}`);
    assert.ok(
      workflow.includes(`grep -F '[${project}]' /tmp/project-import-review-list.txt`),
      `workflow discovery gate missing ${project}`,
    );
  }
  assert.match(workflow, /project-import-review-browser:\n\s+runs-on:/);
  assert.doesNotMatch(
    workflow.match(/project-import-review-browser:[\s\S]*?(?=\n {2}[a-z-]+-browser:)/)?.[0] ?? "",
    /continue-on-error:\s*true/,
  );
  assert.match(workflow, /run:\s*pnpm test:project-import-review-browser/);
});

test("showcase pacing is re-measured on shared CI runners without weakening the thresholds (#1226)", () => {
  // A single measurement on a shared runner misses 95% about one run in seven on identical code.
  // Retrying re-measures; every accepted artifact still passes the strict check unchanged.
  assert.match(highlightConfig, /retries:\s*process\.env\.CI\s*\?\s*2\s*:\s*0/);
  assert.match(highlightSpec, /MIN_PACED_INTERVAL_RATIO\s*=\s*0\.95/);
  assert.match(highlightSpec, /MAX_PACED_INTERVAL_SECONDS\s*=\s*0\.022/);
  assert.match(highlightSpec, /MIN_PACED_INTERVAL_SECONDS\s*=\s*0\.012/);
});

test("costly Timeline certifications run only after the existing fast checks pass", () => {
  const jobs = /\njobs:\n([\s\S]*)/.exec(workflow)?.[1];
  assert.ok(jobs);
  const gates = "    needs: [syntax, test-accompaniment, types, architecture-types]";
  const gatedIds = new Set();
  for (const match of jobs.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|(?![\s\S]))/gm)) {
    const [, id, body] = match;
    if (body.split("\n").includes(gates)) gatedIds.add(id);
  }
  assert.deepEqual([...gatedIds].sort(), [
    "application-shell-browser",
    "contextual-authoring-browser",
    "dense-world-force-performance",
    "graph-touch-browser",
    "guided-overview-browser",
    "interaction-browser",
    "pages-runtime-browser",
    "production-d3-performance",
    "project-import-review-browser",
    "project-persistence-browser",
    "retained-performance-browser",
    "reusable-components-browser",
    "structural-composition-browser",
    "timeline-continuity-browser",
    "viewport-date-browser",
    "world-dag-performance",
    "world-force-performance",
    "world-surface-certification-browser",
  ]);
});
