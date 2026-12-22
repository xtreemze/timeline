# Testing and certification

Lūm treats test discovery, execution and merge gating as part of the product contract.

## Authoritative unit suite (Vitest via Vite+)

`pnpm test` runs `vp test run --config vitest.config.ts`, which discovers every
`tests/**/*.test.mjs` file (browser and highlight specs stay on Playwright). Tests import
`test`, `vi` and `onTestFinished` from `vite-plus/test`; use `vi.useFakeTimers()` for time. Focused `test:*` commands remain developer conveniences; they do
not define the complete suite.

A regression test must not require manual registration in `package.json` or CI. The
`test-infrastructure.test.mjs` contract verifies discovery against the filesystem.

## CI lanes

The `Timeline view` workflow runs for relevant pull-request and `main` changes. Static quality,
the complete Node suite, benchmarks, and browser certifications are kept independently observable so
one early failure does not hide unrelated evidence.

Browser, benchmark, showcase, Lighthouse, coverage, lint, and formatting results are diagnostic
unless a workflow explicitly promotes one to a production gate. GitHub Pages production deployment
uses its own build/runtime/type gates; diagnostic certification failures must not prevent an
otherwise valid build from deploying.

## Flakiness

Chromium browser tests retain retries for diagnostics and traces, but `failOnFlakyTests` is enabled
in CI. A test that fails once and passes on retry is therefore reported as a failed diagnostic lane
rather than being silently treated as clean.

## Browser scope

The current release target is Chromium (Chrome/Edge). The matrix covers desktop, portrait phone,
landscape phone, tablet touch and reduced motion. Historical WebKit/Safari measurements are not
current release certification.

## Built web client UX audit

Run `pnpm exec playwright test -c playwright.ux.config.ts` from a clean Git checkout
with dependencies and Playwright Chromium installed. The command builds the web client
and service worker in `dist/`, starts its own local preview at `http://127.0.0.1:4186/lum/`
and runs serially with no retries. Avoid concurrent builds in the same checkout.

The five browser profiles exercise Project actions, contrast, World startup and a
light/dark story journey. The journey opens Browse, rotates touch screens while the
sheet is open, selects a story, returns to the original size, advances and reloads.
It checks page overflow and hit targets before interaction. Suites that set their
own devices or sizes run once under **Scenario viewports**. This focused audit
complements the full browser suite and separate performance certification.

Each invocation writes `test-results/ux/<timestamp>/`. Open the HTML report with
`pnpm exec playwright show-report test-results/ux/<timestamp>/report` using the
actual directory name. Check the revision and dirty flag in `results.json` before
comparing runs. Inspect first-failure traces and the attached screenshots. To
investigate an intermittent failure, append `ux-journey --repeat-each=3` to the
audit command. Report repeats separately and retain the original result. Copy
evidence you need to keep before cleaning test outputs.

## Test style

Use source/configuration inspection for architecture, build and policy invariants. User-observable
behavior should be proved through executable functions, DOM behavior or Playwright rather than only
by matching implementation text.
