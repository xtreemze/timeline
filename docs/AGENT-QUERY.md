# Querying a Lūm project as an agent

A Lūm project file is a self-contained, source-cited record. `lum-query` lets an AI agent, or a person at a terminal, read any part of it without the browser, a database or a network. It is read-only and ships with this repository.

```sh
pnpm lum-query describe case.lum.json                 # start here
pnpm lum-query cypher case.lum.json "MATCH (a:Person)-[r]->(b) RETURN a.name, type(r), b.name, r.edtf, r.sourceIds ORDER BY r.start LIMIT 20"
pnpm lum-query timeline case.lum.json --span 2010-05/2011-02 --basis official
pnpm lum-query source case.lum.json E-0017            # what does this source support?
pnpm lum-query audit case.lum.json                    # where is the record weak?
pnpm lum-query prov case.lum.json > case.prov.jsonld  # W3C PROV-O JSON-LD
pnpm lum-query mcp case.lum.json                      # stdio MCP server
```

`<project>` can be a `.lum.json` file, a `.lum-manifest.json` bundle (checksums are verified; media stays external), a directory holding a bundle or `.module.lum.json` modules, or several module files (see `lum bundle` and `lum split` in `docs/LUM-DEVELOPER-TOOLING.md`).

Private projects stay on the machine that holds them. This repository is public: never commit case data here, and point the tools at a file in a private repository.

## MCP configuration

Local stdio, for Claude Code or any MCP client:

```json
{
  "mcpServers": {
    "case-file": {
      "command": "node",
      "args": ["/path/to/timeline/scripts/lum-query.mjs", "mcp", "/path/to/case.lum.json"]
    }
  }
}
```

Tools (all `readOnlyHint`): `lum_describe`, `lum_cypher`, `lum_get`, `lum_search`, `lum_timeline`, `lum_facts_for_source`, `lum_audit`, `lum_overview`, `lum_subgraph`, `lum_batch`, `lum_export_provenance`.

## Spending few tokens

The graph should make an agent cheaper, not dearer. Work from broad to deep and batch:

1. **One request for the first look.** `lum_batch` runs up to 25 calls and returns every result, each with its own `ok` or `error`:
   `[{"tool":"lum_describe"},{"tool":"lum_overview","args":{"level":1,"top":5}},{"tool":"lum_audit"}]`.
   `maxChars` (default 60,000) caps the reply; calls that would overflow are skipped with a note, never cut mid-record.
2. **Overview before detail.** `lum_overview` level 0 is the headline (span, counts, leading events, most connected actors, common actions, weak-date and unsourced counts); level 1 adds each story with its leading events; level 2 adds each year. Rows are arrays named by `columns`. Leading events follow the project's own `attributes.significance`, else the derived weight in `docs/EVENT-COMPOSITION.md`.
3. **Compact rows.** Pass `compact: true` to `lum_cypher` for arrays instead of objects. The CLI prints compact JSON unless you pass `--pretty`.
4. **Scope to what matters.** `lum_subgraph` returns only the entities and facts of the event ids you give, the same set the map shows when exactly those events are selected. `lum_timeline` takes a span, entity, story or basis. Return only the columns you need in Cypher.
5. **Deep dive last.** `lum_get` for one record with its facts and sources; `lum_facts_for_source` to trace a source.

```sh
pnpm lum-query batch case.lum.json '[{"tool":"lum_overview","args":{"level":1}},{"tool":"lum_cypher","args":{"query":"MATCH (a)-[r]->(b) WHERE r.weakPrecision RETURN r.id, r.edtf","compact":true}}]'
pnpm lum-query overview case.lum.json --level 2 --top 3
```

In the browser the same tools are `timeline.query_*`; inside `timeline.query_batch` name the inner tools `lum_*`.

The in-browser WebMCP surface (`timeline.*`) remains the editing and validation interface. The same read-only tools are also registered there under `timeline.query_` (`timeline.query_describe`, `timeline.query_cypher`, `timeline.query_overview`, `timeline.query_batch`, and so on); they read the project open in the page (workspace `items` and `evidence` are mapped onto occurrences and sources without adding anything). Both surfaces share `src/application/project-query-tools.ts`.

## Combine local time, place, and sources

In the open Lūm workspace, one `timeline.query_timeline` call can filter the existing chronology by date window, exact source record ID, and distance to a recorded place point. For example, on a synthetic workspace:

```json
{"span":"2026-03-10","sourceId":"source-a","radius":{"longitude":179.99,"latitude":0,"meters":4000},"limit":10}
```

All supplied filters apply together, including existing entity, place, story and basis filters. The source must exist in the active project and be specifically cited by the occurrence; citations belonging only to a related action, person or place do not substitute. Radius is horizontal WGS84 point proximity in meters (maximum 1,000 km), checked once per relevant place for this call. Unknown places and non-point geometries do not match a radius filter; no centroid, unrelated point or precise occurrence location is inferred. A radius-only search can still return an occurrence with an unknown date. The result keeps existing occurrence/source IDs and precision, not raw coordinates, and resolves equal chronology keys by stable ID. This is the same `lum_timeline` tool in shared local MCP/batch execution. It does not open another workspace or contact a remote database.

## Graph view

The project is projected into a labelled property graph. Nothing is inferred.

