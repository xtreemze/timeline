import { constants, createPublicKey, verify } from "node:crypto";

// Only this adapter creates authenticated principals; never reconstruct one from an HTTP body.
const principals = new WeakMap();
const ERROR_STATUS = Object.freeze({
  unauthorized: 401,
  forbidden: 403,
  authentication_unavailable: 503,
});
const ACTIONS = Object.freeze(["read", "write", "review", "manage", "export"]);
const ALL_ACTIONS = Object.freeze([...ACTIONS, "task-read"]);
const ROLE_ACTIONS = Object.freeze({
  owner: ACTIONS,
  admin: ACTIONS,
  investigator: Object.freeze(["read", "write", "export"]),
  reviewer: Object.freeze(["read", "review"]),
  reader: Object.freeze(["read"]),
  exporter: Object.freeze(["export"]),
  service: Object.freeze([]),
  task: Object.freeze(["task-read"]),
});
const MAX_JWT_LENGTH = 16_384;
const MAX_JWKS_BYTES = 128 * 1024;
const MAX_JWKS_KEYS = 32;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;
const utf8 = new TextDecoder("utf-8", { fatal: true });

export class AuthError extends Error {
  constructor(code) {
    if (!Object.hasOwn(ERROR_STATUS, code))
      throw new TypeError("Unknown authentication error code");
    super(code);
    this.name = "AuthError";
    this.code = code;
    this.status = ERROR_STATUS[code];
  }
}

const unauthorized = () => new AuthError("unauthorized");
const forbidden = () => new AuthError("forbidden");
const unavailable = () => new AuthError("authentication_unavailable");

/** A safe HTTP envelope; never expose tokens, JWKS failures, subjects, or provider error messages. */
export function authErrorResponse(error) {
  const known = error instanceof AuthError;
  const status = known ? ERROR_STATUS[error.code] : 500;
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(status === 401 ? { "www-authenticate": 'Bearer realm="lum"' } : {}),
    },
    body: { error: known ? error.code : "internal_error" },
  };
}

function nonempty(value, maxLength) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function numericDate(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
const EXPORT_TTL_SECONDS = 24 * 60 * 60;

export function normalizeExportScope(scope, nowSeconds = Date.now() / 1000) {
  if (
    !record(scope) ||
    Object.keys(scope).length !== 4 ||
    !["revision", "digest", "clientId", "expiresAt"].every((key) => Object.hasOwn(scope, key)) ||
    !Number.isSafeInteger(scope.revision) ||
    scope.revision < 1 ||
    typeof scope.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(scope.digest) ||
    !nonempty(scope.clientId, 128) ||
    !numericDate(scope.expiresAt) ||
    scope.expiresAt <= nowSeconds ||
    scope.expiresAt > nowSeconds + EXPORT_TTL_SECONDS
  )
    throw forbidden();
  return Object.freeze({
    clientId: scope.clientId,
    digest: scope.digest,
    expiresAt: scope.expiresAt,
    revision: scope.revision,
  });
}
function httpsUrl(value, label) {
  if (!nonempty(value, 2048)) throw new TypeError(`Invalid ${label}`);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new TypeError(`${label} must be a pinned HTTPS URL without user info, query or fragment`);
  }
  return value;
}
function boundedInteger(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new TypeError(`Invalid ${label}`);
  return value;
}
function bytes(segment, maxBytes) {
  if (
    typeof segment !== "string" ||
    !BASE64URL.test(segment) ||
    segment.length > Math.ceil((maxBytes * 4) / 3)
  )
    throw unauthorized();
  const buffer = Buffer.from(segment, "base64url");
  if (!buffer.length || buffer.length > maxBytes || buffer.toString("base64url") !== segment)
    throw unauthorized();
  return buffer;
}
function decodeObject(segment, maxBytes) {
  try {
    const parsed = JSON.parse(utf8.decode(bytes(segment, maxBytes)));
    if (!record(parsed)) throw unauthorized();
    return parsed;
  } catch {
    throw unauthorized();
  }
}
function parseToken(authorization) {
  if (typeof authorization !== "string" || authorization.length > MAX_JWT_LENGTH)
    throw unauthorized();
  const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorization);
  if (!bearer) throw unauthorized();
  const [encodedHeader, encodedPayload, encodedSignature] = bearer[1].split(".");
  const header = decodeObject(encodedHeader, 2048);
  if (
    header.alg !== "RS256" ||
    !["JWT", "at+jwt"].includes(header.typ) ||
    !nonempty(header.kid, 256)
  )
    throw unauthorized();
  // Keys originate only from the administrator-pinned JWKS endpoint; never follow JWT key hints.
  for (const key of ["jku", "jwk", "x5u", "x5c", "crit", "b64"])
    if (Object.hasOwn(header, key)) throw unauthorized();
  return {
    header,
    claims: decodeObject(encodedPayload, 12_288),
    signature: bytes(encodedSignature, 1024),
    signedData: Buffer.from(`${encodedHeader}.${encodedPayload}`, "ascii"),
  };
}
function assertClaims(claims, issuer, audience, nowSeconds) {
  const audiences = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
  if (
    claims.iss !== issuer ||
    claims.typ !== "Bearer" ||
    !nonempty(claims.sub, 256) ||
    !Array.isArray(audiences) ||
    audiences.length === 0 ||
    !audiences.every((entry) => nonempty(entry, 256)) ||
    !audiences.includes(audience) ||
    !numericDate(claims.iat) ||
    claims.iat > nowSeconds + 5 ||
    !numericDate(claims.exp) ||
    claims.exp <= claims.iat ||
    claims.exp <= nowSeconds ||
    (Object.hasOwn(claims, "nbf") &&
      (!numericDate(claims.nbf) || claims.nbf > nowSeconds || claims.nbf >= claims.exp))
  )
    throw unauthorized();
}

