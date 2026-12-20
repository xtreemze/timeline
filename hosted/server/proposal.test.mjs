import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import {
  createEmptyProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import { createProposalService, PROPOSAL_BYTES } from "./proposal.mjs";
import { MemoryRepository } from "./repository.mjs";
import { buildProjection, createHandler, documentDigest } from "./service.mjs";

const date = "2026-12-18T12:00:00.000Z";
const key = "synthetic-project";
const schema = "https://xtreemze.github.io/timeline/schemas/lum-change-proposal-v1.schema.json";
const alice = {
  id: "alice",
  type: "person",
  name: "Alice",
  alternateNames: [],
  sourceIds: [],
  attributes: { syntheticPrivateNote: "private-fake-note" },
};
const bob = {
  id: "bob",
  type: "person",
  name: "Bob",
  alternateNames: [],
  sourceIds: [],
  attributes: {},
};
function projectDoc(selectedKey = key) {
  const doc = JSON.parse(createEmptyProjectInterchange({ projectKey: selectedKey, savedAt: date }));
  doc.revision = 8; // This intentionally differs from the hosted CAS counter.
  doc.project.entities = [structuredClone(alice), structuredClone(bob)];
  doc.project.relationships = [
    {
      id: "meeting",
      subjectId: "alice",
      objectId: "bob",
      predicate: "meets",
      itemIds: [],
      sourceIds: [],
      confidence: null,
      time: null,
      attributes: {},
    },
  ];
  doc.project.sources = [
    {
      id: "source-1",
      kind: "document",
      title: "Synthetic only",
      attributes: {
        unseen: "another-private-fake-note",
      },
    },
  ];
  assert.equal(validateProjectInterchange(JSON.stringify(doc)).valid, true);
  return doc;
}

const owner = Object.freeze({ issuer: "https://identity.example.test", subject: "owner" });
const agent = Object.freeze({ issuer: "https://identity.example.test", subject: "agent" });
const admin = Object.freeze({ issuer: "https://identity.example.test", subject: "admin" });
const reader = Object.freeze({ issuer: "https://identity.example.test", subject: "reader" });

async function setup({ authorize, doc = projectDoc() } = {}) {
  const repo = new MemoryRepository();
  const head = {
    projectKey: key,
    revision: 1,
    savedAt: date,
    digest: documentDigest(doc),
    document: doc,
  };
  await repo.save(head, 0, buildProjection(key, 1, doc), owner);
  let now = Date.parse(date);
  const api = createProposalService({
    repository: repo,
    now: () => new Date(now).toISOString(),
    authorize:
      authorize ??
      (async (principal, project, action) => {
        if (
          project !== key ||
          (action === "write" && ![owner, admin].includes(principal)) ||
          (action === "review" && principal === reader) ||
          ![owner, agent, admin, reader].includes(principal)
        ) {
          throw Object.assign(new Error("denied"), { status: 403, code: "forbidden" });
        }
        return {
          role:
            principal === owner
              ? "owner"
              : principal === admin
                ? "admin"
                : principal === reader
                  ? "reader"
                  : "service",
          projectKey: project,
          actions:
            principal === reader
              ? ["read"]
              : principal === agent
                ? ["read", "review"]
                : ["read", "review", "write", "manage"],
        };
      }),
  });
  const body = {
    expectedRevision: 1,
    expectedDigest: head.digest,
    proposal: {
      $schema: schema,
      format: "lum-change-proposal",
      version: 1,
      projectKey: key,
      expectedRevision: 8,
      verificationRequired: true,
      instruction: "Correct a synthetic name",
      unresolvedFacts: [],
      operations: [
        {
          op: "replace",
          collection: "entities",
          record: {
            ...structuredClone(alice),
            name: "Alice corrected",
          },
        },
      ],
    },
  };
  return {
    repo,
    api,
    body,
    doc,
    advance: (ms) => {
      now += ms;
    },
  };
}

async function rejectsCode(work, status, code) {
  await assert.rejects(work, (error) => error?.status === status && error?.code === code);
}

test("base binds separate hosted and interchange revisions without returning document", async () => {
  const { api, body } = await setup();
  const base = await api.base(key, agent);
  assert.deepEqual(base, {
    projectKey: key,
    revision: 1,
    digest: body.expectedDigest,
    interchangeRevision: 8,
  });
  await rejectsCode(() => api.base("other", agent), 403, "forbidden");
});

test("valid preview is non-mutating and owner approval recomputes identical candidate and CAS", async () => {
  const { api, repo, body, doc, advance } = await setup();
  const preview = await api.validate(key, body, agent);
  assert.equal(preview.valid, true);
  assert.equal(preview.verificationRequired, true);
  assert.equal(preview.revision, 1);
  assert.equal(preview.interchangeRevision, 8);
  assert.equal(preview.candidateInterchangeRevision, 9);
  assert.match(preview.proposalDigest, /^[a-f0-9]{64}$/);
  assert.match(preview.candidateDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    preview.operations.map(({ op, collection, id, changedFields }) => ({
      op,
      collection,
      id,
      changedFields,
    })),
    [{ op: "replace", collection: "entities", id: "alice", changedFields: ["name"] }],
  );
  assert.equal("document" in preview, false);
  assert.doesNotMatch(JSON.stringify(preview), /private-fake-note/);
  assert.deepEqual(await repo.loadSnapshot(key, 1), {
    projectKey: key,
    revision: 1,
    digest: body.expectedDigest,
    savedAt: date,
    document: doc,
  });
  const approvalBody = { ...body, approvalReceipt: preview.approvalReceipt, approve: true };
  await rejectsCode(() => api.approve(key, approvalBody, agent), 403, "forbidden");
  await rejectsCode(() => api.approve(key, approvalBody, admin), 403, "owner_approval_required");
  advance(1000);
  const approval = await api.approve(key, approvalBody, owner);
  assert.equal(approval.revision, 2);
  assert.equal(approval.interchangeRevision, 9);
  assert.equal(approval.digest, preview.candidateDigest);
  assert.equal(approval.proposalDigest, preview.proposalDigest);
  assert.equal("document" in approval, false);
  const next = await repo.loadSnapshot(key, 2);
  assert.deepEqual(next.document.project.entities[0], body.proposal.operations[0].record);
  assert.deepEqual(next.document.project.entities[1], bob);
  assert.deepEqual(next.document.project.sources, doc.project.sources);
  assert.equal(next.document.savedAt, date); // fixed validation time, exact candidate digest.
  assert.notEqual(next.savedAt, date); // actual hosted commit time.
  assert.equal((await repo.loadHead(key)).revision, 2);
  await rejectsCode(() => api.approve(key, approvalBody, owner), 409, "revision_conflict");
});

test("receipt binds exact proposal, candidate, base, approval intent and clock", async () => {
  const { api, body, advance, repo } = await setup();
  const preview = await api.validate(key, body, agent);
  const approval = { ...body, approvalReceipt: preview.approvalReceipt, approve: true };
  await rejectsCode(
    () => api.approve(key, { ...approval, approve: false }, owner),
    400,
    "explicit_approval_required",
  );
  await rejectsCode(
    () => api.approve(key, { ...approval, approvalReceipt: preview.approvalReceipt + "x" }, owner),
    400,
    "invalid_approval_receipt",
  );
  const changed = structuredClone(approval);
  changed.proposal.operations[0].record.name = "Different change";
  await rejectsCode(() => api.approve(key, changed, owner), 409, "proposal_digest_conflict");
  advance(11 * 60_000);
  await rejectsCode(() => api.approve(key, approval, owner), 409, "approval_receipt_expired");
  assert.equal((await repo.loadHead(key)).revision, 1);
});

test("stale hosted digest/revision and stale interchange revision fail closed", async () => {
  const { api, body } = await setup();
  await rejectsCode(
    () => api.validate(key, { ...body, expectedRevision: 0 }, agent),
    409,
    "revision_conflict",
  );
  await rejectsCode(
    () => api.validate(key, { ...body, expectedDigest: "b".repeat(64) }, agent),
    409,
    "revision_conflict",
  );
  const stale = structuredClone(body);
  stale.proposal.expectedRevision = 1;
  await rejectsCode(() => api.validate(key, stale, agent), 409, "stale_interchange_revision");
  stale.proposal.projectKey = "other-project";
  await rejectsCode(() => api.validate(key, stale, agent), 422, "project_key_mismatch");
});

test("existing canonical proposal validator rejects dangling references and false verification", async () => {
  const { api, body, repo } = await setup();
  const invalid = structuredClone(body);
  invalid.proposal.operations = [{ op: "delete", collection: "entities", id: "bob" }];
  const reviewed = await api.validate(key, invalid, agent);
  assert.equal(reviewed.valid, false);
  assert.ok(reviewed.diagnostics.some((item) => item.code === "record-still-referenced"));
  assert.equal("approvalReceipt" in reviewed, false);
  assert.doesNotMatch(JSON.stringify(reviewed), /private-fake-note|is still referenced/);
  const requiresFalse = structuredClone(body);
  requiresFalse.proposal.verificationRequired = false;
  const rejected = await api.validate(key, requiresFalse, agent);
  assert.equal(rejected.valid, false);
  assert.ok(rejected.diagnostics.some((item) => item.code === "verification-required"));
  assert.equal((await repo.loadHead(key)).revision, 1);
});

test("hosted delta preflight rejects excess operation count, duplicate targets, payload fields, bytes", async () => {
  const { api, body } = await setup();
  const tooMany = structuredClone(body);
  tooMany.proposal.operations = Array.from({ length: 33 }, (_, i) => ({
    op: "create",
    collection: "entities",
    record: { ...bob, id: "new-" + i },
  }));
  await rejectsCode(() => api.validate(key, tooMany, agent), 413, "proposal_too_many_operations");
  const duplicate = structuredClone(body);
  duplicate.proposal.operations.push(duplicate.proposal.operations[0]);
  await rejectsCode(() => api.validate(key, duplicate, agent), 422, "duplicate_proposal_target");
  await rejectsCode(
    () => api.validate(key, { ...body, document: {} }, agent),
    400,
    "invalid_proposal_request",
  );
  const large = structuredClone(body);
  large.proposal.instruction = "x".repeat(PROPOSAL_BYTES + 1);
  await rejectsCode(() => api.validate(key, large, agent), 413, "proposal_too_large");
});

test("different valid owner approvals race through the existing atomic revision CAS", async () => {
  const { api, body, repo } = await setup();
  const other = structuredClone(body);
  other.proposal.operations[0].record.name = "Different correction";
  const firstPreview = await api.validate(key, body, agent);
  const secondPreview = await api.validate(key, other, agent);
  const settled = await Promise.allSettled([
    api.approve(
      key,
      { ...body, approve: true, approvalReceipt: firstPreview.approvalReceipt },
      owner,
    ),
    api.approve(
      key,
      { ...other, approve: true, approvalReceipt: secondPreview.approvalReceipt },
      owner,
    ),
  ]);
  assert.equal(settled.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(
    settled.filter((item) => item.status === "rejected" && item.reason?.status === 409).length,
    1,
  );
  assert.equal((await repo.loadHead(key)).revision, 2);
});

test("owner grant is rechecked after candidate work immediately before save", async () => {
  let checks = 0;
  const { api, body, repo } = await setup({
    authorize: async (principal, _projectKey, action) => {
      if (action === "write") {
        checks += 1;
        if (checks > 1) return { role: "admin" };
      }
      return { role: principal === owner ? "owner" : "service" };
    },
  });
  const preview = await api.validate(key, body, agent);
  await rejectsCode(
    () =>
      api.approve(key, { ...body, approve: true, approvalReceipt: preview.approvalReceipt }, owner),
    403,
    "owner_approval_required",
  );
  assert.equal(checks, 2);
  assert.equal((await repo.loadHead(key)).revision, 1);
});

test("a proposal cannot silently alter untouched raw records during canonical normalization", async () => {
  // Strict validator accepts this source name with leading/trailing whitespace but canonical serialization trims it.
  const doc = projectDoc();
  doc.project.sources[0].title = "  Synthetic only  ";
  assert.ok(validateProjectInterchange(JSON.stringify(doc)).valid);
  const { api, body, repo } = await setup({ doc });
  const preview = await api.validate(key, body, agent);
  assert.equal(preview.valid, false);
  assert.ok(preview.diagnostics.some((item) => item.code === "untargeted_canonical_change"));
  assert.equal("approvalReceipt" in preview, false);
  assert.equal((await repo.loadHead(key)).revision, 1);
});

test("standard composer parity remains server-side and no arbitrary operation executes", async () => {
  const { api, body, doc } = await setup();
  const invalid = structuredClone(body);
  invalid.proposal.operations = [
    {
      op: "replace",
      collection: "relationships",
      record: doc.project.relationships[0],
      composerSentence: "Bob meets Alice",
    },
  ];
  const review = await api.validate(key, invalid, agent);
  assert.equal(review.valid, false);
  assert.ok(review.diagnostics.some((item) => item.code.startsWith("composer-")));
  const arbitrary = structuredClone(body);
  arbitrary.proposal.operations = [{ op: "query", collection: "entities", text: "DELETE *" }];
  const rejected = await api.validate(key, arbitrary, agent);
  assert.equal(rejected.valid, false);
  assert.ok(rejected.diagnostics.some((item) => item.code === "invalid-operation"));
});

test("supports the existing typed create/delete contract and leaves receipt on restart unusable", async () => {
  const { api, body, repo } = await setup();
  const changed = structuredClone(body);
  changed.proposal.operations = [
    {
      op: "create",
      collection: "sources",
      record: { id: "source-new", kind: "document", title: "Synthetic only", attributes: {} },
    },
    { op: "delete", collection: "sources", id: "source-1" },
  ];
  const preview = await api.validate(key, changed, agent);
  assert.equal(preview.valid, true);
  assert.equal(preview.operations[0].beforeDigest, null);
  assert.equal(preview.operations[1].afterDigest, null);
  const approval = { ...changed, approve: true, approvalReceipt: preview.approvalReceipt };
  const restarted = createProposalService({
    repository: repo,
    authorize: async () => ({ role: "owner" }),
    now: () => date,
  });
  await rejectsCode(() => restarted.approve(key, approval, owner), 400, "invalid_approval_receipt");
  await api.approve(key, approval, owner);
  assert.deepEqual((await repo.loadSnapshot(key, 2)).document.project.sources, [
    changed.proposal.operations[0].record,
  ]);
});

test("HTTP proposal routes authorize before buffering and return compact no-store envelopes", async (t) => {
  const { repo, body } = await setup();
  const server = createServer(
    createHandler({
      repository: repo,
      now: () => date,
      authenticate: async (authorization) => {
        if (!authorization)
          throw Object.assign(new Error("not authenticated"), {
            status: 401,
            code: "unauthenticated",
          });
        return authorization.slice(7);
      },
      authorize: async (subject, projectKey, action) => {
        if (
          projectKey !== key ||
          !["owner", "agent", "admin", "reader"].includes(subject) ||
          (subject === "reader" && action !== "read") ||
          (subject === "agent" && action === "write")
        ) {
          throw Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
        }
        return { role: subject === "agent" ? "service" : subject };
      },
    }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1/projects/${key}/proposal/`;
  async function request(route, method, data, subject = "agent") {
    const response = await fetch(baseUrl + route, {
      method,
      headers: {
        ...(subject ? { authorization: `Bearer ${subject}` } : {}),
        ...(data !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
    return {
      status: response.status,
      body: await response.json(),
      cache: response.headers.get("cache-control"),
    };
  }
  assert.equal((await request("base", "GET", undefined, "")).status, 401);
  assert.equal((await request("base", "POST", {})).status, 405);
  const base = await request("base", "GET");
  assert.equal(base.status, 200);
  assert.equal(base.body.interchangeRevision, 8);
  assert.equal(base.cache, "no-store");
  assert.equal((await request("base", "GET", undefined, "reader")).status, 200);
  assert.equal((await request("validate", "POST", body, "reader")).status, 403);
  const invalid = structuredClone(body);
  invalid.proposal.operations = [{ op: "delete", collection: "entities", id: "bob" }];
  assert.equal((await request("validate", "POST", invalid)).status, 422);
  const preview = await request("validate", "POST", body);
  assert.equal(preview.status, 200);
  assert.equal("document" in preview.body, false);
  assert.equal(preview.cache, "no-store");
  const approvalBody = { ...body, approvalReceipt: preview.body.approvalReceipt, approve: true };
  assert.equal((await request("approve", "POST", approvalBody)).status, 403);
  assert.equal((await request("approve", "POST", approvalBody, "admin")).status, 403);
  const approved = await request("approve", "POST", approvalBody, "owner");
  assert.equal(approved.status, 200);
  assert.equal(approved.body.revision, 2);
  assert.equal("document" in approved.body, false);
  assert.equal(approved.cache, "no-store");
});

test("ordinary read-only agents cannot preview or probe diagnostics through typed proposals", async () => {
  const { api, body, repo } = await setup();
  assert.equal((await api.base(key, reader)).revision, 1);
  await rejectsCode(() => api.validate(key, body, reader), 403, "forbidden");
  const invalid = structuredClone(body);
  invalid.proposal.operations = [{ op: "delete", collection: "entities", id: "bob" }];
  await rejectsCode(() => api.validate(key, invalid, reader), 403, "forbidden");
  assert.equal((await repo.loadHead(key)).revision, 1);
});
