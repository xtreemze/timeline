# Lūm Project Interchange

Tracking: #925, #931  
Related: #720, #518, #7, #522, #927

Lūm Project Interchange is the strict portable serialization boundary for canonical projects. It is distinct from browser persistence implementation details, renderer state, external import adapters, and AI proposal/review envelopes.

## Identity

- Human name: **Lūm Project Interchange**
- Format token: `lum-project`
- Interchange version: `1`
- Canonical project schema version: currently `3`
- File suffix: `.lum.json`
- Media type: `application/vnd.lum.project+json`
- JSON Schema: `schemas/lum-project-v1.schema.json`

Interchange and canonical schema versions are independent. A future canonical model revision does not automatically require a new wire-format version, and a wire-format revision does not silently redefine canonical domain meaning.

## Self-description

New files include `$schema`:

```json
{
  "$schema": "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
  "format": "lum-project",
  "interchangeVersion": 1,
  "schemaVersion": 3,
  "projectKey": "example",
  "revision": 1,
  "savedAt": "2026-09-28T08:00:00.000Z",
  "project": {
    "schemaVersion": 3,
    "entities": [],
    "relationships": []
  }
}
```

The schema gives editors and agents structural validation. The executable validator remains authoritative for reference resolution and semantic invariants that JSON Schema cannot express reliably.

## Authority boundary

```
external adapter / AI proposal / example fixture
                    ↓
         Lūm Project Interchange
                    ↓
       strict structural validation
                    ↓
        canonical semantic validation
                    ↓
             CanonicalProject
                    ↓
       projections / runtime / layout
```

Renderer and interaction state is never canonical interchange data. This includes camera position, GPU objects, force coordinates, temporary altitude, clustering state, pointer/gesture state, hover, and selection.

## Strict records

Closed records reject unknown properties. This includes the envelope, canonical project root, entities, relationships, occurrences, trajectories, actor participation context, semantic mappings, trajectory manifests, and temporal-extent envelopes.

`attributes` is intentionally extensible. Extensibility must be explicit; an agent cannot invent a plausible top-level field and have it silently preserved.

Validation returns stable diagnostics with JSON Pointer paths. Validation never repairs input.

## Formatting

`lum fmt` is the canonical formatter.

Rules:
- JSON encoding;
- two-space indentation;
- LF final newline;
- deterministic object-key ordering;
- array order preserved;
- no semantic repair.

`lum fmt --check` is appropriate for CI.

## Linting

`lum check` validates syntax, format/version identity, strict shape, canonical references, and domain invariants.

`lum lint` additionally enforces developer hygiene such as canonical `.lum.json` naming and canonical formatting.

Machine-readable diagnostics are available with `--json`.

## Compatibility

Historical persistence snapshots remain supported by the persistence migration path. Portable interchange is deliberately stricter.

Legacy `.luum` handling is tracked by #930. New format work must use `lum`, never introduce additional `luum` identifiers.

`timeline.interchange` is an external/legacy adapter format. It can emit canonical Lūm through the fail-closed `TimelineInterchangeAdapter.toLumInterchange(...)` bridge; generic chronology that lacks canonical participant/relationship/story semantics remains legacy rather than being silently promoted. `lum-story-proposal-v1` remains a proposal/review envelope whose embedded project targets this same canonical Lūm representation.

### Opening canonical envelopes in the workspace

**Open project** accepts a `lum-project` envelope directly. `TimelineInterchangeAdapter.lumInterchangeToTimeline(...)` validates the envelope first and refuses an invalid file without touching the current project. Each canonical occurrence becomes a workspace item. A timed relationship that a story lists as a member becomes a derived item `<relationshipId>-occurrence`, because workspace IDs must be unique across items and relationships. Entities that only appear as occurrence participants are listed in `extensions.lumProject.participantOnlyEntities` and reported as conversion warnings, since the workspace graph only draws entities that take part in a relationship. A file with no occurrences or stories is refused instead of replacing the project with an empty one.

## Current model scope

The current canonical project owns entities, relationships, occurrences, and trajectory manifests. #720 expands canonical ownership for stories, reusable places, evidence/provenance, custody, analysis, and other authoritative records.

