# Local multi-model query and persistence boundary

Status: incremental architecture proposal. This does not change the portable Lūm format, the deployed reader, browser storage, or any case data.

SurrealDB's distinction between [ordinary records, typed relations, and derived views](https://surrealdb.com/docs/reference/query-language/statements/define/table) is useful even without embedding SurrealDB. Pick the read structure by the question; don't turn every item into another entity or force record filters through traversal. Keep one canonical project and existing evidence/proposal authority.

| Local read need | Suitable structure | Authority |
|---|---|---|
| Open an occurrence, evidence reference, source, place, or story by ID | Typed record lookup | Existing canonical IDs and collection contracts |
| Find occurrences by date, geography, time precision, source, or story | Bounded record filters and, when needed, scoped indexes | Canonical occurrence/fact/geo projections; preserve unknown and unverified values |
| Find connections, neighbors, directed paths or shared intermediaries | Existing adjacency/semantic graph and bounded query dialect | Canonical typed relationships and evidence, not view-only similarity |
| Find passages/metadata by exact identifier, text or likeness | Derived inverted text or bounded similarity index, only after measurement | Immutable evidence version, reviewer-approved text boundaries and precise source locators |
| Count trends, describe a case, compute centrality | Recomputable view over an explicitly scoped revision, window and policy | Never canonical fact; show provenance/coverage and do not infer weight or guilt |

## Where to build

- Extend [the shared query service](../src/application/project-query-service.ts), [its existing tool projection](../src/application/project-query-tools.ts), and [semantic adjacency owner](../src/application/semantic-graph-index.ts), not separate UI-specific graph state. The browser, CLI and agent surface should share semantics where capabilities overlap; selecting particular fields and restricting evidence stays a caller grant decision. Do not equate public WebMCP availability with privileged source access.
- Keep canonical portability; stable IDs; evidence source, material vs recorded time, precision, supported location, contradictions and unknowns. Keep render layout and hit scores separately derived. A cached row needs project key, accepted revision and applicable policy/version; for durable indexes include a content digest and rebuild on mismatch. Apply authorized scope before results, counts, ranking or traversal, and to every result. An index is neither a permission store nor proof of a relationship.
- Start in memory per open project with exact/synthetic tests and measure cold open, warmed search, update/rebuild, query bounds and memory across realistic sizes. Make graph construction lazy only when measured and behavior-preserving; route joins through deterministic indexes, not duplicate app state. Add a worker or browser-native persistent index only for measured bottlenecks. Test against the underlying canonical fixture and compare against cloud counterparts where their supported semantics overlap, not by sharing credentials or treating one runtime as automatically equivalent.

## Persistence migration is separate

The repository has a [project-keyed IndexedDB adapter](../site/persistence/indexeddb-project-repository.ts) with latest and checkpoint writes and revision compare-and-set. The main workspace currently still uses a compatibility single-project local storage session path; the existence of the adapter is not proof of multi-case durability in the app. Before enabling a multi-case switcher, inspect which authority actually serves each mode:

1. Back up or export the previous session. Design a one-time migration with an explicit project key, schema/format validation, atomic first committed project plus checkpoint, and a read-back check. Keep old data until the confirmed replacement opens and can export. Never silently merge or autofill a legacy slot into two different projects.
2. Scope file/evidence identities to the project and canonical document/reference version where applicable. Add same-ID/different-project tests, migration interruption/retry, local quota failure, cross-tab conflict, disabled/cleared storage, and explicit local-only/offline behavior. Source bytes and case credentials are not query caches. On sign-out/permission loss, private hosted sessions must not persist to a browser repository unless the user explicitly enables a protected offline copy and the repository supports that scope.
3. For a multi-case local search, open only explicitly selected and permitted case scopes. A cross-case view needs reviewed linkage; neither external identity, names nor matching vectors merge memberships or facts. Inspect visibility before displaying cross-case hits or aggregates.

## Engine options

Keep the native browser/IndexedDB repository and canonical TypeScript query owner first. [SurrealDB's browser WASM engine](https://surrealdb.com/docs/reference/javascript/engines/wasm) is worth a synthetic worker comparison if the current architecture hits a measurable threshold: use a disposable in-memory index first, measure WASM startup/bundle bytes and memory, then evaluate the exact installed version's persistence, browser storage constraints, and eviction/recovery. The older SurrealDB-specific IndexedDB engine was removed in 4.0; migration of a SurrealDB-created store is not migration of a Lūm repository. No replacement local engine, third-party embedding service or new persistence layer is required to implement record filters today.

Acceptance: demonstrate a date/source/place-constrained lookup and a neighbor query on the same accepted synthetic revision without reading an unrelated case; preserve old imports/edits/exports and unknown precision; distinguish no result from capped results; record measured trade-offs before choosing a storage or query-engine migration.
