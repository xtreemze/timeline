# Resource links

Version 1. Executable contract: `src/application/resource-link.ts`, tested in `tests/resource-link.test.mjs`. Closes the contract part of #796.

A resource link names a project, a kind of record and the record's canonical id. Nothing else goes in it: no file path, DOM id, deck or physics id, camera, route or layout state. A link therefore survives UI refactors, and the same id works in the CLI and MCP tools (`lum_get`, `lum_subgraph`) and in the PROV-O export (`lum:<kind>/<id>`).

| Form | Example | Use |
| --- | --- | --- |
| Logical | `lum://project/<project>/occurrence/<id>` | Markdown, notes, tool output |
| Protocol | `web+lum://project/<project>/occurrence/<id>` | The form a browser can register a handler for |
| HTTPS | `https://<app-url>#/r/<project>/occurrence/<id>` | Works with no protocol registration and no server routing: the hash never leaves the browser |

`<project>` is the project key persisted on the project (`extensions.lumProject.projectKey` or `projectKey`). Segments are percent-encoded. Kinds: `project` (no id), `entity`, `occurrence`, `relationship`, `place`, `source`, `story`. Saved lenses are not yet addressable.

## Behaviour in the app

- Reading an event offers **Copy link**, which copies the HTTPS form.
- Opening an address with `#/r/...`, on load or when the hash changes, opens the event (or selects the entity, place or relationship).
- A link for another project, or for a record that no longer exists, says so in the status line and changes nothing. It never opens something else.

## Resolver contract for plugins

`parseResourceLink(text)` accepts any form and returns `{project, kind, id}` or null. `resolveResourceLink(ref, openProjectKey, project)` returns `found`, `project-mismatch` (with the open project's key) or `missing-resource`. A plugin should open the named project first, then the link.

## Not done yet
Registering the `web+lum` protocol handler and a saved-lens kind; switching projects automatically on a project mismatch; browser tests for project switching.

## Project identity (review fix)

A link names the project by its **persisted** key (`extensions.lumProject.projectKey` or `projectKey`), never by a slug of its title: same-title projects cannot resolve each other's links and renaming keeps links valid. A project with no persisted key resolves to `no-project-identity`, and the app says so. The first time such a project makes a link, the app mints and saves a key (explicit migration, `project-<uuid>`); links minted before that point do not exist.

Occurrence, entity, place, relationship and story links open. A story reference can still open a curated comparison omitted from the chip strip. Source links resolve and report stale IDs, but have no navigation target. Occurrence ids are workspace item ids for legacy items and canonical ids for imported canonical projects; a shared navigation or embed host contract is not built yet.

## Returning to a view

Choose a story, step through the Guide or select several individual structure chips. Set the time window and map position, then use **Project actions → Copy view link**. On a secure origin, the address also updates after navigation settles. Refresh reopens the view with the locally saved project. A recipient who opens the address with a different project should open the matching file in that tab. The reader retains the pending link and checks it again after import.

The fragment `#/view/1/…` contains a bounded bookmark. It records the story or structure IDs, story cursor, Guide edition and waypoint, focused event and moment, periods toggle, visible time window and geographic center and zoom. It excludes free-text searches, unsaved edits, evidence, credentials, playback and manual graph layout. Copying omits the query string. A record link stays stable while navigating until a reader explicitly copies a view.

The local reader uses Web Crypto with a key derived from project identity and the inventory of events and stories. This keeps raw names, coordinates and dates out of the address and rejects mismatched inventories. Anyone who can reproduce that inventory can decode or create a bookmark. This mechanism provides no access control or proof of authorship. Treat links and browser history as sensitive. The local reader never retrieves the private file from a bookmark. The [authenticated hosted reader](../site/hosted/README.md) also supports section and page links. Interactive hosted links use `#/interactive/1/<digest>/<view>` on the private shell. Login, the default project grant, a verified matching snapshot and canonical validation precede restoration. Local file bookmarks do not trigger hosted project retrieval.

A project may set `attributes.comparisonPreset` to true on a combined structure story. The strip omits that shortcut while preserving its underlying story. Individual charts remain selectable in any combination. A comparison assembled from chips takes the union of the selected charts and can differ from a curated subset.