The interchange schema must evolve with that canonical ownership. It must not independently invent those records first.


## Modular story sources

Large example and agent-maintained projects may be split into bounded collection modules using `lum-project-module` v1. A module owns exactly one canonical collection and declares the parent `projectKey`, `storyId`, canonical schema version, and collection name.

The module schema is `schemas/lum-project-module-v1.schema.json`. Its record definitions reference the canonical `lum-project-v1.schema.json` definitions; modules do not define parallel entity/relationship/occurrence/place/source/story semantics.

Module validation checks packaging only. Semantic and cross-reference validity is authoritative only after modules are assembled and passed through the full Lūm Project Interchange validator. Duplicate collection modules or mixed project/story ownership fail closed.

## Bundles: manifest, parts, and media

Large projects can be stored as a **bundle** so reviewers see small diffs instead of one huge file:

```text
family.lum-manifest.json      manifest: format "lum-project-manifest", one entry per part
project.lum.json              single-document projects, or ...
entities.module.lum.json      ... one module per canonical collection (see above)
media/<sha256>.png            each embedded image stored once, named by its content hash
```

- Each manifest part has a `role` (`project`, `module`, `media`), a relative `path`, `bytes`, and a `sha256`. Paths must stay inside the bundle; a changed or missing part makes unbundling fail and names the part.
- In the parts, an embedded `data:image/...;base64,...` string is replaced by `lum-media:media/<sha256>.<ext>`. Identical images share one file. Unbundling restores the original document exactly.
- `lum bundle <project> --out <dir>` and `lum unbundle <dir|manifest> --output <project>` do the conversion. `lum split` / `lum join` do only the module step.
- The app opens a bundle when the manifest and its parts are selected together, and also opens a selection of module files.
- Splitting a large collection into several files (for example events by year) is intentionally not defined yet.

## Single-file portable projects

A `.lum` portable project carries the project and its local evidence bytes in one file. Use **Open project** to import it. **Save project** asks for explicit confirmation before downloading a portable `.lum` file containing local original evidence files. Declining saves nothing. Projects containing metadata and external links use the ordinary `.lum.json` export. **Share project JSON** retains the native sharing action and excludes the browser-local evidence-file payloads; the JSON itself may contain sensitive project metadata or inline media, so review it before sharing.

The portable container starts with `LUMPACK1`, a four-byte unsigned big-endian header length, and a UTF-8 JSON header. The header contains the project and an `assets` array with each payload’s MIME type, filename, length, SHA-256, and source IDs. Uncompressed payloads follow in header order. Files without a source ID remain accessible as unlinked evidence in the workspace. The reader verifies each payload and its binding to any previously recorded file SHA-256 or content-addressed evidence key before storing it in browser-local evidence storage and opening the project. Packaging or opening a conflicting source checksum fails rather than silently replacing recorded provenance; distinct payloads cannot claim the same source ID. Original PDFs and images can be opened from their event citations after importing the file.

## Linked project sources

Use **Project actions → Project source** to link a repository build or an online file. For a repository, enter the path to its `.lum.json` or `.lum` output relative to the repository root, then choose that folder. Lūm reads the current file at that path each time it checks, including when a build atomically replaces the previous output. Folder access uses the browser’s File System Access API. If the browser needs permission again, use **Check now**.

The linked source is saved in this browser. On launch, Lūm checks the source and opens a new version automatically if the workspace is still the last imported snapshot. During a session, Lūm checks the source once a minute while the app is visible and offers **Open update** when a new version is available. If the workspace contains edits, startup also offers the update for review. **Disconnect** removes the startup source. **Open project** remains available for a one-time import.

A local Lūm installation can set `VITE_LUM_STARTUP_PROJECT=/generated/master.lum.json` when building the client and serve that project file from the same origin. On a fresh installation this opens the repository output in place of the sample. Serve the live output path so subsequent repository builds appear at the same URL. Keep a private project’s hosting restricted to its intended readers.

Online links must point directly to the project file. The remote host must allow browser reads from the Lūm origin through CORS. Lūm uses HTTP validators when available and checks the contents otherwise. For large portable files without validators, checking all bytes happens on launch and on request.
