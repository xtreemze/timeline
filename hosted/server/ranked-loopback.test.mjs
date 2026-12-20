import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createRankedLoopbackHandler } from "./ranked-loopback.mjs";
import { HttpError } from "./service.mjs";

test("the workstation exposes ranked reads and rechecks both grants before returning head metadata", async (t) => {
  const project = "synthetic-project";
  const head = { projectKey: project, revision: 3, digest: "a".repeat(64) };
  let revoke,
    triggerRevocation = false;
  const server = createServer(
    createRankedLoopbackHandler({
      project,
      repository: {
        async loadHead() {
          if (triggerRevocation) revoke = "read";
          return { ...head, counts: { sources: 2 } };
        },
      },
      authenticate: async (authorization) => {
        if (authorization !== "Bearer synthetic") throw new HttpError(401, "unauthorized");
        return { subject: "synthetic-operator" };
      },
      authorize: async (_principal, key, action) => {
        if (key !== project || action === revoke) throw new HttpError(403, "forbidden");
      },
      ranked: { query: async () => ({ ...head, items: [] }) },
    }),
  );
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/v1/projects/";
  const headers = { authorization: "Bearer synthetic", "content-type": "application/json" };
  assert.equal((await fetch(url + project + "/ranked-head")).status, 401);
  assert.equal((await fetch(url + "another-project/ranked-head", { headers })).status, 404);
  assert.equal((await fetch(url + project + "/snapshot", { headers })).status, 404);
  assert.equal(
    (await fetch(url + project + "/snapshot", { method: "PUT", headers, body: "{}" })).status,
    404,
  );
  assert.equal(
    (await fetch(url + project + "/query", { method: "POST", headers, body: "{}" })).status,
    404,
  );
  const initial = await fetch(url + project + "/ranked-head", { headers });
  assert.equal(initial.headers.get("cache-control"), "no-store");
  assert.deepEqual(await initial.json(), head);
  const hits = await fetch(url + project + "/ranked", {
    method: "POST",
    headers,
    body: JSON.stringify({ mode: "hybrid", text: "example" }),
  });
  assert.deepEqual(await hits.json(), { ...head, items: [] });

  triggerRevocation = true;
  const rejected = await fetch(url + project + "/ranked-head", { headers });
  assert.equal(rejected.status, 403);
  assert.deepEqual(await rejected.json(), { error: "forbidden" });
});
