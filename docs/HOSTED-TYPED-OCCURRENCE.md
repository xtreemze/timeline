# Additive typed occurrence and place read model

This candidate derives a bounded SurrealDB 4.x projection from the existing accepted portable Lūm document. It does not replace the canonical JSON, upload a project, modify the default hosted schema, start a service, or grant access. No default endpoint, runtime, initialization step or operator CLI invokes it.

## Integration seam

`hosted/server/typed-occurrence.mjs` exports `TYPED_OCCURRENCE_SCHEMA` and `createTypedOccurrenceReadModel({ rpc, repository })`. In an explicitly approved isolated environment an operator can apply the candidate schema and call `stage({ projectKey, revision, digest })` with that exact current snapshot. It validates the portable document and digest, rebuilds only this scope, and publishes typed places, typed occurrences and a manifest in one transaction. Rebuilding the same tuple replaces its generation. A head advance makes previous generations inaccessible through this read model; old-row retention is outside the candidate. A lookup of a current but unstaged snapshot fails without falling back to JSON or asking the database operator to expose it.

`query({ projectKey, revision, digest, range?, radius?, limit })` requires at least one filter. Both filters together require both matches. The projected rows are scoped by project, revision and canonical digest; the head and manifest are verified in the same statement as reading. Only stable occurrence/place/source IDs and precision/state indicators come back. No coordinates, arbitrary SQL, source contents or raw document access. Maximums are 2,000 staged occurrence/place rows in total, 64 source IDs per row, 50 hits per call, a 3,660-day search window and a 1,000 km radius. A capped page reports truncation; no cursor is installed yet. Application/resource authorization is a separate prerequisite before exposing this seam to any user or agent. In particular a fixed task grant must never inherit project-wide discovery automatically.

## Portable semantics and limitations

- The projection covers explicitly authored standalone occurrences and explicit place references. It does not turn relationship-only events into standalone occurrences, inherit child time/place, copy evidence or trajectory timestamps, or make up coordinates. It does not claim parity with renderer chronology or the existing JSON API, which lacks this lookup.
- Native datetime intervals are half-open. Coarse year/month/day values are calendar buckets in UTC date coordinates, not assertions about time of day or local event offset. Offset-bearing clocks use their recorded numerical offset and precision. Floating clocks, unsupported coarse precisions, uncertain/approximate/inferred endpoints and mixed date/clock intervals are unresolved rather than coerced. Open extents and null times have separate states. Stated precision and recognized certainty remain available independently of whether bounds can be queried.
- Native WGS84 point radii use Haversine distance. Place rows preserve the canonical place ID, original geometry type and own source IDs; occurrence hits retain their separate occurrence source IDs. Only explicit Point longitude/latitude pairs are radiused, with any elevation ignored for this horizontal-distance operation. Non-point geometry stays non-point; absent location stays unknown. No centroid substitutions or coordinates are returned.
- Time and SPATIAL indexes are prefixed with the exact scope. The native fixture checks results, not index performance or planner stability; benchmark before integration. Read/write policy, manifest lifecycle, restore verification and production resource limits still need an operator review.

Run against an approved native binary. The test starts its own disposable loopback memory database, with a random local credential:

```sh
LUM_TEST_SURREAL_BINARY=/path/to/surreal node --test hosted/server/typed-occurrence.test.mjs
```