| Node label | Source record |
| --- | --- |
| `Entity` plus `Person`, `Organization`, `Group`, ... | `entities[]` |
| `Occurrence` | `occurrences[]` (the dated chronology items) |
| `Place`, `Source`, `Story`, `Category` | the matching collections |

Every canonical relationship becomes one directed edge typed by its predicate in UPPER_SNAKE_CASE (`kidnaps` is `KIDNAPS`). Structural edges are `INVOLVES`, `OCCURS_AT`, `CITES`, `IN_STORY` and `IN_CATEGORY`.

Edge properties on facts: `id`, `predicate`, `start`, `end`, `edtf`, `precision`, `weakPrecision`, `isRange`, `placeId`, `occurrenceIds`, `sourceIds`, `basis`, `classification`, plus any other relationship attributes. Occurrence properties: `title`, `description`, the same time properties, `placeId`, `sourceIds`, `basis`, `classification`, `dateNote`, `categoryId`.

## Query language

A read-only subset of openCypher, the language that ISO/IEC 39075:2024 GQL builds on and that Memgraph and Neo4j speak. Supported: `MATCH`, `OPTIONAL MATCH`, `WITH`, `RETURN [DISTINCT]`, `WHERE` (comparison, `AND/OR/XOR/NOT`, `IN`, `CONTAINS`, `STARTS WITH`, `ENDS WITH`, `=~`, `IS [NOT] NULL`), `ORDER BY`, `SKIP`, `LIMIT`, aggregation (`count`, `collect`, `min`, `max`, `sum`, `avg`), relationship type alternation, variable-length paths up to 8 hops, `$parameters`, and a small function set (`id`, `type`, `labels`, `keys`, `size`, `coalesce`, `toLower`, ...). Writes (`CREATE`, `MERGE`, `SET`, `DELETE`, `CALL`) are rejected with an error. Queries over 4,000 characters, regular expressions over 200 characters and results over 50,000 intermediate rows are refused.

Query anything the subset cannot express in a full engine: the existing Memgraph export (`docs/WEBMCP-MEMGRAPH.md`) loads the same project into Memgraph.

## Dates

Times are ISO 8601-1 strings truncated to their recorded precision, with EDTF (ISO 8601-2) intervals: `2010`, `2010-05`, `2010-05-06`, `2010-05-06T14:30`, `2010-05/2011-02`. `..` is an open end. The `~` and `?` suffixes appear only when a point carries `certainty: "approximate"` or `"uncertain"`. `weakPrecision` is true when the day is unknown; a reader should say "in May 2010", not "on 1 May 2010". Window filters (`--span`) match any occurrence whose extent overlaps the span.

## Provenance

`lum-query prov` writes JSON-LD using W3C PROV-O and OWL-Time. Each relationship is a `lum:Fact` (a `prov:Entity`) that is `prov:wasDerivedFrom` its sources and `prov:wasGeneratedBy` its occurrence; occurrences are `prov:Activity`; entities of type person, organization and group are `prov:Agent`. A Fact records what a source says, not that it is true.

## Audit

`lum_audit` reports weak precision, date notes, unsourced facts, orphan entities, near-duplicate names (accent, case and honorific folding, edit distance, subset of name tokens) and dangling references, plus the composition rules (EVENT-COMPOSITION.md) and the case-file standards (CASE-FILE-STANDARDS.md: verbs in names, predicate form, date order, long spans, corroboration, significance coverage, source identification, place specification). It reports weakness only.

It uses the same vocabulary as the in-app precision audit (`src/domain/precision-audit.ts`): precision findings carry `reasons` of `coarse-date`, `range`, `approximate` (any `certainty` other than `exact`) or `unsourced`, and duplicate findings carry `same-name`, `contained-name` or `similar-spelling`. `attributes.distinctFrom` on an entity lists ids a reviewer confirmed are different, and silences that pair. The in-app audit works on workspace items; this one works on the canonical project. Keep the two vocabularies identical.

## Rules for readers

1. Say what the record states and cite the source ids; do not add opinion.
2. A missing record is not evidence that something did not happen.
3. An account (family, owner, press) is an account; `basis` says which.
4. Report the recorded precision; never invent a day.
5. `identityResolution: unresolved` is an unknown actor, not a person.

## Reviewing a drafted story

`lum-query draft-review <project> draft.json` (or `lum_review_story_draft`) checks an LLM-drafted story against its source fragments and the project, and returns a change proposal for the supported claims. See [STORY-DRAFTS.md](STORY-DRAFTS.md).

## Resolve ranked results against an authorized local snapshot

Use Node 24 and the original portable envelope, before converting to the browser model.
Pass the unmodified ranked responses from the same authorized read scope to
`rankedContext(document, batches, limit)` in `scripts/lib/ranked-context.mjs`.
The function checks the project key, canonical digest and common outer revision.
The caller must verify the live head and grant through the service. An offline
match alone says nothing about current authorization or freshness.

The result lists direct occurrence IDs per run and a deduplicated event list.
Each `via` entry contains a zero-based batch index, one-based hit rank and hit
collection. Use those indices to look up the original hit. Only explicit event,
relationship and source links expand. Broad entity matches do not pull in every
neighbor. Direct matches come first in input order. Check `truncated` and narrow
the batch if needed (default 20 events, maximum 100). Follow selected IDs with
`lum_get` or `lum_subgraph` on the same snapshot. Treat related records as leads,
and check the original document before using them as evidence. Never compare raw
scores across modes or count repeated rankings as corroboration.
