# Reusable Lit components

Status: expanding extraction, 2026-10-01.

Lūm contains interaction patterns that are useful outside its domain. Reuse must not pull the Lūm project model, occurrence grammar, graph projection, evidence model, or timeline physics into another application.

## Composer

`site/components/reusable/composer.ts` is a domain-neutral Lit combobox/composer. It owns:

- accessible combobox/listbox semantics;
- keyboard and wheel suggestion navigation;
- automatic centering of the active suggestion;
- optional multi-selection with inline chips;
- touch-size affordances;
- semantic color hooks and CSS parts;
- project-neutral input, selection, commit, and dismiss events.

The caller owns suggestion generation, grammar, validation, commands, persistence, and any icon system. This lets Lūm keep its occurrence-specific parser and investigative behavior while another project can supply entirely different options.

### Controlled and asynchronous suggestions

The composer never fetches. A host (network search, worker, index, model, command registry) owns the request, its cancellation, and pushes results in:

- `suggestions` and `selected` are host-controlled properties. Assigning them (or `value`) programmatically never emits `composer-input` or `composer-selection-change`; those events fire only for user actions and carry `detail.source === "user"`, so a host can write `value` back without a feedback loop.
- `filter="local"` (default) filters `suggestions` by `value`; `filter="none"` trusts the host to have filtered already (use it for async providers).
- `status` is `ready`, `loading` or `error` (with optional `status-message`). Loading and error render a status row, never fake options; `aria-busy` is set on the listbox while loading.
- When `suggestions` changes, the active option is kept by stable `id`. If it vanished or became disabled, the nearest enabled option becomes active (ties go to the following option). Streaming emissions therefore do not reset focus to the first row; typing does. `aria-activedescendant` is only ever set to a rendered, enabled option, and focus stays in the text input.
- Screen-reader announcements for loading and result counts are debounced (400 ms) and de-duplicated.
- `composer-async.ts` offers `createLatestOnlyGate()` for hosts: `begin()` aborts the previous request and returns `{ signal, isCurrent() }`, so a stale response is dropped before assignment. One component instance can be reused across providers.

The component lab (`site/component-lab-async-provider.ts`) contains a deterministic delayed provider that answers out of order on purpose.

Register a project-specific subclass so the reusable module does not reserve a global custom-element name.

## Imperative surface host

`site/components/reusable/imperative-surface.ts` centralizes the Lit/light-DOM boundary for renderers that must keep high-frequency scene ownership outside Lit. The retained timeline and Lūm world host both reuse it while retaining their different lifecycle policies.

## Retained timeline

`site/components/reusable/retained-timeline.ts` provides a Lit lifecycle boundary for high-frequency retained timeline renderers. Lit deliberately does not reconcile the scene children. A project supplies an imperative controller for geometry, pan/zoom, inertia, pointer capture, and retained item lifetime.

That boundary is appropriate for Lūm's timeline because reactive rendering every event on every gesture frame would work against the retained-window architecture. Other projects can provide different controllers without importing Lūm.

## Embeddable timeline and relationship graph

`site/components/reusable/embed-timeline.ts` and `embed-graph.ts` provide compact presentation components for other project sites. They consume host-owned projected display records and emit `luum-embed-select` events containing the selected canonical id. They do not import the Lūm project model, occurrence grammar, evidence model, or application state.

Branding is host-controlled through CSS custom properties including `--luum-embed-font`, `--luum-embed-ink`, `--luum-embed-paper`, `--luum-embed-panel`, `--luum-embed-line`, `--luum-embed-accent`, `--luum-embed-focus`, `--luum-embed-radius`, and `--luum-embed-shadow`. Node coordinates supplied to the graph are presentation-only and are never persisted by the component.

The production build publishes a stable ES-module entry at `/timeline/embed/luum-embed.js`. This entry registers `<luum-embed-timeline>`, `<luum-embed-graph>`, and the domain-neutral `<luum-embed-media-viewer>`, allowing a host project to use bounded presentation components without importing the Lūm application shell.

Timeline and graph selection progressively enhance with element-scoped View Transitions on Chromium 147+ while preserving the same state/event path when unsupported or when `prefers-reduced-motion` is active. The transition is presentation-only: host state and canonical identity remain authoritative.

Project sites should keep semantic HTML fallback for cross-project embeds. The embed module may enhance a history, relationship, or evidence surface, but a presentation page must remain understandable if the module is unavailable.

## Semantic hue

`site/components/reusable/semantic-hue.ts` synchronizes range and numeric hue editing and emits portable input/change events. It intentionally exposes hue only. The consuming design system remains responsible for saturation, lightness/value, contrast, dark/light theme mapping, and interaction-state emphasis.

## Media viewer

`site/components/reusable/media-viewer.ts` owns single-image pan and zoom interaction: pointer drag, pinch, wheel zoom, double-click/double-tap, keyboard panning, zoom steps, reset, caption and accessibility semantics. It has no occurrence, timeline, graph, slideshow, playback, provider, or persistence dependencies. The stable embed bundle exposes it as `<luum-embed-media-viewer>`.

This component deliberately does **not** grow slideshow sequencing, playback, sharing, or download authority. Slipmat's pure slideshow model already owns deterministic slide sequencing/capability decisions; cross-project slideshow extraction should adapt that model rather than reimplement it here.

## Storybook

Storybook (web-components on Vite) is the component catalogue; see [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md). `site/component-lab.html` remains for Playwright-driven interaction tests. Every reusable component needs a story in `site/ui/stories/`, enforced by `tests/storybook-policy.test.mjs`.
