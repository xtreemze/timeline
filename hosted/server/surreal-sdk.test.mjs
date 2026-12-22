import assert from "node:assert/strict";
import test from "node:test";
import { boundedSdkFetch, createSurrealSdk } from "./surreal-sdk.mjs";

const origin = "https://database.example.invalid";

test("SDK fetch is exact-origin, bounded and never follows redirects", async () => {
  let calls = 0;
  const fetch = boundedSdkFetch(
    origin,
    async (url, init) => {
      calls += 1;
      assert.equal(url.href, origin + "/rpc");
      assert.equal(init.redirect, "error");
      assert.ok(init.signal instanceof AbortSignal);
      return new Response(new Uint8Array([1, 2, 3]));
    },
    1000,
    { request: 3, response: 3 },
  );
  await assert.rejects(() => fetch(origin + "/rpc?override=1"));
  await assert.rejects(() => fetch("https://redirect.example.invalid/rpc"));
  await assert.rejects(() => fetch(origin + "/export"));
  await assert.rejects(() => fetch(origin + "/rpc", { body: new Uint8Array(4) }), { status: 413 });
  assert.equal(calls, 0);
  assert.deepEqual(
    new Uint8Array(
      await (
        await fetch(origin + "/rpc", {
          body: new Uint8Array(3),
        })
      ).arrayBuffer(),
    ),
    new Uint8Array([1, 2, 3]),
  );
  assert.equal(calls, 1);
});

test("SDK fetch maps upstream payload limits to an explicit size error", async () => {
  const fetch = boundedSdkFetch(origin, async () => new Response("limit", { status: 413 }), 1000);
  await assert.rejects(() => fetch(origin + "/rpc"), {
    status: 413,
    code: "database_request_too_large",
  });
});

test("SDK fetch meters actual response bytes, including streamed chunks", async () => {
  const fetch = boundedSdkFetch(
    origin,
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(3));
            controller.enqueue(new Uint8Array(3));
            controller.close();
          },
        }),
        { headers: { "content-length": "1" } },
      ),
    1000,
    { response: 4 },
  );
  await assert.rejects(async () => (await fetch(origin + "/rpc")).arrayBuffer(), {
    kind: "database_response_too_large",
  });
});

test("SDK fetch applies caller abort and deadline to the body", async () => {
  const delayedBody = async () => new Response(new ReadableStream());
  const controller = new AbortController();
  const fetch = boundedSdkFetch(origin, delayedBody, 1000);
  const reading = (await fetch(origin + "/rpc", { signal: controller.signal })).arrayBuffer();
  controller.abort();
  await assert.rejects(reading, { name: "AbortError" });

  // Keep the test event loop alive while the SDK's unref'ed deadline expires.
  const wait = setTimeout(() => {}, 250);
  try {
    const limited = boundedSdkFetch(origin, delayedBody, 20);
    await assert.rejects(async () => (await limited(origin + "/rpc")).arrayBuffer(), {
      name: "TimeoutError",
    });
  } finally {
    clearTimeout(wait);
  }
});

test("SDK adapter refuses unscoped or root runtime credentials", () => {
  const config = {
    url: origin,
    namespace: "demo",
    database: "projects",
    username: "app_editor",
    password: "synthetic-only",
  };
  assert.throws(() => createSurrealSdk({ ...config, database: "" }));
  assert.throws(() => createSurrealSdk({ ...config, username: "root" }));
  assert.throws(() => createSurrealSdk({ ...config, url: "wss://database.example.invalid" }));
});
