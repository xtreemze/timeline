import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { OCCURRENCE_WINDOW_LAB_SCHEMA, occurrenceWindow } from "./occurrence-window.mjs";

const date = (day) => "2026-03-" + day + "T00:00:00.000Z";
const scope = { projectKey: "synthetic-a", revision: 1, digest: "a".repeat(64) };
const range = { start: date("10"), end: date("12") };
const radius = { longitude: 179.99, latitude: 0, meters: 4000 };
test("invalid or unbounded input never reaches SurrealDB", async () => {
  const never = async () => assert.fail("unexpected database call");
  for (const find of [
    {},
    { range: { start: date("12"), end: date("10") } },
    { range: { start: "2026-03-10", end: date("12") } },
    { range: { start: "2026-02-31T00:00:00.000Z", end: date("12") } },
    { range, rawSql: "SELECT * FROM anything" },
    { radius: { ...radius, latitude: 91 } },
    { radius: { ...radius, meters: 1000001 } },
    { radius: { ...radius, meters: 0 } },
  ])
    await assert.rejects(
      occurrenceWindow(never, { ...scope, limit: 3, ...find }),
      /invalid_window/,
    );
  await assert.rejects(occurrenceWindow(never, { ...scope, range, limit: 1000 }), /invalid_window/);
});

const binary = process.env.LUM_TEST_SURREAL_BINARY;
test("native occurrence windows retain scope, unknowns, precision and boundary semantics", {
  skip: !binary,
  timeout: 20000,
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
    if (i === 79 || child.exitCode !== null) assert.fail("lab database did not start");
    await sleep(50);
  }
  async function query(text, params = {}) {
    const response = await fetch(url + "/rpc", {
      method: "POST",
      headers: {
        authorization: "Basic " + Buffer.from("root:" + password).toString("base64"),
        "surreal-ns": "synthetic",
        "surreal-db": "window_lab",
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ id: 1, method: "query", params: [text, params] }),
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.error, undefined);
    for (const statement of body.result)
      assert.equal(statement.status, "OK", JSON.stringify(statement.result));
    return body.result.map((statement) => statement.result);
  }
  await query("DEFINE NAMESPACE synthetic; USE NS synthetic; DEFINE DATABASE window_lab;");
  await query(OCCURRENCE_WINDOW_LAB_SCHEMA);
  await query(
    "CREATE occurrence_window_head SET project_key=$projectKey, revision=$revision, digest=$digest;",
    scope,
  );
  async function seed(id, start, end, point, overrides = {}) {
    await query(
      `CREATE occurrence_window_row SET project_key=$projectKey, revision=$revision, digest=$digest,
      occurrence_id=$id, starts_at=IF $start != NULL { <datetime>$start } ELSE { NONE },
      ends_before=IF $end != NULL { <datetime>$end } ELSE { NONE },
      time_precision=IF $start != NULL { $precision } ELSE { NONE },
      point=IF $point != NULL { type::point($point) } ELSE { NONE };`,
      { ...scope, id, start, end, point, precision: "day", ...overrides },
    );
  }
  const near = [-179.99, 0];
  await seed("spans-window", date("08"), date("14"), near);
  await seed("inside-window", date("11"), date("13"), near);
  await seed("instant-start", date("10"), "2026-03-10T00:00:00.001Z", near, {
    precision: "millisecond",
  });
  await seed("instant-end", date("12"), "2026-03-12T00:00:00.001Z", near, {
    precision: "millisecond",
  });
  await seed("left-touch", date("08"), date("10"), near);
  await seed("right-touch", date("12"), date("13"), near);
  await seed("unknown-time", null, null, near);
  await seed("unknown-place", date("11"), date("13"), null);
  await seed("far-away", date("11"), date("13"), [175, 0]);
  await seed("other-project", date("09"), date("14"), near, { projectKey: "synthetic-b" });
  await seed("other-revision", date("09"), date("14"), near, { revision: 2 });
  await seed("other-digest", date("09"), date("14"), near, { digest: "b".repeat(64) });

  const both = await occurrenceWindow(query, { ...scope, range, radius, limit: 10 });
  assert.deepEqual(
    both.items.map((row) => row.id),
    ["spans-window", "instant-start", "inside-window"],
  );
  assert.deepEqual(
    both.items.map((row) => row.timePrecision),
    ["day", "millisecond", "day"],
  );
  assert.deepEqual(Object.keys(both.items[0]).sort(), [
    "id",
    "locationState",
    "timePrecision",
    "timeState",
  ]);
  assert.equal(both.truncated, false);
  assert.deepEqual(
    (await occurrenceWindow(query, { ...scope, range, radius, limit: 1 })).items.map((r) => r.id),
    ["spans-window"],
  );
  assert.equal((await occurrenceWindow(query, { ...scope, range, limit: 1 })).truncated, true);
  const onlyTime = await occurrenceWindow(query, { ...scope, range, limit: 10 });
  assert.equal(onlyTime.items.find((row) => row.id === "unknown-place")?.locationState, "unknown");
  const onlyPlace = await occurrenceWindow(query, { ...scope, radius, limit: 10 });
  assert.deepEqual(
    onlyPlace.items.find((row) => row.id === "unknown-time"),
    {
      id: "unknown-time",
      timeState: "unknown",
      timePrecision: null,
      locationState: "point",
    },
  );

  await query("UPDATE occurrence_window_head SET revision=2, digest=$digest;", {
    digest: "c".repeat(64),
  });
  await assert.rejects(occurrenceWindow(query, { ...scope, range, limit: 10 }), /stale_window/);
});
