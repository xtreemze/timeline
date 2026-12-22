# Private evidence byte-range pilot

This is a synthetic, loopback-only experiment for the hosted-archive work in
[#1379](https://github.com/xtreemze/timeline/issues/1379). It does not register
a route in Lūm, change its current attachment limit, or make any archive
available on the LAN or internet. The fixture session is not an identity provider.

```sh
pnpm test:evidence-range-pilot
LUM_RANGE_BROWSER=1 pnpm test:evidence-range-pilot
# On a Mac with Edge installed:
LUM_RANGE_BROWSER=1 LUM_RANGE_BROWSER_CHANNEL=msedge pnpm test:evidence-range-pilot
```

The test creates synthetic WAV and PDF objects larger than 16 MiB. No binary
fixtures, real case records, storage credentials, or public share links are
checked in. The browser check uses a fresh profile and no audio playback.

## What this proves

- The handler requires loopback and an exact host, target and grant tuple
  (project, accepted revision, digest and source). An absent or revoked
  test session cannot read the bytes or their asset metadata. A grant is
  rechecked for each request; revocation does not claw back delivered bytes
  or terminate an already authorized stream.
- On-disk WAV/PDF fixtures are checked for a bounded size, read-only owner
  permissions, an expected file signature and SHA-256 before being served.
  Reads use the verified file identity and fingerprint. The object store
  and all ancestors must remain trusted and protected from writes during
  serving; signatures alone are not file safety or provenance checks.
- HEAD ignores Range; authenticated GET serves a single byte range or starts
  a bounded full stream. Strong If-Range matches may return 206; a stale
  validator uses a full 200; an unsatisfiable range returns 416. Multipart
  byte ranges are rejected. See [HTTP Semantics, §14](https://www.rfc-editor.org/rfc/rfc9110.html#section-14).
- The handler uses 64 KiB source buffers and up to four concurrent streams,
  with backpressure and close cleanup. The tests interrupt a stream and
  seek again, reopen a verified restored copy, and reject tampered bytes
  and linked objects. These are bounded-buffer tests, not a production load
  or backup certification.
- The [PDF.js](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html)
  reader fetches the last page with streaming and auto-fetch disabled and
  checks actual HTTP wire bytes. A separate native Edge/Chromium fixture
  tests a browser-issued range on seek rather than mocking the range request.

## Before live use

Add a same-origin HTTPS playback session with an actual, revocable identity
grant, without credentials or object URLs in links. Recheck accepted project,
revision and source permissions, plus active parent session and expiry, on
every request. Keep the existing iframe boundary and give the browser only
what the selected file requires; do not broaden authentication, iframe
permissions, or CORS to make range playback work. Add timeouts and verify
memory/transfer under concurrent and slow readers, origin/revocation
behavior, audio and PDF viewing in the actual app, and restore from a
second copy. Keep large files, derivatives and optional backups private
unless individually approved for a specific audience.
