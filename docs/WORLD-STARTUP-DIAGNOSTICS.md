# Synthetic WorldSurface startup diagnostics (#1470)

This opt-in harness observes a single public fictional casebook, **Nine classic tales**. It is not a timing gate, does not alter production behavior, and must not be used on hosted/private projects. Results stay under ignored `test-results/world-startup/`. Do not commit raw browser traces, screenshots, or network records.

## Reproduce

On an ordinary checkout with the pinned Playwright installation:

```sh
pnpm exec playwright install chromium
node --test tests/diagnostics/world-startup-diagnostics.node.mjs
node scripts/diagnose-world-startup.mjs --profile baseline
node scripts/diagnose-world-startup.mjs --profile cpu4 --out test-results/world-startup/cpu4
node scripts/diagnose-world-startup.mjs --profile network-fast3g --out test-results/world-startup/network-fast3g
node scripts/diagnose-world-startup.mjs --profile fast3g --out test-results/world-startup/fast3g
node scripts/diagnose-world-startup.mjs --profile slow3g --cold-only --out test-results/world-startup/slow3g
node scripts/diagnose-world-startup.mjs --profile baseline --instrument --cold-only --out test-results/world-startup/gl-probe
```

The default target is the public Pages `/timeline/lum/` and the script verifies its exact revision. A loopback build may be observed with `--url http://127.0.0.1:4173/lum/`; verify the served build revision independently. URLs with private paths, credentials, query strings, or hash fragments fail closed. Fresh contexts disable service workers to compare cold vs same-context warm HTTP cache. Browser executable and optional ANGLE backend can be chosen explicitly (`--executable <path> --angle d3d11` on a suitable Windows GPU). Report GPU and browser identity rather than implying mobile GPU emulation. Network and CPU shaping use CDP; the browser is mobile touch viewport, not a physical handset.

`--instrument` adds transparent GL wrappers **only to the test page** before application startup. They call each native method once with the same receiver and arguments, preserve native results/exceptions/validation, and do not request the extension on the application's behalf. They observe link epochs, KHR completion checks, status/validation and reflection (including transform feedback). A query in “unknown” completion state means no completion query was observed, not proof it was actually pending. Diagnostic overhead and bounded event logs are explicit; do not compare instrumented timing to uninstrumented timing as a speedup. Inspect `dropped` before using query counts.

## Evidence boundaries

- DOM, API, timeline DOM, renderer attribute and world-ready predicate (canvas + accessible status + two rAFs) are separate milestones. The pixel probe checks actual marker pixels/spread, then trusted touch must result in actual entity pick, changed timeline readout and visible occurrence details; failing these exits nonzero. The screenshot/CPU pixel inspection itself adds overhead. No thresholds in normal certification are relaxed.
- CDP `Network.loadingFinished.encodedDataLength` includes encoded bytes for cross-origin resources even when ResourceTiming omits them. Redirect/cache metadata and incomplete requests are recorded separately. A total at world-ready is the bytes completed by that checkpoint, not a complete-session total. Network image initiator stack/attachment visibility is a diagnostic hint, not proof a request was started solely by the recorded element.
- Long-task and long-animation-frame details, request waterfall, native query times and actual outcomes are recorded as JSON. First-frame/interaction proxies based on two rAFs are not standardized LCP/INP.
- Do not use the probe in production, bypass GL validation, replace semantic or rendering authority, or silently change backend. A supported KHR capability does not alone establish that deck.gl/luma.gl use an asynchronous pipeline lifecycle.

Lūm pins deck.gl/luma.gl 9.4.2. The exact WebGL package source uses `WebGLDeviceFeatures.has` to decide whether `WEBGLSharedRenderPipeline._linkShaders` awaits `COMPLETION_STATUS_KHR`. Its render-pipeline constructor then calls `getShaderLayoutFromGLSL`, which queries `TRANSFORM_FEEDBACK_VARYINGS`. Diagnose the feature and call ordering before proposing an upstream adapter change. See [Khronos extension specification](https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/).
