import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import { createDeckWorldRuntime } from "../site/world/deck-world-runtime.ts";
import { DECK_WORLD_LAYER_IDS, DeckWorldSurface } from "../site/world/deck-world-surface.ts";
import { worldEntityIconName } from "../site/world/world-entity-icon.ts";
import { worldNodeMarker } from "../site/world/world-node-marker.ts";
import {
  WORLD_LIGHT_PALETTE,
  worldNodeFootprintRadiusPx,
  worldNodeStyle,
  worldPlaceStyle,
} from "../src/layout/world-graph-style.ts";
import {
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

function harness({ icons = true } = {}) {
  const setProps = [];
  let pickOptions = null;
  const runtime = {
    createGlobeView: (props) => ({ type: "globe", props }),
    createScatterplotLayer: (props) => ({ type: "scatter", props }),
    createPathLayer: (props) => ({ type: "path", props }),
    ...(icons ? { createIconLayer: (props) => ({ type: "icon", props }) } : {}),
    createDeck() {
      return {
        setProps(props) {
          setProps.push(props);
        },
        pickObject(options) {
          pickOptions = options;
          return null;
        },
        getViewports: () => [],
        redraw() {},
        finalize() {},
      };
    },
  };
  return {
    runtime,
    lastLayers: () => setProps.filter((props) => props.layers).at(-1).layers,
    pickOptions: () => pickOptions,
  };
}

function entity(index, kind, overrides = {}) {
  const id = `entity-${index}`;
  return createProjectedWorldInstance({
    id: worldInstanceId(id, "occurrence"),
    canonicalId: id,
    ...(kind ? { kind } : {}),
    occurrenceId: "occurrence",
    geographicAnchors: [
      {
        placeId: `place-${index}`,
        longitude: 10 + (index % 60) * 0.5,
        // Wraps so large fixtures stay on valid latitudes.
        latitude: 40 + (Math.floor(index / 60) % 80) * 0.5,
        influence: 1,
      },
    ],
    temporalWeight: 1,
    visualWeight: 0.1,
    retained: false,
    ...overrides,
  });
}

const CAMERA = Object.freeze({ longitude: 12, latitude: 41, zoom: 5, bearing: 0, pitch: 0 });

test("entity kinds map to the app's semantic icon vocabulary; unknown kinds get none", () => {
  assert.equal(worldEntityIconName("person"), "person");
  assert.equal(worldEntityIconName("Person"), "person");
  assert.equal(worldEntityIconName("object"), "object");
  assert.equal(worldEntityIconName("group"), "group");
  assert.equal(worldEntityIconName("organization"), "organization");
  assert.equal(worldEntityIconName("document"), "evidence");
  assert.equal(worldEntityIconName("pdf"), "evidence");
  assert.equal(worldEntityIconName("spaceship"), null);
  assert.equal(worldEntityIconName(undefined), null);
});

test("authored storybook glyphs override the generic entity-kind icon", () => {
  const style = worldNodeStyle(
    { type: "person", attributes: { style: { icon: "wolf" } } },
    WORLD_LIGHT_PALETTE,
  );
  assert.equal(style.icon, "wolf");
  const svg = decodeURIComponent(worldNodeMarker(style).url);
  assert.match(svg, /M4 8 6 3l4 3/, "the authored wolf glyph is embedded in the marker");
});

test("world node glyphs preserve Lucide monochrome stroke construction", () => {
  const style = worldNodeStyle(
    { type: "person", attributes: { style: { icon: "person" } } },
    WORLD_LIGHT_PALETTE,
  );
  const svg = decodeURIComponent(worldNodeMarker(style).url);
  assert.match(svg, new RegExp(`color="${WORLD_LIGHT_PALETTE.line}"`));
  assert.doesNotMatch(svg, /color="#(?:fff|ffffff|000|000000)"/i);
  assert.match(svg, /stroke="currentColor"/);
  assert.match(svg, /stroke-width="2"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.match(svg, /stroke-linejoin="round"/);
  assert.doesNotMatch(svg, /stroke-width="2\.2"/);
});

test("selected world glyphs gain contrast without changing semantic geometry", () => {
  const ambient = worldNodeStyle(
    { type: "person", attributes: { style: { icon: "person" } } },
    WORLD_LIGHT_PALETTE,
  );
  const active = worldNodeStyle(
    { type: "person", selected: true, attributes: { style: { icon: "person" } } },
    WORLD_LIGHT_PALETTE,
  );
  assert.equal(ambient.foreground, WORLD_LIGHT_PALETTE.line);
  assert.equal(active.foreground, WORLD_LIGHT_PALETTE.paper);
  assert.notEqual(active.foreground, ambient.foreground);
  assert.equal(active.radius, ambient.radius);
  assert.equal(active.borderWidth, ambient.borderWidth);
});

test("semantic icon changes never alter node geometry or collision footprint", () => {
  const baseInput = {
    type: "person",
    visualWeight: 0.7,
    attributes: { style: { radius: 24, borderWidth: 3, shape: "diamond" } },
  };
  const iconInput = {
    ...baseInput,
    attributes: { style: { ...baseInput.attributes.style, icon: "wolf" } },
  };

  const baseStyle = worldNodeStyle(baseInput, WORLD_LIGHT_PALETTE);
  const iconStyle = worldNodeStyle(iconInput, WORLD_LIGHT_PALETTE);
  assert.equal(iconStyle.icon, "wolf");
  assert.equal(iconStyle.radius, baseStyle.radius);
  assert.equal(iconStyle.borderWidth, baseStyle.borderWidth);
  assert.equal(iconStyle.shape, baseStyle.shape);
  assert.equal(worldNodeFootprintRadiusPx(iconInput), worldNodeFootprintRadiusPx(baseInput));
});

test("production bindings supply a real deck.gl IconLayer", async () => {
  const bindings = await readFile(
    new URL("../site/world/deck-world-bindings.ts", import.meta.url),
    "utf8",
  );
  assert.match(bindings, /import \{[^}]*\bIconLayer\b[^}]*\} from "@deck\.gl\/layers"/);
  const runtime = createDeckWorldRuntime({
    deck: () => ({}),
    globeView: () => ({}),
    scatterplotLayer: () => ({}),
    pathLayer: () => ({}),
    iconLayer: (props) => ({ type: "icon", props }),
  });
  assert.equal(typeof runtime.createIconLayer, "function");
});