async function boundedJwks(response) {
  // Do not call response.json(): remote body size must be bounded before buffering.
  if (!response.ok || !response.body) throw unavailable();
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_JWKS_BYTES))
    throw unavailable();
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_JWKS_BYTES) {
        void reader.cancel().catch(() => {});
        throw unavailable();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(utf8.decode(Buffer.concat(chunks, length)));
}

function rsaVerificationKeys(jwks) {
  if (!record(jwks) || !Array.isArray(jwks.keys) || jwks.keys.length > MAX_JWKS_KEYS)
    throw unavailable();
  const result = new Map();
  for (const key of jwks.keys) {
    if (
      !record(key) ||
      key.kty !== "RSA" ||
      key.alg !== "RS256" ||
      (key.use !== undefined && key.use !== "sig") ||
      (key.key_ops !== undefined &&
        (!Array.isArray(key.key_ops) || !key.key_ops.includes("verify")))
    )
      continue;
    if (!nonempty(key.kid, 256) || result.has(key.kid)) throw unavailable();
    // Import only public RSA components. Check canonical encoding and strength before accepting.
    const modulus = bytes(key.n, 1024);
    if (modulus.length < 256) throw unavailable();
    bytes(key.e, 8);
    const publicKey = createPublicKey({ format: "jwk", key: { kty: "RSA", n: key.n, e: key.e } });
    const bits = publicKey.asymmetricKeyDetails?.modulusLength;
    if (
      publicKey.asymmetricKeyType !== "rsa" ||
      !Number.isInteger(bits) ||
      bits < 2048 ||
      bits > 8192
    )
      throw unavailable();
    result.set(key.kid, publicKey);
  }
  if (result.size === 0) throw unavailable();
  return result;
}

/**
 * Construct a Keycloak-specific RS256 access-token authenticator. Configuration is trusted
 * application configuration, never a request parameter. `now` is milliseconds since epoch.
 * Returns `authenticate(Authorization)`; a successful principal expires at Unix seconds.
 */
