# Reader and contributor architecture review

20 December 2026 · baseline 69197d77 · review recommendations, not deployment approval

## Entry and trust

The public site reads portable projects. Keep private project keys, identity configuration and evidence out of Pages, public test fixtures and telemetry. The separate hosted client can now read the verified document in memory after sign-in and explicit project selection. Show the ordered walkthrough before structure stories and preserve the original order within each story. Clock strings retain their offsets. A basis describes the record's attribution. A count of references cannot establish independent corroboration.

The hosted preview still receives an entire export. Treat it as confidential even if only five rows are rendered. A new audience needs a separately reviewed release or a server-enforced, scoped projection. Never implement redaction by hiding a field on the client. Before making a private project open automatically, resolve the default project on the server for the signed-in identity, handle zero and multiple grants, and test account switching, revoked sessions and browser back/forward restoration. Keep full interactive editing separate from read-only entry.

## Front end

Lit renders the current components. Vite+ still transforms TypeScript and builds assets. Retain the renderer until the same synthetic large document demonstrates a regression attributable to it. Measure import to first readable stop, next-step latency, long tasks and retained memory on a low-end phone and desktop. Separate validation, layout, WebGL drawing and template work in traces. A text reader should be usable without constructing a globe.

Reuse the pinned UI SDK for announcements in composer and Guide. Keep the current record and chapter in the host. A moment may only display a time from that moment. Preserve touch, keyboard, dictation and focus restoration tests before moving additional primitives to SDK adapters. No fork or framework upgrade is justified by the current functional tests.

## Concurrent changes

Use one accepted revision. While Git is authoritative, start from a pinned commit, search open changes by affected paths and record IDs, and stack dependent proposals. Require a human review for evidence, disclosure and conflict resolution. Preserve original records. Compare audit deltas and changed IDs, run focused checks per proposal and run whole-project validation on the combined candidate.

The hosted proposal service checks revision and digest. The accepting actor alone cannot identify the original proposer and reviewer. Before enabling shared writing, bind authenticated proposer, agent instance, human sponsor where applicable, reviewer and accepting actor separately to a proposal ID. Persist the base and candidate digest, changed IDs, source locators, decision, reason and timestamp atomically with acceptance. Keep rejected proposals separately, with the same access restrictions. Do not infer identity from model-generated labels or backfill unknown actors. Restrict direct snapshot writes independently.

Test two agents against one base. Accept one change, reject the stale second change, replay disjoint changes against the new base and require review for overlaps. Verify a failed transaction leaves no accepted audit entry. Exercise restore and compare the exported digest. No operator credentials in agents or browser clients.

## Storage decision

Keep portable interchange and local recovery. Benchmark hosted conditional writes and bounded graph reads against local queries on identical synthetic fixtures. Compare concurrent conflict detection, bytes per task, p95 latency, recovery time and projection rebuild cost. Retain cloud hosting only if it improves collaboration or access enough to justify the extra identity, outage and disclosure risks. Rehearse on synthetic data before private acceptance. See [hosted proposals](HOSTED-PROPOSALS.md) and [cloud operations](HOSTED-CLOUD.md).
