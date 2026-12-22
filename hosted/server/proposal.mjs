import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { applyLumChangeProposal } from "../../scripts/lib/lum-agent-proposal.mjs";
import {
  buildProjection,
  COLLECTIONS,
  canonicalJson,
  documentDigest,
  HttpError,
} from "./service.mjs";

// A transport cap, not an alternative Lūm change proposal schema.
export const PROPOSAL_BYTES = 64 * 1024;
const MAX_OPERATIONS = 32;
const MAX_PREVIEW_BYTES = PROPOSAL_BYTES - 4096;
const RECEIPT_TTL_MS = 10 * 60_000;
const SHA256 = /^[a-f0-9]{64}$/;
const WRAPPER_FIELDS = ["expectedRevision", "expectedDigest", "proposal"];
const APPROVAL_FIELDS = [...WRAPPER_FIELDS, "approvalReceipt", "approve"];

function fail(status, code) {
  throw new HttpError(status, code);
}
function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function digest(value) {
  return typeof value === "string" && value.length === 64 && SHA256.test(value);
}
function validRevision(value) {
  return Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
}
function target(operation) {
  const id = operation.op === "delete" ? operation.id : operation.record?.id;
  return typeof operation.collection === "string" && typeof id === "string"
    ? JSON.stringify([operation.collection, id])
    : null;
}

function request(body, approval = false) {
  const fields = approval ? APPROVAL_FIELDS : WRAPPER_FIELDS;
  if (
    !object(body) ||
    Object.keys(body).some((key) => !fields.includes(key)) ||
    !validRevision(body.expectedRevision) ||
    !digest(body.expectedDigest) ||
    !object(body.proposal)
  ) {
    fail(400, "invalid_proposal_request");
  }
  if (approval && body.approve !== true) fail(400, "explicit_approval_required");
  if (Buffer.byteLength(canonicalJson(body)) > (approval ? PROPOSAL_BYTES : MAX_PREVIEW_BYTES))
    fail(413, "proposal_too_large");
  const operations = body.proposal.operations;
  if (Array.isArray(operations)) {
    if (operations.length > MAX_OPERATIONS) fail(413, "proposal_too_many_operations");
    // Disallow sequential operations for one record in a hosted batch. Review the net typed
    // change instead, with one operation per stable record, and retain the standard validator.
    const targets = new Set();
    for (const operation of operations) {
      if (!object(operation)) continue;
      const id = operation.op === "delete" ? operation.id : operation.record?.id;
      if (typeof id === "string" && Buffer.byteLength(id) > 512)
        fail(422, "proposal_target_too_large");
      const key = target(operation);
      if (key === null) continue;
      if (targets.has(key)) fail(422, "duplicate_proposal_target");
      targets.add(key);
    }
  }
}

function sameRecord(a, b) {
  return a === undefined
    ? b === undefined
    : b !== undefined && canonicalJson(a) === canonicalJson(b);
}

function collectionsPreserved(sourceDocument, candidateDocument, operations) {
  const targeted = new Set(operations.map(target));
  const excludedEnvelopeFields = new Set(["revision", "savedAt", "project"]);
  const exclude = (obj, excluded) =>
    Object.fromEntries(Object.entries(obj).filter(([field]) => !excluded.has(field)));
  if (
    !sameRecord(
      exclude(sourceDocument, excludedEnvelopeFields),
      exclude(candidateDocument, excludedEnvelopeFields),
    ) ||
    !sameRecord(
      exclude(sourceDocument.project, new Set(COLLECTIONS)),
      exclude(candidateDocument.project, new Set(COLLECTIONS)),
    )
  )
    return false;
  const untouched = (doc, collection) =>
    (doc.project[collection] ?? []).filter(
      (row) => !targeted.has(JSON.stringify([collection, row.id])),
    );
  // Do not silently normalize, drop, re-order or expand records outside the approved operations.
  // Optional absent/empty canonical collections are equivalent only when no records are present.
  return COLLECTIONS.every((collection) =>
    sameRecord(untouched(sourceDocument, collection), untouched(candidateDocument, collection)),
  );
}

function previewOperations(before, after, operations) {
  return operations.map((operation) => {
    const { collection, op } = operation;
    const id = op === "delete" ? operation.id : operation.record.id;
    const previous = before.project[collection]?.find((row) => row.id === id);
    const next = after.project[collection]?.find((row) => row.id === id);
    const fields = [
      ...new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})]),
    ].sort();
    return {
      op,
      collection,
      id,
      beforeDigest: previous ? documentDigest(previous) : null,
      afterDigest: next ? documentDigest(next) : null,
      changedFields: fields.filter((field) => !sameRecord(previous?.[field], next?.[field])),
    };
  });
}

