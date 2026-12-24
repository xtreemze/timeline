# Architecture contract for contributors

Lūm is an occurrence-centered spatiotemporal knowledge system with multiple coordinated projections. The repository and some compatibility APIs retain `timeline` / `Timeline` identifiers; product-facing prose should follow [BRAND.md](BRAND.md) and [LUM-TERMINOLOGY.md](LUM-TERMINOLOGY.md). Changes should preserve the dependency direction and domain invariants below, regardless of whether the contributor is human or automated.

## Dependency direction

The intended flow is:

```
sources / adapters
      ↓
candidate claims / reconciliation
      ↓
canonical domain
      ↓
application commands and state
      ↓
projections
      ↓
layout / interaction planning
      ↓
renderer and UI adapters
```

Core code under `src/domain`, `src/application`, `src/projection`, pure `src/layout`, and pure `src/interaction` must not depend on DOM, CSS, browser storage, deck.gl, luma.gl, Cosmos, Sigma, Leaflet, Orb, Lit, or other renderer/provider state. Explicit surface/renderer adapter files are the bounded exception because they bridge core projections to execution technologies.

Dependencies point inward:
- domain does not import application, projection, layout, interaction, UI, or renderers;
- application does not import projection, layout, or interaction;
- projection does not import layout or interaction;
- renderer/UI adapters may consume core contracts, never the reverse.

## Canonical model invariants

- Entities are durable nouns with independent identity.
- Relationships are directed subject-action-object facts between different entities.
- Relationship predicates are concrete actions. Generic association labels and noun-bearing predicates are invalid.
- Self-relations are invalid.
- Time and place are relationship/occurrence context, not graph nodes.
- Places are reusable spatial records, not semantic graph entities.
- Categories organize chronology only.
- Stories provide narrative membership/order; they are not graph topology.
- Accepted inferred facts retain their source/provenance.
- Canonical IDs are stable and renderer-neutral.

Do not place deck/luma/Cosmos/Sigma/Orb/Leaflet objects, Lit/DOM nodes, CSS state, camera coordinates, rendered-instance offsets, visual altitude, GPU resources, or renderer handles in canonical serialization.

## Mutation ownership

UI handlers do not mutate canonical arrays directly. Canonical changes should pass through application/domain commands that:
1. validate the requested change;
2. return a new state/revision;
3. preserve provenance and stable IDs;
4. leave the input state unchanged.

The architecture linter ratchets existing direct-mutation and ambient-global debt downward. Do not raise a baseline merely to make a PR pass.

## Projection and layout rules

Projections are deterministic functions of canonical state and explicit view state. They must not rewrite canonical data. The retained timeline and the globe-first world surface share one `SpatiotemporalViewport` and one occurrence-activation rule. Geography and relational topology converge in `WorldProjection`; legacy graph/map projections are migration adapters, not independent sources of time or place semantics. See `docs/SPATIOTEMPORAL-PROJECTION.md`.

Timeline chronology uses retained scene identity:
- semantic zoom may change representation but must not make an intersecting occurrence disappear;
- ranges remain discoverable while their extent intersects the render window;
- stable canonical IDs drive retained scene keys;
- continuous interaction keeps retained material alive; expensive structural reconciliation happens at commit.

Workspace placement uses `src/layout/workspace-layout.ts`. Measure real rectangles at the UI boundary, then pass candidates, protected regions, exclusion zones, safe insets, and anchors to the planner. Do not create a second independent popover-clamping policy.

## Interaction rules

One interaction epoch has one owner: timeline or world surface; legacy graph/map adapters use the same coordinator during migration. The shared contract in `src/interaction/interaction-coordinator.ts` owns acquisition, classification, ownership, settling, and completion semantics.

Pointer Events are the baseline direct-manipulation model. The shared acquisition/affordance policy in `src/interaction/surface-input-policy.ts` defines primary-pointer eligibility, activation keys, and cursor intent. Renderer-native controllers still own camera mechanics: deck.gl 9.4/mjolnir owns world pan/rotate/pinch/wheel/keyboard camera input, Leaflet owns map zoom and keyboard camera input, and the retained timeline owns its weighted temporal camera. Do not add a second recognizer for a gesture the renderer already owns.

