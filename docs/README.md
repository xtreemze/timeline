# Lūm documentation

[Product overview](../README.md) · [Contributor instructions](../AGENTS.md) · [Test configuration](../package.json)

The continuum owns durable meaning. Documents below define domain semantics, evidence handling, interchange, and projections. Product-facing copy uses **Lūm**; compatibility identifiers remain versioned.

## Start with your task

- [BRAND.md](BRAND.md) — product name, mark, palette, tagline, voice, and brand integration rules.
- [LUM-TERMINOLOGY.md](LUM-TERMINOLOGY.md) — canonical product/domain vocabulary and compatibility naming policy.
- [ARCHITECTURE-BOUNDARIES.md](ARCHITECTURE-BOUNDARIES.md) — ownership boundaries and dependency direction.
- [CONTRIBUTOR-ARCHITECTURE.md](CONTRIBUTOR-ARCHITECTURE.md) — implementation and review contract for human and automated contributors.
- [EVENT-COMPOSITION.md](EVENT-COMPOSITION.md) — what makes one event, moments inside compound events, significance and collapse.
- [GUIDED-OVERVIEW.md](GUIDED-OVERVIEW.md) — chapters, lead events and the start-to-end path through a project.

- [EVENT-ASSESSMENTS.md](EVENT-ASSESSMENTS.md) — keeping facts apart from hypotheses, investigations, findings and outcomes on one event.
- [GRAPH-MODELING-RULES.md](GRAPH-MODELING-RULES.md) — normative entity/relationship/occurrence rules.
- [SPATIOTEMPORAL-PROJECTION.md](SPATIOTEMPORAL-PROJECTION.md) — shared chronology/world activation and projection model.

| Task | Read first |
| --- | --- |
| Model a chronology | [Canonical occurrences](CANONICAL-OCCURRENCES.md) · [Graph modeling](GRAPH-MODELING-RULES.md) |
| Review evidentiary claims | [Evidence model](EVIDENCE-MODEL.md) · [Case methodology](CASE-ANALYSIS-METHODOLOGY.md) · [Evidence review gates](EVIDENCE-REVIEW-GATES.md) |
| Import or export a project | [Portable project contract](LUM-PROJECT-INTERCHANGE.md) · [Developer tooling](LUM-DEVELOPER-TOOLING.md) |
| Implement a capability | [Architecture boundaries](ARCHITECTURE-BOUNDARIES.md) · [Contributor contract](CONTRIBUTOR-ARCHITECTURE.md) |
| Certify a change | [Testing](TESTING.md) · [Agent execution contract](../AGENTS.md) |

## Complete contract catalogue

### Product and vocabulary

- [brand](BRAND.md) — product name, mark, palette, tagline, voice, and brand integration rules.
- [Lūm terminology](LUM-TERMINOLOGY.md) — canonical product/domain vocabulary and compatibility naming policy.
- [formal presentation](FORMAL-PRESENTATION.md) — formal/export presentation rules.
- [narrative fiction mode](NARRATIVE-FICTION-MODE.md) — fiction/narrative use without weakening the canonical model.

### Canonical domain and evidence

- [graph modeling rules](GRAPH-MODELING-RULES.md) — normative entity/relationship/occurrence rules.
- [canonical occurrences](CANONICAL-OCCURRENCES.md)
- [event composition](EVENT-COMPOSITION.md) — what makes one event, moments inside compound events, significance and collapse.
- [event assessments](EVENT-ASSESSMENTS.md) — keeping facts apart from hypotheses, investigations, findings and outcomes on one event.
- [semantic actors and occurrences](SEMANTIC-ACTORS-AND-OCCURRENCES.md)
- [evidence model](EVIDENCE-MODEL.md) — source, evidence, provenance, locators, and trace semantics.
- [case analysis methodology](CASE-ANALYSIS-METHODOLOGY.md) — analytical claims, theses, contradictions, and proof graphs.
- [investigative unknowns](INVESTIGATIVE-UNKNOWNS.md)
- [forensic case benchmark](FORENSIC-CASE-BENCHMARK.md) — case-oriented benchmark and presentation constraints.
- [evidence review gates](EVIDENCE-REVIEW-GATES.md)

### Architecture and data ownership

- [architecture boundaries](ARCHITECTURE-BOUNDARIES.md) — ownership boundaries and dependency direction.
- [contributor architecture](CONTRIBUTOR-ARCHITECTURE.md) — implementation and review contract for human and automated contributors.
- [data layer](DATA-LAYER.md)
- [project persistence](PROJECT-PERSISTENCE.md) — local-first project repository boundary.
- [reusable temporal kernel](REUSABLE-TEMPORAL-KERNEL.md)

### Time, place and projections

- [temporal graph architecture](TEMPORAL-GRAPH-ARCHITECTURE.md) — temporal/topological behavior and graph-facing contracts.
- [timeline v3 architecture](TIMELINE-V3-ARCHITECTURE.md) — retained chronology architecture and interaction details.
- [spatiotemporal projection](SPATIOTEMPORAL-PROJECTION.md) — shared chronology/world activation and projection model.
- [retained timeline performance](RETAINED-TIMELINE-PERFORMANCE.md) — retained scene performance model and certification.
- [trajectories](TRAJECTORIES.md)
- [3d place assets](3D-PLACE-ASSETS.md)
- [standards and prior art](STANDARDS-AND-PRIOR-ART.md) — standards and external design/technical references.

### Interchange and developer tooling

- [interchange](INTERCHANGE.md) — general import/export contract.
- [Lūm project interchange](LUM-PROJECT-INTERCHANGE.md) — strict portable `.lum.json` contract.
- [temporal spatial interchange](TEMPORAL-SPATIAL-INTERCHANGE.md) — precise temporal/spatial serialization and browser integration.
- [Lūm developer tooling](LUM-DEVELOPER-TOOLING.md) — CLI, formatter, linter, schemas, LSP, and agent context.
- [Lūm agent proposals](LUM-AGENT-PROPOSALS.md) — typed reviewable AI/agent change proposals and candidate application.
- [calendar export](CALENDAR-EXPORT.md)

### AI and integration

- [webmcp memgraph](WEBMCP-MEMGRAPH.md) — WebMCP authoring and Memgraph relay/round-trip.
- [public mcp story generation](PUBLIC-MCP-STORY-GENERATION.md)
- [builtin ai inference](BUILTIN-AI-INFERENCE.md) — browser-native AI/OCR proposal pipeline and safety boundaries.
- [embedding](EMBEDDING.md)
- [project site kit](PROJECT-SITE-KIT.md)
- [reusable lit components](REUSABLE-LIT-COMPONENTS.md)

### Interaction, presentation and verification

- [frontend ui motion](FRONTEND-UI-MOTION.md) — responsive UI, motion, framework, and interaction boundaries.
- [e2e highlight reel](E2E-HIGHLIGHT-REEL.md) — deterministic product showcase generation.
- [testing](TESTING.md)

## Documentation rules

1. Product-facing prose says **Lūm**, not Timeline, unless discussing a compatibility identifier or the temporal projection.
2. Use **continuum** for canonical project meaning; timeline, world/graph, map, evidence, analysis, and story are projections.
3. Prefer links to canonical contracts over copying long rule sets into multiple documents.
4. Architecture documents describe ownership and invariants before implementation libraries.
5. Compatibility or migration behavior must be labeled as such.
6. Browser/version claims should point to executable configuration or tests whenever possible.
7. If a behavior becomes normative, encode it in tests or lint rules as well as prose.