// Never return canonical validation messages: these may contain private source text or identifiers
// not supplied by an authorized review-granted proposer. Restrict paths to proposal-owned positions.
function safeDiagnostics(diagnostics) {
  return diagnostics.slice(0, 30).map((finding) => {
    const code =
      typeof finding.code === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(finding.code)
        ? finding.code
        : "invalid_proposal";
    const path =
      typeof finding.path === "string" &&
      (/^\/operations\/\d+(?:\/(?:op|collection|id|record|composerSentence|sourceRefs))?$/.test(
        finding.path,
      ) ||
        [
          "/expectedRevision",
          "/verificationRequired",
          "/projectKey",
          "/format",
          "/version",
          "/$schema",
          "/operations",
        ].includes(finding.path))
        ? finding.path
        : undefined;
    return { severity: "error", code, ...(path ? { path } : {}) };
  });
}

function publicBase(snapshot) {
  return {
    projectKey: snapshot.projectKey,
    revision: snapshot.revision,
    digest: snapshot.digest,
    interchangeRevision: snapshot.document.revision,
  };
}

function seal(secret, data) {
  const payload = Buffer.from(canonicalJson(data)).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("hex")}`;
}

function openReceipt(secret, receipt) {
  if (typeof receipt !== "string" || receipt.length > 4096) fail(400, "invalid_approval_receipt");
  const parts = receipt.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !digest(parts[1])) {
    fail(400, "invalid_approval_receipt");
  }
  const expected = createHmac("sha256", secret).update(parts[0]).digest();
  if (!timingSafeEqual(expected, Buffer.from(parts[1], "hex")))
    fail(400, "invalid_approval_receipt");
  try {
    const data = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (
      !object(data) ||
      data.version !== 1 ||
      typeof data.projectKey !== "string" ||
      !validRevision(data.revision) ||
      !digest(data.digest) ||
      !validRevision(data.interchangeRevision) ||
      !digest(data.proposalDigest) ||
      !digest(data.candidateDigest) ||
      !Number.isSafeInteger(data.expiresAt) ||
      typeof data.savedAt !== "string" ||
      !Number.isFinite(Date.parse(data.savedAt))
    ) {
      fail(400, "invalid_approval_receipt");
    }
    return data;
  } catch {
    fail(400, "invalid_approval_receipt");
  }
}

/**
 * Read-only typed proposal evaluation and explicit owner approval. Stateless receipt
 * intentionally expires on process restart; no new DB schema or approval table.
 * The trusted authorize() must return the actual grant from authorizeProject().
 */
export function createProposalService({
  repository,
  authorize,
  publish = async (next, expected, projection, principal) =>
    repository.save(next, expected, projection, principal),
  now = () => new Date().toISOString(),
  secret = randomBytes(32),
}) {
  if (!Buffer.isBuffer(secret) || secret.length < 32)
    throw new TypeError("Invalid proposal receipt secret");
  const privateSecret = Buffer.from(secret);

  async function load(key, body) {
    const head = await repository.loadHead(key);
    if (!head) fail(404, "project_not_found");
    if (head.projectKey !== key || !validRevision(head.revision) || !digest(head.digest)) {
      fail(503, "snapshot_integrity_failure");
    }
    if (body && (head.revision !== body.expectedRevision || head.digest !== body.expectedDigest)) {
      fail(409, "revision_conflict");
    }
    const snapshot = await repository.loadSnapshot(key, head.revision);
    if (
      !snapshot ||
      snapshot.projectKey !== key ||
      snapshot.revision !== head.revision ||
      snapshot.digest !== head.digest ||
      documentDigest(snapshot.document) !== head.digest ||
      snapshot.document?.projectKey !== key ||
      !validRevision(snapshot.document.revision) ||
      snapshot.document.revision < 1
    ) {
      fail(503, "snapshot_integrity_failure");
    }
    return snapshot;
  }

  function clock() {
    const savedAt = now();
    const ms = Date.parse(savedAt);
    if (typeof savedAt !== "string" || !Number.isSafeInteger(ms))
      throw new TypeError("Invalid server clock");
    return { savedAt, ms };
  }

  function evaluate(snapshot, proposal, savedAt) {
    if (proposal.projectKey !== snapshot.projectKey) fail(422, "project_key_mismatch");
    if (
      validRevision(proposal.expectedRevision) &&
      proposal.expectedRevision !== snapshot.document.revision
    )
      fail(409, "stale_interchange_revision");
    // Existing CLI proposal implementation is the sole typed semantic mutation authority.
    // It checks both the source project and the complete generated candidate project.
    const result = applyLumChangeProposal(
      canonicalJson(proposal),
      canonicalJson(snapshot.document),
      { savedAt },
    );
    if (!result.valid) return { valid: false, diagnostics: safeDiagnostics(result.diagnostics) };
    const candidate = JSON.parse(result.candidate);
    if (
      candidate.projectKey !== snapshot.projectKey ||
      candidate.revision !== snapshot.document.revision + 1 ||
      candidate.savedAt !== savedAt ||
      !collectionsPreserved(snapshot.document, candidate, proposal.operations)
    ) {
      return {
        valid: false,
        diagnostics: [{ severity: "error", code: "untargeted_canonical_change" }],
      };
    }
    if (sameRecord(snapshot.document.project, candidate.project)) {
      return { valid: false, diagnostics: [{ severity: "error", code: "no_effective_change" }] };
    }
    return {
      valid: true,
      candidate,
      candidateDigest: documentDigest(candidate),
      operations: previewOperations(snapshot.document, candidate, proposal.operations),
    };
  }

  async function ownerGrant(principal, key) {
    const grant = await authorize(principal, key, "write");
    if (grant?.role !== "owner") fail(403, "owner_approval_required");
  }

  return {
    async base(key, principal) {
      await authorize(principal, key, "read");
      const snapshot = await load(key);
      await authorize(principal, key, "read");
      return publicBase(snapshot);
    },
    async validate(key, body, principal) {
      await authorize(principal, key, "review");
      request(body);
      const snapshot = await load(key, body);
      const { savedAt, ms } = clock();
      const evaluated = evaluate(snapshot, body.proposal, savedAt);
      // Do not return data after a grant was revoked while reading/validating.
      await authorize(principal, key, "review");
      if (!evaluated.valid) {
        return {
          ...publicBase(snapshot),
          valid: false,
          verificationRequired: true,
          diagnostics: evaluated.diagnostics,
        };
      }
      const proposalDigest = documentDigest(body.proposal);
      const receipt = {
        version: 1,
        ...publicBase(snapshot),
        proposalDigest,
        candidateDigest: evaluated.candidateDigest,
        savedAt,
        expiresAt: ms + RECEIPT_TTL_MS,
      };
      return {
        ...publicBase(snapshot),
        valid: true,
        verificationRequired: true,
        proposalDigest,
        candidateDigest: evaluated.candidateDigest,
        candidateInterchangeRevision: evaluated.candidate.revision,
        operations: evaluated.operations,
        receiptExpiresAt: new Date(receipt.expiresAt).toISOString(),
        approvalReceipt: seal(privateSecret, receipt),
      };
    },
    async approve(key, body, principal) {
      await ownerGrant(principal, key);
      request(body, true);
      const receipt = openReceipt(privateSecret, body.approvalReceipt);
      if (receipt.expiresAt <= clock().ms) fail(409, "approval_receipt_expired");
      if (
        receipt.projectKey !== key ||
        receipt.revision !== body.expectedRevision ||
        receipt.digest !== body.expectedDigest
      )
        fail(409, "revision_conflict");
      if (receipt.proposalDigest !== documentDigest(body.proposal))
        fail(409, "proposal_digest_conflict");
      const snapshot = await load(key, body);
      if (snapshot.document.revision !== receipt.interchangeRevision)
        fail(409, "stale_interchange_revision");
      const evaluated = evaluate(snapshot, body.proposal, receipt.savedAt);
      if (!evaluated.valid || evaluated.candidateDigest !== receipt.candidateDigest) {
        fail(409, "candidate_digest_conflict");
      }
      const revision = snapshot.revision + 1;
      const savedAt = clock().savedAt;
      const next = {
        projectKey: key,
        revision,
        savedAt,
        digest: evaluated.candidateDigest,
        document: evaluated.candidate,
      };
      const projection = buildProjection(key, revision, next.document);
      // Existing repository transaction provides the final revision CAS; do not write directly
      // to SurrealDB or apply a proposal against a modified/rebased source without fresh review.
      await ownerGrant(principal, key);
      if (receipt.expiresAt <= clock().ms) fail(409, "approval_receipt_expired");
      await publish(next, snapshot.revision, projection, principal, async () => {
        await ownerGrant(principal, key);
        if (receipt.expiresAt <= clock().ms) fail(409, "approval_receipt_expired");
      });
      return {
        ...publicBase(next),
        savedAt,
        proposalDigest: receipt.proposalDigest,
        approved: true,
      };
    },
  };
}
