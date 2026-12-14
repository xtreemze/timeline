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

Tools (all `readOnlyHint`): `lum_describe`, `lum_cypher`, `lum_get`, `lum_search`, `lum_timeline`, `lum_facts_for_source`, `lum_audit`, `lum_export_provenance`.

The in-browser WebMCP surface (`timeline.*`) remains the editing and validation interface. The same eight read-only tools are also registered there as `timeline.query_describe`, `timeline.query_cypher`, `timeline.query_get`, `timeline.query_search`, `timeline.query_timeline`, `timeline.query_facts_for_source`, `timeline.query_audit` and `timeline.query_export_provenance`; they read the project open in the page (workspace `items` and `evidence` are mapped onto occurrences and sources without adding anything). Both surfaces share `src/application/project-query-tools.ts`.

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
