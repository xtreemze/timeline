# Changelog

## 0.6.7 (unreleased)

- Add an optional network-free geographic projection embed with host-owned observation replay and linked timeline selection. Retain the existing embed and project-site dependency boundaries.
- Reuse canonical Lūm chip geometry for standalone host-owned selection and status chips, independent of maps.

## 0.6.6 (2026-12-24)

- Download: the place map library (Leaflet, about 43 KB compressed) loads only when a place map or the location picker first opens, instead of at every start (#1514).
- Foundations, not yet in the interface: hosted attachment grants are now scoped to their purpose (#1515).

## 0.6.5 (2026-12-24)

- Download: the WebGPU renderer option and its adapter are gone, since the map uses deck.gl on WebGL only (#1511). The chart layout solvers (about 35 KB compressed) now load only when someone picks an expert layout option (#1512).
- Charts: the default layout now comes from Lūm's own layered layout. Layers match the previous layout and crossings are within about 2% across generated tests; node order within a layer can differ slightly. Zherebko, grid and the simplex and quadratic coordinate options are unchanged and load on demand.

## 0.6.4 (2026-12-24)

- Journeys: playback moves along recorded waypoint times when a route has them, and still crosses untracked gaps by the estimated connector (#1408 reworked as #1500).
- Reader: imported tags beyond six stay and scroll in one strip; the search-like precision banner is gone; each source is one line, and a linked PDF opens at its page (#1400 reworked as #1503).
- Guide: dismissing the Guide no longer resizes the map (#1482). Selecting a marker no longer moves it or its neighbours (#1490). Small globe rotations keep the node arrangement (#1502).
- Map: cluster markers show only the centred count, without the repeated outside label (#1479). Timeline artwork uses small Commons thumbnails, so a slow phone connection starts faster (#1472). Map scrubbing reuses lookup tables (#1407).
- Display views: the scrollbar shows the section colours (#1495). The reading footer uses the full width and shows the real project account status (#1498).
- Composer: a panned lane survives a late dock resize (#1478). Hosted: the resume preference stays on this device (#1406).
- Foundations, not yet in the interface: manual presentation steps (#1481), mixed node and edge selection (#1484), radial exploration ranking (#1487), private attachment contract (#1464), native macOS trackpad haptics pilot (#1461).
- Diagnostics and reliability: synthetic startup and GL diagnostics (#1471); Playwright traces kept when browser checks fail (#1429).
- Known: long relationship labels can be clipped at the phone screen edge (#1477); two browser gesture tests can miss on a first attempt under load (#1499).

## 0.6.3 (2026-12-24)

- Map: markers hold their spacing while the map is dragged or coasting, even when the timeline refreshes at the same time, so they no longer jump (#1409, #1486).
- Map: an event's relationship line shows its authored label instead of the predicate when the node is selected (#1359); new train and ship glyphs for rail and water travel (#1396); journey playback follows estimated connectors across tracking gaps (#1402).
- Evidence: a PDF cut off at the page limit is no longer reported as fully extracted (#1366). Hosted retrieval contracts and the ranked-hit certificate are documented (#1364, #1365, #1367).
- Reliability: the 1k map-speed check compares against the same run's 10k result, so a slow test server no longer blocks a release, with a loose absolute limit kept as a safety net (#1456).
- A fictional valley journey fixture for phone checks of labels, glyphs and playback gaps (#1491).
- Code quality: the main app file split into focused modules (#1465, #1467, #1473, #1488).
- Known: long relationship labels can be clipped at the phone screen edge or overlap a place label (#1477).

## 0.6.2 (2026-12-23)

- Composer: a date typed after a place is no longer lost; dates in words such as "4 March 2012" or "March 2012" are read with the precision typed, a date it cannot read is reported, and the draft says plainly when no date was given and where the event will be saved (#1451, #1452).
- Map: place pins keep clear of entity nodes and of group counts; markers show place-type icons, centred on the pin head; a node and pin spacing that holds when places are close together (#1442, #1457, #1459).
- Reader: an event's date note appears as its own labelled section (#1453).
- Design system: shared tokens, bundled fonts, chip and gutter sizes on tokens, UI SDK tabs, menus, calendar, dialogs and the suggestion list, and phone dock fixes from the design audit (#1433 to #1448, #1454).
- Code quality: interchange, case reasoning and the timeline view split into focused modules (#1440, #1441, #1443, #1445).

## 0.6.1 (2026-12-22)

- Map: crowded places cluster into sub-groups; tapping a cluster opens one group and the back control steps out; dense clusters get more room to settle and zoom toward the densest place (#1413, #1420).
- Suggest change works from a long-press multi-selection, with a stable project identity (#1414).
- Composer: async suggestion contract and shared listbox accessibility wiring (#1416, #1419).
- Timeline controls stay reachable; story, focus and touch navigation fixes (#1422).
- Reliability: the offline service worker registers even when the app loads late (#1411); dragging no longer reads animations on every frame (#1424); input latency and benchmark certification measured over more samples (#1425, #1426, #1427).

## 0.5.1 (2026-12-14)

- Faster map: production D3 force setup certified and accelerated, passive force suspended while the camera moves, dense DAG layouts bounded (#1186, #1191, #1189).
- Reader keeps recorded hours and minutes (#1245); landscape keyboard navigation follows timeline zoom (#1244); composer chips sit on the input line (#1229).
- Investigation assurance, evidence review gates and the legal case evaluation profile (#1233, #1235, #1227).

## 0.5.0 (2026-12-14)

Reading and navigating
- Open projects for reading first: details panel, story strip, editing on request (#1239).
- Touch-first, legible timeline on phones; back gesture closes surfaces; event taps inspect (#1237, #1241).
- Map frames every place in the visible time range and opens at country scale (#1238, #1247).
- Fixes: popover blinking, zoom focus, deep-zoom tick labels, missing cards and bare stems (#1251, #1252, #1255).
- Moment ticks and thinning of rated events when zoomed out (#1254, #1258).
- Facts shown first; hypotheses, investigations, findings and outcomes beside the event (#1257).

Stories and charts
- Story charts: family trees and ownership charts in generation rows, drawn top down (#1249, #1250).
- Icon rules and duplicate-node flags (#1247).

Files and agents
- Open canonical .lum.json projects without wiping the workspace (#1236).
- Open Lūm files from downloads; per-frame reflow removed (#1246).
- Read-only agent query layer, then tiered overview, event subgraph, batched calls and compact output (#1248, #1259).
- "Suggest change" turns viewer and editor edits into agent prompts (#1262).
- Case-file standards, ISO map and nine audit rules (#1260).

Engineering
- Design system: tokens, Tailwind v4, Storybook, Vite+ and Vitest (#1253).
- Main repaired: type errors and lint (#1263); showcase encoding fix (#1242).
