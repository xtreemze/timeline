import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  createEmptyProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import { buildProjection, documentDigest } from "./service.mjs";
import { createSurrealRpc, SurrealRepository } from "./surreal.mjs";
import {
  createTypedOccurrenceReadModel,
  projectTypedOccurrences,
  TYPED_OCCURRENCE_SCHEMA,
} from "./typed-occurrence.mjs";

export function portableFixture(projectKey) {
  const d = JSON.parse(
    createEmptyProjectInterchange({ projectKey, savedAt: "2026-03-10T00:00:00.000Z" }),
  );
  d.project.entities = [
    {
      id: "p",
      type: "person",
      name: "Synthetic participant",
      sourceIds: [],
      alternateNames: [],
      attributes: {},
    },
  ];
  d.project.sources = [
    {
      id: "s",
      kind: "document",
      title: "Synthetic source",
      publishedAt: "2030-01-01",
      attributes: {},
    },
  ];
  d.project.places = [
    {
      id: "near",
      name: "Synthetic east",
      geometry: { type: "Point", coordinates: [-179.99, 0] },
      sourceIds: ["s"],
      attributes: {},
    },
    {
      id: "line",
      name: "Synthetic route",
      geometry: {
        type: "LineString",
        coordinates: [
          [-179, 0],
          [-178, 0],
        ],
      },
      sourceIds: [],
      attributes: {},
    },
  ];
  const instant = (value, precision, extra = {}) => ({
    type: "instant",
    start: { value, precision, ...extra },
  });
  const record = (id, time, placeId) => ({
    id,
    time,
    ...(placeId ? { placeId } : {}),
    title: id,
    occurrenceType: "observes",
    participantContexts: [{ entityId: "p" }],
    relationshipIds: [],
    sourceIds: ["s"],
    confidence: null,
    attributes: {},
  });
  d.project.occurrences = [
    record("day", instant("2026-03-10", "day"), "near"),
    record("zoned", instant("2026-03-10T00:23:02+01:00", "second"), "near"),
    record("fraction", instant("2026-03-10T02:23:02.321+01:00", "millisecond"), "near"),
    record("floating", instant("2026-03-10T01:23", "minute"), "near"),
    record("approximate", instant("2026-03-10", "day", { certainty: "approximate" }), "near"),
    record("unknown", null, "near"),
    record("nonpoint", instant("2026-03-10", "day"), "line"),
    record("open", {
      type: "interval",
      start: { value: "2026-03-10", precision: "day" },
      openEnd: true,
    }),
  ];
  assert.equal(validateProjectInterchange(JSON.stringify(d)).valid, true);
  return d;
}

test("portable projection preserves canonical IDs and uncertainty without taking a source timestamp as occurrence time", () => {
  const d = portableFixture("synthetic-occurrence");
  const original = JSON.stringify(d);
  const projected = projectTypedOccurrences(d);
  assert.equal(JSON.stringify(d), original);
  assert.deepEqual(
    projected.places.map(({ id, geometryType, sourceIds }) => ({ id, geometryType, sourceIds })),
    [
      { id: "near", geometryType: "Point", sourceIds: ["s"] },
      { id: "line", geometryType: "LineString", sourceIds: [] },
    ],
  );
  assert.deepEqual(
    projected.occurrences.map(({ id, timeState, locationState }) => [id, timeState, locationState]),
    [
      ["day", "bounded", "point"],
      ["zoned", "bounded", "point"],
      ["fraction", "bounded", "point"],
      ["floating", "unresolved", "point"],
      ["approximate", "unresolved", "point"],
      ["unknown", "unknown", "point"],
      ["nonpoint", "bounded", "nonpoint"],
      ["open", "open", "unknown"],
    ],
  );
  const [day, zoned, fraction, floating, approximate, unknown] = projected.occurrences;
  assert.equal(day.startsAt, "2026-03-10T00:00:00.000Z");
  assert.equal(day.endsBefore, "2026-03-11T00:00:00.000Z");
  assert.equal(zoned.startsAt, "2026-03-09T23:23:02.000Z");
  assert.equal(zoned.endsBefore, "2026-03-09T23:23:03.000Z");
  assert.equal(fraction.startsAt, "2026-03-10T01:23:02.321Z");
  assert.equal(fraction.endsBefore, "2026-03-10T01:23:02.322Z");
  assert.equal(floating.startPrecision, "minute");
  assert.equal(approximate.startPrecision, "day");
  assert.equal(unknown.startsAt, null);
  assert.equal(unknown.placeId, "near");
  assert.deepEqual(unknown.sourceIds, ["s"]);
});

test("reject malformed scope and unbounded requests before database access", async () => {
  const unreachable = () => assert.fail("unexpected database call");
  const model = createTypedOccurrenceReadModel({
    rpc: { query: unreachable },
    repository: { loadSnapshot: unreachable },
  });
  const resolve = {
    projectKey: "synthetic-occurrence",
    revision: 1,
    digest: "a".repeat(64),
    limit: 1,
  };
  for (const request of [
    {},
    resolve,
    { ...resolve, radius: { longitude: 0, latitude: 0, meters: 0 } },
  ])
    await assert.rejects(model.query(request), /typed_occurrence_request_invalid/);
  await assert.rejects(
    model.stage({ ...resolve, digest: "invalid" }),
    /typed_occurrence_request_invalid/,
  );
});

