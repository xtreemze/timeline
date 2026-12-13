---
name: lum-case-querying
description: Answer factual questions from a Lūm project file (a case file or chronology) with source-cited, opinion-free results. Use when a task needs to read, retell, check or audit a .lum.json project; not for editing or layout work.
---

# Querying a Lūm case file

Read `docs/AGENT-QUERY.md` once, then work through `lum-query` (CLI) or the `lum_*` MCP tools. Everything is read-only.

## Workflow

1. `lum_describe` first: counts, span, stories, graph vocabulary, conventions, example queries.
2. Locate with `lum_search`, then read with `lum_get` (an entity returns all its facts; an occurrence returns its facts and sources).
3. Retell in order with `lum_timeline` (ISO 8601 / EDTF span, entity, story, basis filters). For anything structural use `lum_cypher` with `$parameters`.
4. Before relying on a date or claim, run `lum_audit` or check `weakPrecision`, `dateNote`, `basis` and `classification` on the records you cite.
5. Trace support with `lum_facts_for_source`.

## Answering rules

- Cite occurrence or relationship ids and source ids next to every statement.
- Give dates at their recorded precision (`2010-05`, not "1 May 2010"). Quote `dateNote` when dates conflict.
- Separate documented fact from account: `basis` of `official` or `correspondence` is a record; `family`, `owner`, `press`, `state-position` are accounts. Never upgrade an account to a finding.
- Say what the record does not state. A missing record is not evidence that nothing happened.
- No opinions, legal conclusions, motives or guilt. Unresolved actors stay unresolved.
- Keep medical detail and protected locations out of summaries unless the user asks and the file itself holds it.

## If the data looks wrong

Do not repair it in the query. Report the finding (ids, what conflicts) and, if asked to edit, follow `docs/GRAPH-MODELING-RULES.md` and the `timeline-graph-authoring` skill.
