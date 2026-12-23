# Release and recovery

Every PR and main push runs Timeline view. The certified job requires every listed dependency to succeed, including media, hosted contracts, SDK packaging and the kernel. Only main pushes may publish. Coverage and Lighthouse remain diagnostic. Pages uses the showcase from that run and exposes revision.txt. Compare the deployed SHA with the current main SHA and check both deployed smoke jobs before accepting a release. Retain the last successful run ID and download its Pages artifact before expiry if needed for investigation.

For rollback, branch from current main, revert the offending application changes and submit a PR through the same checks. Keep the delivery gates. If public declarations change, advance the SDK and kit versions. Never move an existing tag. Verify the replacement revision and both smoke jobs. A failed post-deploy check requires intervention.

## Synthetic database rehearsal

Run `bash infra/local/rehearse-recovery.sh` as a non-root operator with PostgreSQL server tools, Surreal CLI 4, age, OpenSSL, curl, jq, sha256sum and Python 3 on PATH. It creates its own databases, encryption key and socket directory and deletes them at exit. Keep the printed digest and duration with the tool versions. No private source, endpoint or backup input is accepted.

This covers logical graph recovery and a synthetic grants table. For a live deployment follow [cloud acceptance](HOSTED-CLOUD.md) or [local recovery](LOCAL-STACK.md) separately. Record the verified backend, encrypted backup age, isolated destination, revision, full digest, graph counts, identity recovery, revocation test and measured recovery time privately. Never use a local Compose export as an Earth receipt. Do not recover into the authoritative database.