const binary = process.env.LUM_TEST_SURREAL_BINARY;
test("isolated native staging from portable snapshots matches explicit canonical IDs", {
  skip: !binary,
  timeout: 30000,
}, async (t) => {
  const probe = net.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const password = randomBytes(24).toString("hex");
  const child = spawn(binary, ["start", "--bind", "127.0.0.1:" + port, "memory"], {
    env: {
      PATH: process.env.PATH,
      SURREAL_USER: "root",
      SURREAL_PASS: password,
      SURREAL_LOG: "error",
    },
    stdio: "ignore",
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
  });
  const url = "http://127.0.0.1:" + port;
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(url + "/health", { signal: AbortSignal.timeout(1000) })
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    if (i === 79 || child.exitCode !== null) assert.fail("test database did not start");
    await sleep(50);
  }
  const rpc = createSurrealRpc({
    url,
    namespace: "lum",
    database: "projects",
    username: "root",
    password,
    root: true,
  });
  await rpc.query("DEFINE NAMESPACE lum;", {}, "root");
  await rpc.query("DEFINE DATABASE projects;", {}, "namespace");
  await rpc.query(await readFile(new URL("./schema.surql", import.meta.url), "utf8"));
  await rpc.query(TYPED_OCCURRENCE_SCHEMA);
  const repository = new SurrealRepository(rpc);
  async function seed(projectKey, revision, document) {
    const digest = documentDigest(document);
    const projection = buildProjection(projectKey, revision, document);
    await repository.save(
      { projectKey, revision, digest, document, savedAt: "2026-03-10T00:00:00.000Z" },
      revision - 1,
      projection,
      { issuer: "https://synthetic.invalid", subject: "synthetic" },
    );
    return { projectKey, revision, digest };
  }
  const key = "synthetic-portable-a";
  const document = portableFixture(key);
  const first = await seed(key, 1, document);
  const foreign = await seed("synthetic-portable-b", 1, portableFixture("synthetic-portable-b"));
  const model = createTypedOccurrenceReadModel({ rpc, repository });
  const range = { start: "2026-03-10T00:00:00.000Z", end: "2026-03-11T00:00:00.000Z" };
  const radius = { longitude: 179.99, latitude: 0, meters: 4000 };
  await assert.rejects(model.query({ ...first, limit: 10, range }), /not_staged/);
  assert.deepEqual(await model.stage(first), { ...first, occurrenceCount: 8, placeCount: 2 });
  await model.stage(first);
  await model.stage(foreign);
  const scopeVars = { key: JSON.stringify(key), rev: first.revision, digest: first.digest };
  const idRows =
    "SELECT VALUE id FROM lum_typed_occurrence WHERE project_key=$key AND revision=$rev AND digest=$digest ORDER BY id;";
  const before = await rpc.query(idRows, scopeVars);
  await rpc.query(
    "DEFINE FIELD OVERWRITE occurrence_count ON lum_typed_occurrence_manifest TYPE int ASSERT $value != 8;",
  );
  await assert.rejects(model.stage(first));
  assert.deepEqual(await rpc.query(idRows, scopeVars), before);
  await rpc.query(
    "DEFINE FIELD OVERWRITE occurrence_count ON lum_typed_occurrence_manifest TYPE int;",
  );
  const nearbyToday = await model.query({ ...first, limit: 10, range, radius });
  assert.deepEqual(
    nearbyToday.items.map((row) => row.id),
    ["day", "fraction"],
  );
  assert.deepEqual(nearbyToday.items[0].sourceIds, ["s"]);
  assert.equal(nearbyToday.items[0].placeId, "near");
  assert.equal(nearbyToday.items[1].startPrecision, "millisecond");
  assert.deepEqual(
    (await model.query({ ...first, limit: 10, range })).items.map((row) => row.id),
    ["day", "nonpoint", "fraction"],
  );
  const nearby = await model.query({ ...first, limit: 10, radius });
  assert.equal(nearby.items.find((row) => row.id === "unknown")?.timeState, "unknown");
  assert.equal(nearby.items.find((row) => row.id === "floating")?.timeState, "unresolved");
  assert.deepEqual((await repository.loadSnapshot(key, 1)).document, document);

  const changed = structuredClone(document);
  changed.project.occurrences = changed.project.occurrences.filter((o) => o.id === "unknown");
  const next = await seed(key, 2, changed);
  await assert.rejects(model.query({ ...first, limit: 10, radius }), /revision_conflict/);
  await assert.rejects(model.stage(first), /revision_conflict/);
  await assert.rejects(model.query({ ...next, limit: 10, radius }), /not_staged/);
  await model.stage(next);
  assert.deepEqual(
    (await model.query({ ...next, limit: 10, radius })).items.map((o) => o.id),
    ["unknown"],
  );
});
