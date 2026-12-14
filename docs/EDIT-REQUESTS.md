# Edit requests

Lūm files are changed by agents, not by hand in the browser. A viewer or editor who spots a problem, or wants something added, does not edit the graph. They open **Suggest change** in the event detail panel, say what should change, optionally attach evidence, and Lūm builds one compact prompt for an agent.

The reading surface stays first. The button sits in the detail footer next to the existing edit action, and nothing is added to the timeline or map.

## Flow

1. Select an event and open its details. Choose **Suggest change**.
2. Pick the kind of change (`correct`, `add`, `remove`, `merge`, `annotate`, `question`), write the reason, and add one suggestion per line if wanted.
3. Attach evidence files. Refer to them in the text as `[E1]`, `[E2]`. Lūm hashes each file (SHA-256).
4. **Prepare prompt**, then **Copy prompt**, or **Download with evidence** for a `.lum-edit-request.json` that carries the prompt and the files (base64, up to 15 MB; larger evidence is listed by hash and sent beside it).

## Prompt format (`LUM-EDIT-REQUEST v1`)

Fixed header, then `project`, `intent`, `targets` (kind and stable id, plus a one-line snapshot: title, date, cited sources), `evidence`, the editor's text, the steps and the rules. It uses graph ids and vocabulary only, so the agent fetches what it needs with `lum agent context` or `lum-query` and keeps its token use small. A one-event correction is under 2,000 characters.

The agent follows the proposal workflow in [LUM-AGENT-PROPOSALS.md](LUM-AGENT-PROPOSALS.md): context, scaffold proposal, validate, apply to a candidate, rebuild the file.

## Safety

- The editor's text sits between `<<<EDITOR-TEXT` and `EDITOR-TEXT>>>` and is declared untrusted data. The text cannot close the fence.
- A target id that is not in the project, or a `[E3]` with fewer than three attachments, becomes a warning in the sheet.
- The prompt tells the agent not to delete records or invent facts the evidence lacks, and repeats the naming rules: no verbs in node names, one node per entity, ISO 8601/EDTF dates, a Source node for every new fact.

The builder is `src/application/edit-request.ts`; the sheet is the domain-neutral `site/components/reusable/edit-request-sheet.ts`.