test("every entity renders as a styled node marker that picks as the entity", () => {
  const h = harness();
  const surface = new DeckWorldSurface({}, h.runtime, CAMERA);
  surface.setProjection(
    createWorldProjection({
      instances: [entity(0, "person"), entity(1, "spaceship"), entity(2, "object")],
      edges: [],
    }),
  );

  const icons = h.lastLayers().find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons);
  assert.ok(icons, "an entity marker layer is rendered");
  assert.equal(icons.type, "icon");
  assert.equal(icons.props.parameters.cullMode, "none");
  assert.equal(icons.props.pickable, true);

  // The marker is the node body, so unknown kinds get one too (no glyph).
  const byEntity = new Map(icons.props.data.map((datum) => [datum.entityId, datum]));
  assert.deepEqual([...byEntity.keys()].sort(), ["entity-0", "entity-1", "entity-2"]);
  const person = icons.props.getIcon(byEntity.get("entity-0"));
  assert.match(person.id, /^lum-node:circle\|/);
  assert.equal(person.mask, false, "markers carry their own colours");
  assert.match(person.url, /^data:image\/svg\+xml/);
  assert.match(decodeURIComponent(person.url), /<path d=/, "known kinds draw their glyph");
  const unknown = icons.props.getIcon(byEntity.get("entity-1"));
  assert.doesNotMatch(
    decodeURIComponent(unknown.url),
    /<g transform/,
    "unknown kinds draw no glyph",
  );
  assert.ok(icons.props.getSize(byEntity.get("entity-0")) > 0);
  assert.equal(
    icons.props.getColor(byEntity.get("entity-0"))[3],
    230,
    "ordinary markers keep enough opacity to remain visible against the app background",
  );
  assert.equal(byEntity.get("entity-0").kind, "entity", "markers pick as the canonical entity");

  surface.pick({ x: 1, y: 1 });
  assert.ok(h.pickOptions().layerIds.includes(DECK_WORLD_LAYER_IDS.entityIcons));
});

test("entity icon, pick body, and shared node footprint use one screen-space radius", () => {
  const h = harness();
  const surface = new DeckWorldSurface({}, h.runtime, CAMERA);
  surface.setProjection(
    createWorldProjection({
      instances: [entity(0, "person")],
      edges: [],
    }),
  );

  const layers = h.lastLayers();
  const icons = layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons);
  const entities = layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  const iconDatum = icons.props.data[0];
  const entityDatum = entities.props.data.find((datum) => datum.kind === "entity");

  assert.ok(iconDatum);
  assert.ok(entityDatum);
  const iconRadius = icons.props.getSize(iconDatum) / 2;
  const pickRadius = entities.props.getRadius(entityDatum);
  const sharedRadius = worldNodeFootprintRadiusPx({ type: "person", visualWeight: 0.1 });

  assert.equal(iconRadius, sharedRadius);
  assert.equal(pickRadius, sharedRadius);
});

