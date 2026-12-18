import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCli } from "./lum-proposal.mjs";

const key = "synthetic-project";
const digest = "a".repeat(64);
const env = { LUM_API_URL: "https://lum.example.test", LUM_ACCESS_TOKEN: "synthetic-token" };
const base = { projectKey: key, revision: 3, digest, interchangeRevision: 8 };
const proposal = {
  $schema: "https://xtreemze.github.io/timeline/schemas/lum-change-proposal-v1.schema.json",
  format: "lum-change-proposal",
  version: 1,
  projectKey: key,
  expectedRevision: 8,
  verificationRequired: true,
  instruction: "Create fictional source",
  unresolvedFacts: [],
  operations: [
    {
      op: "create",
      collection: "sources",
      record: { id: "fake-source", kind: "document", title: "Synthetic only", attributes: {} },
    },
  ],
};
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sorted(value[k])]),
    );
  return value;
}
const preview = {
  ...base,
  valid: true,
  verificationRequired: true,
  proposalDigest: createHash("sha256")
    .update(JSON.stringify(sorted(proposal)))
    .digest("hex"),
  candidateDigest: "b".repeat(64),
  candidateInterchangeRevision: 9,
  operations: [
    {
      op: "create",
      collection: "sources",
      id: "fake-source",
      beforeDigest: null,
      afterDigest: "c".repeat(64),
      changedFields: ["id", "kind", "title", "attributes"],
    },
  ],
  receiptExpiresAt: "2026-12-18T12:10:00.000Z",
  approvalReceipt: "fake-receipt." + "d".repeat(64),
};
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "lum-proposal-cli-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "change.lum-proposal.json");
  const receiptFile = join(dir, "receipt.json");
  await writeFile(file, JSON.stringify(proposal));
  const args = ["--project", key, "preview", "--revision", "3", "--digest", digest, "--file", file];
  return { file, receiptFile, args };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
async function call(args, fetchImpl, options = {}) {
  let out = "",
    error = "";
  const code = await runCli(args, {
    env,
    fetchImpl,
    stdout: {
      write: (chunk) => {
        out += chunk;
      },
    },
    stderr: {
      write: (chunk) => {
        error += chunk;
      },
    },
    ...options,
  });
  return { code, out, error };
}

test("base uses only GET on fixed route and prints compact validated envelope", async () => {
  const result = await call(["--project", key, "base"], async (url, init) => {
    assert.equal(
      String(url),
      "https://lum.example.test/v1/projects/synthetic-project/proposal/base",
    );
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer synthetic-token");
    assert.equal(init.body, undefined);
    return json(base);
  });
  assert.equal(result.code, 0, result.error);
  assert.deepEqual(JSON.parse(result.out), base);
});

test("preview sends only typed bounded delta, checks and hides receipt, optionally stores it privately", async (t) => {
  const { args, receiptFile } = await setup(t);
  const result = await call([...args, "--receipt-file", receiptFile], async (url, init) => {
    assert.equal(
      String(url),
      "https://lum.example.test/v1/projects/synthetic-project/proposal/validate",
    );
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), {
      expectedRevision: 3,
      expectedDigest: digest,
      proposal,
    });
    return json(preview);
  });
  assert.equal(result.code, 0, result.error);
  assert.equal(JSON.parse(result.out).candidateDigest, preview.candidateDigest);
  assert.doesNotMatch(result.out, /fake-receipt|synthetic-token/);
  const stored = JSON.parse(await readFile(receiptFile, "utf8"));
  assert.equal(stored.approvalReceipt, preview.approvalReceipt);
  assert.equal(stored.proposalDigest, preview.proposalDigest);
  if (process.platform !== "win32") assert.equal((await stat(receiptFile)).mode & 0o777, 0o600);
  const again = await call([...args, "--receipt-file", receiptFile], async () => json(preview));
  assert.notEqual(again.code, 0);
  assert.equal(
    JSON.parse(await readFile(receiptFile, "utf8")).approvalReceipt,
    preview.approvalReceipt,
  );
});

test("valid diagnostic response prints codes and exits nonzero; arbitrary error body is redacted", async (t) => {
  const { args } = await setup(t);
  const rejected = await call(args, async () =>
    json(
      {
        ...base,
        valid: false,
        verificationRequired: true,
        diagnostics: [{ severity: "error", code: "invalid-operation", path: "/operations/0/op" }],
      },
      422,
    ),
  );
  assert.equal(rejected.code, 2);
  assert.equal(JSON.parse(rejected.out).diagnostics[0].code, "invalid-operation");
  assert.doesNotMatch(rejected.out, /receipt/);
  const arbitrary = await call(args, async () => json({ text: "private raw record" }, 403));
  assert.notEqual(arbitrary.code, 0);
  assert.doesNotMatch(arbitrary.error, /private raw record|synthetic-token/);
  assert.equal(arbitrary.out, "");
});

test("rejects approve, untrusted origin, mismatched key, oversized proposal and raw responses", async (t) => {
  const { args, file } = await setup(t);
  const never = async () => {
    assert.fail("network must not be used");
  };
  for (const invalid of [
    ["--project", key, "approve"],
    ["--project", "x/y", "base"],
    ["--project", key, "base", "--token", "private-arg"],
  ]) {
    const result = await call(invalid, never);
    assert.notEqual(result.code, 0);
    assert.doesNotMatch(result.error, /private-arg/);
  }
  assert.notEqual(
    (
      await call(["--project", key, "base"], never, {
        env: { ...env, LUM_API_URL: "http://host.local" },
      })
    ).code,
    0,
  );
  const wrongDigest = await call(args, async () =>
    json({ ...preview, proposalDigest: "e".repeat(64) }),
  );
  assert.notEqual(wrongDigest.code, 0);
  assert.equal(wrongDigest.out, "");
  const raw = await call(args, async () =>
    json({ ...preview, document: { private: "raw secret" } }),
  );
  assert.notEqual(raw.code, 0);
  assert.equal(raw.out, "");
  await writeFile(file, "x".repeat(65_000));
  assert.notEqual((await call(args, never)).code, 0);
});

test("stdin token supported; byte-limited response rejects oversize without truncation", async () => {
  const stdin = {
    async *[Symbol.asyncIterator]() {
      yield Buffer.from("piped-token\n");
    },
  };
  const result = await call(
    ["--project", key, "base", "--token-stdin"],
    async (_url, init) => {
      assert.equal(init.headers.authorization, "Bearer piped-token");
      return json(base);
    },
    { env: { ...env, LUM_ACCESS_TOKEN: "" }, stdin },
  );
  assert.equal(result.code, 0);
  const oversized = await call(
    ["--project", key, "base", "--max-bytes", "512"],
    async () => new Response("x".repeat(1024)),
  );
  assert.notEqual(oversized.code, 0);
  assert.match(oversized.error, /budget/i);
  assert.equal(oversized.out, "");
});
