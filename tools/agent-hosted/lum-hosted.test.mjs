import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createRequest, queryHostedProject, runCli } from "./lum-hosted.mjs";

const digest = "a".repeat(64);
const fixture = {
  projectKey: "synthetic-case",
  revision: 3,
  digest,
  items: [{ id: "sample-1", title: "Synthetic evidence" }],
  nextCursor: null,
};
const env = { LUM_API_URL: "https://lum.example.test", LUM_ACCESS_TOKEN: "dummy-token" };
const config = (...rest) => createRequest(["--project", "synthetic-case", ...rest], env);
const response = (data = fixture) =>
  new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });

test("metadata fetches only the bounded read endpoint, with a default limit", async () => {
  let calls = 0;
  const result = await queryHostedProject(
    config("metadata"),
    env.LUM_ACCESS_TOKEN,
    async (url, init) => {
      calls += 1;
      assert.equal(String(url), "https://lum.example.test/v1/projects/synthetic-case/query");
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.authorization, "Bearer dummy-token");
      assert.deepEqual(JSON.parse(init.body), { kind: "metadata", limit: 12 });
      return response();
    },
  );
  assert.equal(calls, 1);
  assert.deepEqual(result, fixture);
});

test("records and neighborhoods accept bounded selectors, revision and cursor", () => {
  assert.deepEqual(
    config(
      "record",
      "--collection",
      "sources",
      "--id",
      "sample-1",
      "--id",
      "sample-2",
      "--fields",
      "id,title",
      "--revision",
      "3",
      "--cursor",
      "opaque-next",
    ).body,
    {
      kind: "record",
      limit: 12,
      collection: "sources",
      ids: ["sample-1", "sample-2"],
      fields: ["id", "title"],
      expectedRevision: 3,
      cursor: "opaque-next",
    },
  );
  assert.equal(
    config("neighborhood", "--entity-id", "person-sample", "--depth", "2").body.depth,
    2,
  );
  assert.equal(config("search", "--text", "sample document").body.text, "sample document");
});

test("rejects unbounded, arbitrary, malformed, incompatible or write requests before network", () => {
  const cases = [
    ["snapshot"],
    ["query", "--text", "DELETE *"],
    ["write"],
    ["search", "--text", "x", "--limit", "51"],
    ["search", "--text", "x", "--limit", "0"],
    ["search", "--text", "x", "--limit", "1.5"],
    ["search", "--text", ""],
    ["search"],
    ["search", "--text", "x", "--mode", "vector"],
    ["search", "--text", "x", "--revision", "-1"],
    ["record", "--collection", "sources"],
    ["record", "--id", "sample-1"],
    ["metadata", "--text", "x"],
    ["neighborhood", "--entity-id", "person-sample", "--depth", "3"],
    ["neighborhood"],
    ["search", "--text", "x", "--fields", "attributes.secret"],
    ["search", "--text", "x", "--fields", "token"],
    ["search", "--text", "x", "--fields", "document"],
    ["metadata", "--max-bytes", "65537"],
    ["metadata", "--token", "do-not-put-tokens-in-argv"],
    ["metadata", "--max-bytes", "90000"],
    ["metadata", "--timeout-ms", "120001"],
    ["metadata", "--limit", "4", "--limit", "5"],
  ];
  for (const args of cases) assert.throws(() => config(...args), Error);
});

test("HTTPS is required; unencrypted access is explicit and loopback-only", () => {
  assert.throws(() =>
    createRequest(["--project", "x", "metadata"], { LUM_API_URL: "http://host.local" }),
  );
  assert.throws(() =>
    createRequest(["--project", "x", "metadata"], {
      LUM_API_URL: "http://host.local",
      LUM_ALLOW_LOOPBACK_HTTP: "1",
    }),
  );
  assert.throws(() =>
    createRequest(["--project", "x", "metadata"], { LUM_API_URL: "http://127.0.0.1:8080" }),
  );
  assert.throws(() =>
    createRequest(["--project", "x", "metadata"], { LUM_API_URL: "https://x:y@host.local/" }),
  );
  assert.throws(() =>
    createRequest(["--project", "x", "metadata"], {
      LUM_API_URL: "https://host.local/?token=secret",
    }),
  );
  assert.equal(
    createRequest(["--project", "x", "metadata"], {
      LUM_API_URL: "http://127.0.0.1:8080",
      LUM_ALLOW_LOOPBACK_HTTP: "1",
    }).url.host,
    "127.0.0.1:8080",
  );
});

