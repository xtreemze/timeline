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
