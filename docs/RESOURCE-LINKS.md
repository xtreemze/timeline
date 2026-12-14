# Resource links

Version 1. Executable contract: `src/application/resource-link.ts`, tested in `tests/resource-link.test.mjs`. Closes the contract part of #796.

A resource link names a project, a kind of record and the record's canonical id. Nothing else goes in it: no file path, DOM id, deck or physics id, camera, route or layout state. A link therefore survives UI refactors, and the same id works in the CLI and MCP tools (`lum_get`, `lum_subgraph`) and in the PROV-O export (`lum:<kind>/<id>`).

| Form | Example | Use |
| --- | --- | --- |
| Logical | `lum://project/<project>/occurrence/<id>` | Markdown, notes, tool output |
| Protocol | `web+lum://project/<project>/occurrence/<id>` | The form a browser can register a handler for |
| HTTPS | `https://<app-url>#/r/<project>/occurrence/<id>` | Works with no protocol registration and no server routing: the hash never leaves the browser |

`<project>` is the project key kept on open (`extensions.lumProject.projectKey`), else a slug of the title. Segments are percent-encoded. Kinds: `project` (no id), `entity`, `occurrence`, `relationship`, `place`, `source`, `story`. Saved lenses are not yet addressable.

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

Opening: occurrence, entity, place and relationship open. Source and story links resolve (so a stale one is reported) but opening them is explicitly refused with a message until a navigation target exists. Occurrence ids are workspace item ids for legacy items and canonical ids for imported canonical projects; a shared navigation or embed host contract is not built yet.