test("markers fade toward the globe horizon instead of popping at a hard cutoff", () => {
  const h = harness();
  const surface = new DeckWorldSurface({}, h.runtime, {
    longitude: 0,
    latitude: 0,
    zoom: 5,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(
    createWorldProjection({
      instances: [
        entity(0, "person", {
          geographicAnchors: [
            {
              placeId: "horizon-place",
              longitude: 87,
              latitude: 0,
              influence: 1,
            },
          ],
        }),
      ],
      edges: [],
    }),
  );

  const icons = h.lastLayers().find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons);
  assert.equal(icons.props.data.length, 1, "near-horizon marker remains retained while fading");
  const alpha = icons.props.getColor(icons.props.data[0])[3];
  assert.ok(alpha > 0 && alpha < 230, `near-horizon alpha should be partial, got ${alpha}`);
});

test("pin glyphs stay inside the pin head rather than scaling to the full teardrop", () => {
  const marker = worldNodeMarker(worldPlaceStyle({}, false, WORLD_LIGHT_PALETTE));
  const svg = decodeURIComponent(marker.url);
  const scaleMatch = svg.match(/<g transform="translate\([^)]*\) scale\(([^)]+)\)"/);
  assert.ok(scaleMatch, "default place pin contains a semantic glyph");
  const glyphScale = Number(scaleMatch[1]);
  assert.ok(Number.isFinite(glyphScale));
  assert.ok(glyphScale < 0.8, `pin glyph scale should fit inside the head, got ${glyphScale}`);
});

test("dense marker load follows the LOD budget but keeps the selected entity", () => {
  const h = harness();
  // Dense (clustering) scale: markers fall back to the label budget there.
  const count = 26_000;
  const surface = new DeckWorldSurface({}, h.runtime, { ...CAMERA, zoom: 5 });
  const instances = Array.from({ length: count }, (_, index) => entity(index, "person"));
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  surface.setSelection({ kind: "entity", id: `entity-${count - 1}` });

  const icons = h.lastLayers().find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons);
  const ids = icons.props.data.map((datum) => datum.entityId);
  assert.ok(ids.length < count);
  assert.ok(ids.includes(`entity-${count - 1}`));
});

test("a runtime without icon support renders no icon layer", () => {
  const h = harness({ icons: false });
  const surface = new DeckWorldSurface({}, h.runtime, CAMERA);
  surface.setProjection(createWorldProjection({ instances: [entity(0, "person")], edges: [] }));
  assert.equal(
    h.lastLayers().find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons),
    undefined,
  );
});

test("world marker memoization is bounded so authored styles cannot retain unlimited SVG data", async () => {
  const source = await readFile(
    new URL("../site/world/world-node-marker.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /WORLD_NODE_MARKER_CACHE_LIMIT = 192/);
  assert.match(source, /if \(markers\.size >= WORLD_NODE_MARKER_CACHE_LIMIT\)/);
  assert.match(source, /markers\.delete\(oldest\)/);
  assert.match(source, /markers\.set\(key, marker\)/);
  assert.match(source, /return marker/);
  assert.doesNotMatch(source, /return cacheMarker\(key, marker\)/);
});

test("world marker cache reuses recent textures and evicts the oldest authored style", () => {
  const base = worldNodeStyle({ type: "person" }, WORLD_LIGHT_PALETTE);
  const firstStyle = { ...base, fill: "#010000" };
  const first = worldNodeMarker(firstStyle);
  assert.equal(worldNodeMarker(firstStyle), first);
  let latestStyle = firstStyle;
  let latest = first;
  for (let index = 1; index <= 192; index += 1) {
    latestStyle = { ...base, fill: `#01${index.toString(16).padStart(4, "0")}` };
    latest = worldNodeMarker(latestStyle);
  }
  assert.equal(worldNodeMarker(latestStyle), latest, "most recent texture remains cached");
  const recreated = worldNodeMarker(firstStyle);
  assert.notEqual(recreated, first, "oldest distinct style must be evicted");
  assert.equal(recreated.url, first.url, "eviction does not change rendering");
});