export function createAuthenticator({
  issuer,
  audience,
  jwksUri,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  cacheTtlMs = 60_000,
  refreshCooldownMs = Math.min(5000, cacheTtlMs),
  timeoutMs = 5000,
} = {}) {
  httpsUrl(issuer, "issuer");
  if (issuer.endsWith("/"))
    throw new TypeError("Issuer must match Keycloak without a trailing slash");
  if (!nonempty(audience, 256)) throw new TypeError("Invalid audience");
  const jwks = httpsUrl(jwksUri ?? `${issuer}/protocol/openid-connect/certs`, "JWKS URI");
  if (typeof fetchImpl !== "function" || typeof now !== "function")
    throw new TypeError("Invalid authenticator dependencies");
  boundedInteger(cacheTtlMs, 1000, 300_000, "cache TTL");
  boundedInteger(refreshCooldownMs, 1000, cacheTtlMs, "refresh cooldown");
  boundedInteger(timeoutMs, 100, 30_000, "JWKS timeout");
  let keys = new Map();
  let expiresAt = 0;
  let lastAttempt = -Infinity;
  let pending;

  function refresh() {
    if (pending) return pending;
    lastAttempt = now();
    const request = (async () => {
      try {
        const response = await fetchImpl(jwks, {
          method: "GET",
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        keys = rsaVerificationKeys(await boundedJwks(response));
        expiresAt = now() + cacheTtlMs;
      } catch {
        throw unavailable();
      }
    })();
    pending = request;
    void request
      .finally(() => {
        pending = undefined;
      })
      .catch(() => {});
    return request;
  }

  async function keyFor(kid) {
    const currentTime = now();
    if (currentTime < expiresAt && keys.has(kid)) return keys.get(kid);
    if (pending) await pending;
    else if (currentTime - lastAttempt >= refreshCooldownMs) await refresh();
    // Never use a key from an expired cache, including on an unavailable endpoint.
    if (now() >= expiresAt) throw unavailable();
    const key = keys.get(kid);
    if (!key) throw unauthorized();
    return key;
  }

  return async function authenticate(authorization) {
    const { header, claims, signature, signedData } = parseToken(authorization);
    // Shape/claim preflight avoids network access for obviously unusable untrusted tokens.
    assertClaims(claims, issuer, audience, now() / 1000);
    const key = await keyFor(header.kid);
    let valid = false;
    try {
      valid = verify(
        "RSA-SHA256",
        signedData,
        { key, padding: constants.RSA_PKCS1_PADDING },
        signature,
      );
    } catch {
      throw unauthorized();
    }
    if (!valid) throw unauthorized();
    // Check again after signature verification and any network delay.
    assertClaims(claims, issuer, audience, now() / 1000);
    const principal = Object.freeze({
      issuer,
      subject: claims.sub,
      expiresAt: claims.exp,
      ...(nonempty(claims.azp, 128) ? { clientId: claims.azp } : {}),
    });
    principals.set(principal, now);
    return principal;
  };
}

/**
 * The service must supply a trusted, current grant for this exact issuer/subject/project tuple.
 * Revoked or inactive memberships must resolve to null; provider role claims are not grants.
 */
export async function authorizeProject(principal, projectKey, action, resolveGrant) {
  const now = principals.get(principal);
  if (!now || principal.expiresAt <= now() / 1000) throw unauthorized();
  if (
    !nonempty(projectKey, 256) ||
    projectKey.includes("/") ||
    projectKey.includes("\\") ||
    !ALL_ACTIONS.includes(action)
  )
    throw forbidden();
  if (typeof resolveGrant !== "function") throw unavailable();
  let grant;
  try {
    grant = await resolveGrant(
      Object.freeze({ issuer: principal.issuer, subject: principal.subject, projectKey }),
    );
  } catch {
    throw unavailable();
  }
  if (principal.expiresAt <= now() / 1000) throw unauthorized();
  if (!record(grant) || typeof grant.role !== "string" || !Object.hasOwn(ROLE_ACTIONS, grant.role))
    throw forbidden();
  for (const [field, expected] of [
    ["issuer", principal.issuer],
    ["subject", principal.subject],
    ["projectKey", projectKey],
  ]) {
    if (Object.hasOwn(grant, field) && grant[field] !== expected) throw forbidden();
  }
  if (
    grant.actions !== undefined &&
    (!Array.isArray(grant.actions) || !grant.actions.every((item) => ACTIONS.includes(item)))
  )
    throw forbidden();
  const base = grant.role === "service" ? ACTIONS : ROLE_ACTIONS[grant.role];
  const scopes = grant.actions ?? (grant.role === "service" ? [] : base);
  const granted = base.filter((item) => scopes.includes(item));
  if (!granted.includes(action)) throw forbidden();
  const exportScope =
    grant.role === "exporter" ? normalizeExportScope(grant.exportScope, now() / 1000) : null;
  if (exportScope && exportScope.clientId !== principal.clientId) throw forbidden();
  return Object.freeze({
    ...(exportScope ? { exportScope } : {}),
    projectKey,
    role: grant.role,
    actions: Object.freeze(granted),
    ...(grant.role === "task" ? { taskScope: structuredClone(grant.taskScope) } : {}),
  });
}