Across surfaces:
- primary mouse, pen, and touch are first-class; Ctrl-modified and secondary-button gestures are not captured for direct manipulation;
- background direct manipulation uses `grab`/`grabbing`; actionable objects and expandable clusters use `pointer`; cluster activation expands/scatters members in place without changing canonical selection or camera zoom;
- click/tap selects or activates the surface object; Enter and Space are equivalent object-activation keys when the surface itself owns activation;
- Tab/Shift+Tab remain native and must never be trapped by a camera surface;
- arrow keys and +/- stay with the active renderer/navigation controller rather than being reinterpreted by a parallel listener;
- one-finger world touch pans unless a stationary long-press arms node dragging; a second touch yields immediately to multi-touch camera control;
- world touch node-drag arbitration is renderer-neutral in `src/interaction/world-touch-drag-arbiter.ts`; adapters schedule browser thresholds and perform picking, but must not redefine hold timing, delayed-event classification, or pointer ownership;
- pinch/multi-touch gestures stay renderer-owned; node/object dragging must stop propagation only after it has actually claimed the gesture;
- every pointer-capture path must handle `pointercancel` and `lostpointercapture`; Escape/cancel/back is resolved at the owning surface or application-navigation layer.

Depth picking and renderer-specific drag/zoom APIs remain behind adapters; application gesture meaning stays Lūm-owned.

## Renderer certification

WebGL2 through deck.gl is the only world renderer (Carlos, 22 Dec 2026). WebGPU
is experimental upstream and was removed with its adapter, certification
workflow and `?renderer=webgpu` option. The mandatory Timeline view workflow
retains production world visibility, renderer health, interactions and
performance checks.

## Responsive/mobile rules

Mobile is the baseline:
- no primary document scrolling;
- no fixed desktop minimum width;
- no viewport-width breakpoint logic in JavaScript;
- CSS/container queries own responsive composition;
- measured geometry in JavaScript is allowed only for semantic placement;
- top-layer controls must stay inside the visual viewport and outside protected chrome;
- hover behavior requires keyboard/focus equivalence;
- user zoom must remain enabled.

Portrait and landscape are both first-class touch layouts.

## Determinism and scale

Tests and benchmarks should use deterministic fixtures. Avoid randomness, wall-clock time, or unstable iteration order in domain/projection/layout code unless values are explicit injected inputs.

Current certification covers:
- retained chronology at 10k, 50k, and 100k occurrences;
- graph projection at 1k, 10k, and 50k nodes by default;
- sparse/range-heavy chronology;
- focused graph neighborhoods;
- mobile Chrome portrait and landscape;
- tablet touch;
- reduced motion;
- retained DOM churn and input-to-visual latency.

Only introduce temporal indexes, workers, caches, or renderer complexity when measured evidence shows the existing simpler path is insufficient.

## Migration and compatibility

Compatibility shims are temporary boundaries, not new architecture. New canonical features should be implemented in the typed core first. A migration must surface invalid, unresolved, or lossy records rather than silently dropping them.

When removing a compatibility path:
1. characterize its required behavior;
2. make the typed/core replacement green;
3. migrate consumers;
4. remove the shim and lower any architecture baseline in the same change.

## PR review checklist

A PR touching architecture should answer:

- Which canonical invariant or public contract changes?
- Which RED tests characterize the missing behavior?
- Does the implementation preserve stable canonical identity?
- Are dependencies still inward-only?
- Is canonical state mutated only by commands?
- Are projections/layout deterministic?
- Does interaction have one owner and complete correctly on cancellation?
- Are phone/tablet portrait and landscape still reachable without document scrolling?
- Did any compatibility/global/direct-mutation baseline increase? If so, the architecture is not ready to merge.
- For performance changes, what measured evidence justifies the added complexity?

Every behavior change follows test first: RED → GREEN → REFACTOR. Add or modify the smallest executable invariant/characterization test first, run it, and observe it fail for the intended reason before changing production code. Then make the minimum implementation change that turns it green, and refactor only while the relevant suite remains green. A recurring failure always receives its regression test before its implementation fix.

Prefer small PRs that turn a named failing contract green. Do not weaken tests, broaden suppressions, increase timeouts, or add source-string exceptions to bypass a failing architectural rule.

## Chart layout engine

`src/layout/layered-dag.ts` is Lūm's own layered layout (longest-path layering,
median and adjacent-swap crossing reduction, bounded exact search for tiny
graphs, greedy coordinates). It serves the default chart path and the automatic
"longest path + optimal decross" candidate. The optional d3-dag operators
(simplex layering, simplex/quadratic/centred coordinates, Zherebko, grid) live
in `src/layout/world-dag-expert.ts` and load on demand through
`loadWorldDagExpertEngine()`; their LP and QP solvers are never part of the
default download. A layout that asks for an expert operator before the engine
arrives uses the default path, and `WorldViewRuntimeController` arranges again
when the engine has loaded. Expert choices are session-only inspector settings,
never stored in a project.
