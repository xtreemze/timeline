import assert from "node:assert/strict";
import { test } from "node:test";
import { setGrant } from "./admin.mjs";

const grant = {
  issuer: "https://synthetic.example/realms/lum",
  subject: "synthetic-service",
  projectKey: "synthetic-grant",
  role: "service",
  actions: ["read"],
};
test("project-wide service visibility must be explicitly acknowledged before grant write", async () => {
  const calls = [];
  const root = { query: async (...args) => calls.push(args) };
  await assert.rejects(setGrant(root, grant), /acknowledgment/);
  await assert.rejects(setGrant(root, { ...grant, visibility: "restricted" }), /acknowledgment/);
  assert.equal(calls.length, 0);
  await setGrant(root, { ...grant, visibility: "project-wide" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].grant.role, "service");
  assert.deepEqual(calls[0][1].grant.actions, ["read"]);
});
test("human-designated roles and revocations are not service acknowledgments", async () => {
  const calls = [];
  const root = { query: async (...args) => calls.push(args) };
  await assert.rejects(
    setGrant(root, { ...grant, role: "owner", actions: [], visibility: "project-wide" }),
    /acknowledgment/,
  );
  await setGrant(root, { ...grant, role: "owner", actions: [] });
  await setGrant(
    root,
    { issuer: grant.issuer, subject: grant.subject, projectKey: grant.projectKey },
    true,
  );
  assert.equal(calls.length, 2);
});

test("task grants require an explicit bounded current-revision record/field manifest", async () => {
  const calls = [];
  const root = { query: async (...args) => calls.push(args) };
  const task = { ...grant, role: "task", actions: [] };
  const taskScope = {
    revision: 1,
    digest: "a".repeat(64),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    records: [{ collection: "entities", id: "fictional-person", fields: ["name"] }],
  };
  await assert.rejects(setGrant(root, task));
  await assert.rejects(setGrant(root, { ...task, taskScope: { ...taskScope, records: [] } }));
  await assert.rejects(
    setGrant(root, {
      ...task,
      taskScope: {
        ...taskScope,
        records: [{ collection: "entities", id: "fictional-person", fields: ["attributes"] }],
      },
    }),
  );
  await assert.rejects(
    setGrant(root, { ...task, taskScope: { ...taskScope, expiresAt: "2099-01-01T00:00:00.000Z" } }),
  );
  await assert.rejects(setGrant(root, { ...grant, visibility: "project-wide", taskScope }));
  assert.equal(calls.length, 0);
  await setGrant(root, { ...task, taskScope });
  assert.equal(calls[0][1].grant.role, "task");
  assert.deepEqual(JSON.parse(calls[0][1].grant.task_scope_json), taskScope);
});

test("operator must pin a browser export to one revision and an expiry", async () => {
  const calls = [];
  const root = { query: async (...args) => calls.push(args) };
  const membership = {
    issuer: "https://identity.example/realms/lum",
    subject: "synthetic-exporter",
    projectKey: "synthetic-example",
    role: "exporter",
    actions: [],
  };
  await assert.rejects(setGrant(root, membership));
  assert.equal(calls.length, 0);
  const scope = {
    revision: 1,
    digest: "a".repeat(64),
    clientId: "lum-browser",
    expiresAt: Math.floor(Date.now() / 1000) + 60,
  };
  await setGrant(root, { ...membership, exportScope: scope });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].grant.role, "exporter");
  assert.deepEqual(JSON.parse(calls[0][1].grant.export_scope_json), scope);
  assert.deepEqual(calls[0][1].grant.actions, []);
});
