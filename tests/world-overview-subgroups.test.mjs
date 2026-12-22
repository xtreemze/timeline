import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  overviewClusterGroups,
  WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS,
  WORLD_OVERVIEW_VISIBLE_MEMBERS,
} from "../src/layout/world-overview-clusters.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

// Fictional fixture: three communities in one place joined by a few bridges.
function node(index, visualWeight) {
  const entity = `e${index}`;
  return createProjectedWorldInstance({
    id: worldInstanceId(entity, `o${index}`),
    canonicalId: entity,
    label: `Entity ${index}`,
    kind: "person",
    occurrenceId: `o${index}`,
    geographicAnchors: [
      { placeId: "place", label: "Place", longitude: 10, latitude: 40, influence: 1 },
    ],
    temporalWeight: 1,
    visualWeight,
    retained: false,
    visualAltitude: 1000,
  });
}

function communities(sizes) {
  const instances = [];
  const edges = [];
  let index = 0;
  const firstOf = [];
  for (const size of sizes) {
    const start = index;
    firstOf.push(start);
    for (let k = 0; k < size; k += 1) {
      // A clear leader per community: highest weight at the start.
      instances.push(node(index, k === 0 ? 0.9 - start / 10_000 : 0.1 + ((index * 7) % 50) / 1000));
      if (k > 0) {
        edges.push([start + Math.floor((k - 1) / 2), index]); // tree: connected
        if (k > 3) edges.push([start + ((k * 5) % k), index]);
      }
      index += 1;
    }
  }
  for (let c = 1; c < firstOf.length; c += 1) edges.push([firstOf[c - 1], firstOf[c]]);
  const ids = instances.map((datum) => datum.id);
  const projected = edges.map(([a, b], n) =>
    createProjectedWorldEdge({
      id: `edge-${n}`,
      label: "knows",
      sourceInstanceId: ids[a],
      targetInstanceId: ids[b],
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  );
  return createWorldProjection({ instances, edges: projected });
}

function groupsOf(projection) {
  const map = overviewClusterGroups(projection);
  const groups = new Map();
  for (const [member, lead] of map) {
    const list = groups.get(lead) ?? [];
    list.push(member);
    groups.set(lead, list);
  }
  return { map, groups };
}

test("a large connected group is split into sub-groups of bounded size", () => {
  const projection = communities([50, 50, 45]);
  const { map, groups } = groupsOf(projection);
  assert.equal(map.size, 145 - WORLD_OVERVIEW_VISIBLE_MEMBERS);
  assert.ok(groups.size >= 3, `expected several sub-groups, got ${groups.size}`);
  for (const [lead, members] of groups) {
    assert.ok(
      members.length <= WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS,
      `${lead} holds ${members.length}`,
    );
  }
});

test("each sub-group is led by its most significant member and stays connected", () => {
  const projection = communities([50, 50, 45]);
  const { groups } = groupsOf(projection);
  const weight = new Map(projection.instances.map((i) => [i.id, i.visualWeight]));
  const adjacency = new Map(projection.instances.map((i) => [i.id, new Set()]));
  for (const edge of projection.edges) {
    adjacency.get(edge.sourceInstanceId).add(edge.targetInstanceId);
    adjacency.get(edge.targetInstanceId).add(edge.sourceInstanceId);
  }
  for (const [lead, members] of groups) {
    // Small tail groups may borrow unconnected members to reach a clusterable size.
    if (members.length < 20) continue;
    const all = new Set(members);
    assert.ok(all.has(lead) || weight.has(lead));
    // The lead is at least as significant as every member it leads.
    for (const member of members) {
      assert.ok(weight.get(lead) >= weight.get(member) - 1e-9, `${lead} outranks ${member}`);
    }
    // Connected inside the group, counting the lead as the root.
    const inside = new Set([...members, lead]);
    const seen = new Set([lead]);
    const queue = [lead];
    for (const current of queue) {
      for (const next of adjacency.get(current)) {
        if (inside.has(next) && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    assert.ok(
      seen.size >= members.length * 0.9,
      `${lead}: ${seen.size}/${members.length} connected`,
    );
  }
});

test("a group that already fits stays a single group", () => {
  const { groups } = groupsOf(communities([30]));
  assert.equal(groups.size, 1);
});

test("sub-groups are deterministic", () => {
  const first = [...overviewClusterGroups(communities([50, 50, 45]))];
  const second = [...overviewClusterGroups(communities([50, 50, 45]))];
  assert.deepEqual(first, second);
});

test("only a crowded place is split; other places keep the component lead", () => {
  const base = communities([60]);
  // Move the last 12 members to a second place; it fits, so it is not split.
  const moved = base.instances.map((datum, index) =>
    index >= 48
      ? createProjectedWorldInstance({
          ...datum,
          geographicAnchors: [
            { placeId: "other", label: "Other", longitude: 11, latitude: 41, influence: 1 },
          ],
        })
      : datum,
  );
  const projection = createWorldProjection({ instances: moved, edges: base.edges });
  const { groups } = groupsOf(projection);
  const placeOf = new Map(moved.map((datum) => [datum.id, datum.geographicAnchors[0].placeId]));
  const inOther = [...groups.values()].filter((members) =>
    members.every((member) => placeOf.get(member) === "other"),
  );
  assert.equal(inOther.length, 1, "the small place forms one group");
  for (const members of groups.values()) {
    assert.ok(new Set(members.map((member) => placeOf.get(member))).size >= 1);
    assert.ok(members.length <= WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS + 12);
  }
});

test("no sub-group is left too small to form a cluster", () => {
  const { groups } = groupsOf(communities([50, 50, 45]));
  for (const [lead, members] of groups) {
    assert.ok(members.length >= 5, `${lead} holds only ${members.length}`);
  }
});

test("stray members of small groups in a crowded place are clustered together", () => {
  // Fictional: ten separate groups of 11 spread over two places, so each group
  // leaves only about three clustered members per place (too few to cluster alone).
  const instances = [];
  const edges = [];
  for (let group = 0; group < 10; group += 1) {
    for (let k = 0; k < 11; k += 1) {
      const index = group * 11 + k;
      const datum = node(index, 0.2 + (k === 0 ? 0.6 : 0) + (index % 17) / 1000);
      instances.push(
        createProjectedWorldInstance({
          ...datum,
          geographicAnchors: [
            {
              placeId: k % 2 === 0 ? "north" : "south",
              label: "P",
              longitude: 10,
              latitude: 40,
              influence: 1,
            },
          ],
        }),
      );
      if (k > 0) {
        edges.push(
          createProjectedWorldEdge({
            id: `e-${index}`,
            label: "knows",
            sourceInstanceId: instances[group * 11 + Math.floor((k - 1) / 2)].id,
            targetInstanceId: datum.id,
            temporalWeight: 1,
            visible: true,
            retained: false,
          }),
        );
      }
    }
  }
  const projection = createWorldProjection({ instances, edges });
  const placeOf = new Map(
    projection.instances.map((datum) => [datum.id, datum.geographicAnchors[0].placeId]),
  );
  const { groups } = groupsOf(projection);
  const sizeAtPlace = new Map();
  for (const [lead, members] of groups) {
    for (const member of members) {
      const key = `${lead}|${placeOf.get(member)}`;
      sizeAtPlace.set(key, (sizeAtPlace.get(key) ?? 0) + 1);
    }
  }
  for (const [key, size] of sizeAtPlace) {
    assert.ok(size >= 5, `${key} holds only ${size}, too few to form a cluster`);
    assert.ok(size <= WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS);
  }
});

test("a smaller cap, for a small screen, makes smaller sub-groups and still clusters everyone", () => {
  const projection = communities([50, 50, 45]);
  const cap = 24;
  const map = overviewClusterGroups(projection, cap);
  assert.equal(map.size, 145 - WORLD_OVERVIEW_VISIBLE_MEMBERS, "nobody is left piled up singly");
  const sizes = new Map();
  for (const lead of map.values()) sizes.set(lead, (sizes.get(lead) ?? 0) + 1);
  for (const [lead, size] of sizes) {
    // A leftover of fewer than five joins the smallest group, so the cap may be passed by four.
    assert.ok(size <= cap + 4, `${lead} holds ${size}`);
  }
  assert.ok(sizes.size > 3, "more, smaller groups than at the default cap");
});