test("fail closed for wrong project/revision/digest, over-limit results and malformed envelopes", async () => {
  const req = config("metadata", "--revision", "3", "--limit", "1");
  for (const item of [
    { ...fixture, projectKey: "other-project" },
    { ...fixture, revision: 4 },
    { ...fixture, digest: "wrong" },
    { ...fixture, items: [1, 2] },
    { ...fixture, nextCursor: 4 },
    { ...fixture, items: {} },
    { ...fixture, document: { secret: "not-an-agent-query-envelope" } },
  ])
    await assert.rejects(() =>
      queryHostedProject(req, env.LUM_ACCESS_TOKEN, async () => response(item)),
    );
});

test("stale revision and HTTP failures do not print server error bodies or tokens", async () => {
  await assert.rejects(
    () =>
      queryHostedProject(
        config("metadata"),
        env.LUM_ACCESS_TOKEN,
        async () => new Response("sensitive server diagnostic dummy-token", { status: 409 }),
      ),
    (error) =>
      error.message.includes("revision") &&
      !error.message.includes("dummy-token") &&
      !error.message.includes("diagnostic"),
  );
  await assert.rejects(
    () =>
      queryHostedProject(
        config("metadata"),
        env.LUM_ACCESS_TOKEN,
        async () => new Response("sensitive data", { status: 401 }),
      ),
    (error) => error.message.includes("401") && !error.message.includes("sensitive data"),
  );
  await assert.rejects(
    () =>
      queryHostedProject(config("metadata"), "dummy\nsecret", async () => {
        throw new Error("never");
      }),
    /credential/i,
  );
});

test("bounds streamed response bodies and timeout; no truncated result is accepted", async () => {
  const req = config("search", "--text", "sample", "--max-bytes", "512", "--timeout-ms", "20");
  let cancelled = false;
  const huge = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    }),
  );
  await assert.rejects(
    () => queryHostedProject(req, env.LUM_ACCESS_TOKEN, async () => huge),
    /budget/i,
  );
  assert.equal(cancelled, true);
  await assert.rejects(
    () =>
      queryHostedProject(req, env.LUM_ACCESS_TOKEN, async (_url, init) => {
        return await new Promise((_, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("fake underlying detail")), {
            once: true,
          });
        });
      }),
    /timed out/i,
  );
});

test("CLI prints compact JSON only and takes token from stdin without writing it", async (t) => {
  const server = createServer(async (req, res) => {
    assert.equal(req.method, "POST");
    assert.equal(req.headers.authorization, "Bearer synthetic-stdin-token");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    assert.deepEqual(JSON.parse(raw), { kind: "search", limit: 12, text: "sample" });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(fixture));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const child = spawn(
    process.execPath,
    [
      new URL("./lum-hosted.mjs", import.meta.url).pathname,
      "--project",
      "synthetic-case",
      "--token-stdin",
      "search",
      "--text",
      "sample",
    ],
    {
      env: {
        ...process.env,
        LUM_API_URL: `http://127.0.0.1:${server.address().port}`,
        LUM_ALLOW_LOOPBACK_HTTP: "1",
        LUM_ACCESS_TOKEN: "",
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  child.stdin.end("synthetic-stdin-token\n");
  let output = "";
  let errors = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const [code] = await once(child, "close");
  assert.equal(code, 0, errors);
  assert.deepEqual(JSON.parse(output), fixture);
  assert.equal(output.trim().split("\n").length, 1);
  assert.equal(errors, "");
  assert.doesNotMatch(output, /synthetic-stdin-token/);
});

test("token ambiguity and parse errors fail without disclosing command-line arguments", async () => {
  let stderr = "";
  const result = await runCli(["metadata", "--project", "x", "--token", "secret-example"], {
    env,
    stderr: {
      write: (chunk) => {
        stderr += chunk;
      },
    },
  });
  assert.notEqual(result, 0);
  assert.doesNotMatch(stderr, /secret-example/);
  assert.match(stderr, /Unsupported option/);
});

test("task reader requests a fixed grant-owned view, not caller-chosen selectors", async () => {
  const req = config("task", "--revision", "3");
  const result = await queryHostedProject(req, env.LUM_ACCESS_TOKEN, async (url, init) => {
    assert.equal(String(url), "https://lum.example.test/v1/projects/synthetic-case/task");
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    return response();
  });
  assert.deepEqual(result, fixture);
  for (const args of [
    ["task"],
    ["task", "--revision", "3", "--fields", "name"],
    ["task", "--revision", "3", "--limit", "1"],
    ["task", "--revision", "3", "--cursor", "x"],
  ])
    assert.throws(() => config(...args));
});
