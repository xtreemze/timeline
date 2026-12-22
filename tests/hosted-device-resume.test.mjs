import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { createTransferSession } from "../site/hosted/hosted-client.mjs";

test("the hosted catalog rejects ambiguous or old server resume preferences", async () => {
  const resumeId = "a".repeat(64);
  const responses = [
    {
      projects: [
        { projectKey: "fixture-one", resumeId },
        { projectKey: "fixture-two", resumeId },
      ],
      lastProjectKey: null,
    },
    { projects: [{ projectKey: "fixture-one" }], lastProjectKey: "fixture-one" },
    { projects: [{ projectKey: "fixture-one", resumeId }] },
  ];
  const client = createTransferSession({
    config: { appOrigin: "https://lum.example.test" },
    getAccessToken: async () => "synthetic-token",
    fetchImpl: async (url, options) => {
      assert.equal(new URL(url).pathname, "/v1/projects");
      assert.equal(options.method, "GET");
      assert.equal(options.cache, "no-store");
      return Response.json(responses.shift());
    },
  });

  // One device identifier must never select between two projects, and a
  // server-owned last-opened value must not restore a choice on this device.
  await assert.rejects(client.listProjects(), /malformed project catalog/i);
  await assert.rejects(client.listProjects(), /malformed project catalog/i);
  assert.deepEqual(await client.listProjects(), {
    projects: [{ projectKey: "fixture-one", resumeId }],
  });
  assert.equal(client.snapshot(), null);
});
