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
