import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  createAuthSession,
  createTransferSession,
  documentDigest,
  parseConfig,
} from "./hosted-client.mjs";

const origin = "https://lum.example.test";
const issuer = "https://identity.example.test/realms/lum";
const config = () => parseConfig({ appOrigin: origin, issuer }, origin + "/hosted/");
const key = "synthetic-project";
const doc = (rev = 1, label = "Public fixture") => ({
  projectKey: key,
  revision: rev,
  project: { entities: [{ id: "fixture-entity", label }], relationships: [], occurrences: [] },
});
const snap = async (revision, document = doc()) => ({
  projectKey: key,
  revision,
  savedAt: "2026-01-01T00:00:00Z",
  document,
  digest: await documentDigest(document),
});
const response = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
function session(fetchImpl) {
  return createTransferSession({
    config: config(),
    getAccessToken: async () => "synthetic-access-token",
    fetchImpl,
  });
}

test("only operator-configured exact HTTPS issuer, same app origin, fixed callback and safe workspace paths", () => {
  assert.deepEqual(config(), {
    appOrigin: origin,
    issuer,
    authUrl: "https://identity.example.test",
    redirectUri: origin + "/hosted/",
    workspacePath: null,
  });
  assert.throws(() =>
    parseConfig({ appOrigin: "https://other.example.test", issuer }, origin + "/hosted/"),
  );
  assert.throws(() =>
    parseConfig(
      { appOrigin: origin, issuer: "http://identity.example.test/realms/lum" },
      origin + "/hosted/",
    ),
  );
  assert.throws(() =>
    parseConfig(
      { appOrigin: origin, issuer: "https://identity.example.test/realms/lum?bad=yes" },
      origin + "/hosted/",
    ),
  );
  assert.throws(() =>
    parseConfig(
      { appOrigin: origin, issuer, workspacePath: "//other.example.test/lum/" },
      origin + "/hosted/",
    ),
  );
  assert.throws(() => parseConfig({ appOrigin: origin, issuer }, origin + "/different/"));
});

test("official adapter is initialized only for public authorization-code PKCE, with session discovery and explicit login", async () => {
  const calls = [];
  class FakeKeycloak {
    constructor(opts) {
      calls.push(["construct", opts]);
      this.authenticated = false;
    }
    async init(opts) {
      calls.push(["init", opts]);
      return false;
    }
    async login(opts) {
      calls.push(["login", opts]);
      this.authenticated = true;
      this.token = "fixture";
    }
    async updateToken(seconds) {
      calls.push(["refresh", seconds]);
    }
    async logout(opts) {
      calls.push(["logout", opts]);
      this.authenticated = false;
    }
    async clearToken() {
      this.token = undefined;
      this.authenticated = false;
    }
  }
  const auth = createAuthSession({ config: config(), KeycloakClass: FakeKeycloak });
  await auth.initialize();
  assert.equal(auth.isAuthenticated(), false);
  await assert.rejects(() => auth.getAccessToken(), /sign in/i);
  assert.equal(calls[0][1].clientId, "lum-web");
  assert.equal(calls[0][1].realm, "lum");
  assert.equal(calls[1][1].flow, "standard");
  assert.equal(calls[1][1].pkceMethod, "S256");
  assert.equal(calls[1][1].useNonce, true);
  assert.equal(calls[1][1].checkLoginIframe, false);
  assert.equal(calls[1][1].onLoad, "check-sso");
  assert.equal(calls[1][1].redirectUri, origin + "/hosted/");
  await auth.signIn();
  assert.equal(await auth.getAccessToken(), "fixture");
  await auth.signOut();
  assert.equal(auth.isAuthenticated(), false);
  assert.deepEqual(calls.at(-1), [
    "logout",
    { redirectUri: origin + "/hosted/", logoutMethod: "POST" },
  ]);
});

test("digest sorts every object key lexicographically, but preserves arrays", async () => {
  const raw = { z: [{ z: 2, a: 1 }, 3], b: "ñ", a: { 2: true, 10: null } };
  const expected = createHash("sha256")
    .update('{"a":{"10":null,"2":true},"b":"ñ","z":[{"a":1,"z":2},3]}')
    .digest("hex");
  assert.equal(await documentDigest(raw), expected);
  assert.notEqual(await documentDigest({ ...raw, z: [...raw.z].reverse() }), expected);
});

test("snapshot GET requires API route and verified digest, never cross-origin credentials", async () => {
  const valid = await snap(17);
  let requested;
  const transfer = session(async (url, opts) => {
    requested = { url, opts };
    return response(valid);
  });
  await transfer.load(key);
  assert.equal(requested.url, origin + "/v1/projects/" + key + "/snapshot");
  assert.equal(requested.opts.redirect, "error");
  assert.equal(requested.opts.credentials, "omit");
  assert.equal(requested.opts.cache, "no-store");
  assert.equal(requested.opts.headers.Authorization, "Bearer synthetic-access-token");
  assert.deepEqual(transfer.snapshot(), valid);
  const tampered = session(async () => response({ ...valid, document: doc(1, "tampered") }));
  await assert.rejects(() => tampered.load(key), /digest/i);
  assert.equal(tampered.snapshot(), null);
  const invalid = session(async () => {
    throw new Error("must not fetch");
  });
  await assert.rejects(() => invalid.load("../private"), /project key/i);
});

test("explicit stage and commit; outer CAS revision independent of document revision", async () => {
  const requests = [];
  const original = await snap(17);
  const candidate = doc(2, "Changed fixture");
  const saved = await snap(18, candidate);
  const transfer = session(async (url, opts) => {
    requests.push(opts);
    return response(opts.method === "PUT" ? saved : original);
  });
  await assert.rejects(() => transfer.stage(JSON.stringify(candidate)), /load/i);
  await transfer.load(key);
  await assert.rejects(() => transfer.commit(), /review/i);
  const review = await transfer.stage(JSON.stringify(candidate));
  assert.equal(review.expectedRevision, 17);
  assert.equal(review.digest, saved.digest);
  assert.equal(requests.length, 1, "staging must not write");
  const result = await transfer.commit();
  assert.deepEqual(result, saved);
  assert.deepEqual(JSON.parse(requests[1].body), { expectedRevision: 17, document: candidate });
  assert.equal(transfer.snapshot().revision, 18);
  await assert.rejects(() => transfer.commit(), /review/i);
});

test("candidate must match project key; identical candidate is not writable", async () => {
  const original = await snap(17);
  const transfer = session(async () => response(original));
  await transfer.load(key);
  await assert.rejects(
    () => transfer.stage(JSON.stringify({ ...doc(), projectKey: "other" })),
    /project key/i,
  );
  await assert.rejects(() => transfer.stage(JSON.stringify(doc())), /identical/i);
  await assert.rejects(() => transfer.commit(), /review/i);
});

test("stale or uncertain write cannot be retried against old base", async () => {
  const original = await snap(17);
  for (const rejection of ["conflict", "network"]) {
    const transfer = session(async (url, opts) => {
      if (opts.method !== "PUT") return response(original);
      if (rejection === "network") throw new Error("synthetic transport failure");
      return response({ error: "revision-conflict" }, 409);
    });
    await transfer.load(key);
    await transfer.stage(JSON.stringify(doc(2, "Candidate")));
    await assert.rejects(() => transfer.commit());
    assert.equal(transfer.snapshot(), null);
    await assert.rejects(() => transfer.commit(), /review/i);
  }
});

test("malformed commit acknowledgement is not accepted; reset revokes preview", async () => {
  const original = await snap(17);
  const candidate = doc(2, "Candidate");
  const transfer = session(async (url, opts) =>
    response(opts.method === "PUT" ? await snap(22, candidate) : original),
  );
  await transfer.load(key);
  await transfer.stage(JSON.stringify(candidate));
  await assert.rejects(() => transfer.commit(), /acknowledg/i);
  assert.equal(transfer.snapshot(), null);
  await transfer.load(key);
  transfer.reset();
  assert.equal(transfer.snapshot(), null);
});

test("nonfinite JSON numbers and over-deep documents cannot change meaning during transfer", async () => {
  await assert.rejects(() => documentDigest(JSON.parse('{"value":1e309}')), /nonfinite/i);
  let tooDeep = 0;
  for (let index = 0; index < 70; index++) tooDeep = { child: tooDeep };
  await assert.rejects(() => documentDigest(tooDeep), /too deep/i);
});

test("reading pages preserve authored order, expose direct sources and bound output", async () => {
  const client = await import("./hosted-client.mjs");
  assert.equal(
    typeof client.createReadingView,
    "function",
    "verified projects need a reading view",
  );
  const project = {
    stories: [
      {
        title: "Chapter",
        description: "Context",
        occurrenceIds: ["5", "missing", "1", "2", "3", "4"],
      },
    ],
    occurrences: Array.from({ length: 6 }, (_, index) => ({
      id: String(index),
      title: "Entry " + index,
      sourceIds: ["a", "missing", "a", "a"],
    })),
    sources: [{ id: "a", title: "Record", url: "https://example.test", note: "Excluded" }],
  };
  const view = client.createReadingView(project);
  const first = view.page(0, 0);
  assert.equal(first.title, "Chapter");
  assert.equal(first.description, "Context");
  assert.equal(first.entries.length, 5);
  assert.equal(first.entries[0].title, "Entry 5");
  assert.deepEqual(first.entries[0].sources, ["Record", "Unresolved source", "Record"]);
  assert.equal(first.entries[0].remaining, 1);
  assert.equal(first.entries[1].title, "Unresolved entry");
  assert.equal(view.page(0, 1).entries[0].title, "Entry 4");
  assert.equal(view.page(1, 0).entries[0].title, "Entry 0");
  assert.equal(JSON.stringify(first).includes("Excluded"), false);
  assert.equal(client.createReadingView({}).page(0, 0).entries.length, 0);
  const long = { occurrences: [{ title: "x".repeat(2000) }] };
  assert.match(client.createReadingView(long).page(0, 0).entries[0].title, /^x{1,400}…$/);
});

test("the guided path opens first with stable ids, attributed basis and original clock", async () => {
  const { createReadingView } = await import("./hosted-client.mjs");
  const stop = (order) => ({
    title: "Stop " + order,
    occurrenceIds: ["a"],
    attributes: { guide: { order, walkthrough: {} } },
  });
  const project = {
    stories: [{ title: "Structure" }, stop(2), stop(1)],
    occurrences: [
      {
        id: "a",
        time: { start: { value: "2020-04-04T22:30-05:00", certainty: "approximate" } },
        attributes: { basis: ["family", "press"] },
      },
    ],
  };
  const view = createReadingView(project);
  const first = view.page(0, 0);
  assert.equal(first.title, "Stop 1");
  assert.equal(
    first.entries[0].context,
    "a · 2020-04-04T22:30-05:00 (approximate) · Basis: family, press",
  );
  assert.equal(view.page(2, 0).title, "Structure");
  assert.equal(project.stories[0].title, "Structure");
});

test("reading links bind the story and page to a verified snapshot without exposing IDs", async () => {
  const { createReadingView } = await import("./hosted-client.mjs");
  const content = {
    stories: [{ id: "distinct-story", occurrenceIds: ["a", "b", "c", "d", "e", "f"] }],
  };
  const digest = await documentDigest(content);
  const reader = createReadingView(content, digest);
  assert.equal(typeof reader.fragment, "function", "reading views need portable links");
  const hash = await reader.fragment(0, 1);
  assert.match(hash, /^#read\/0\/1\/[a-f0-9]{64}$/);
  assert.ok(!hash.includes(digest));
  assert.deepEqual(await reader.resolve(hash), { section: 0, page: 1 });
  assert.deepEqual(await reader.resolve(await reader.fragment(1, 0)), { section: 1, page: 0 });
  assert.equal(await reader.resolve(hash.replace("/1/", "/0/")), null);
  assert.equal(await reader.resolve(hash.replace("/1/", "/2/")), null);
  assert.equal(await reader.resolve(hash.replace("/0/", "/99999999/")), null);
  assert.equal(await reader.resolve(hash + "&code=bad"), null);
  assert.equal(await createReadingView(content, "f".repeat(64)).resolve(hash), null);
  content.stories[0].id = "other";
  assert.equal(await createReadingView(content, digest).resolve(hash), null);
});

test("interactive load discovers only the authorized default and verifies its snapshot", async () => {
  const calls = [];
  const client = session(async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Authorization, "Bearer synthetic-access-token");
    assert.equal(options.cache, "no-store");
    return response(calls.length === 1 ? { projectKey: key } : await snap(1));
  });
  assert.equal(typeof client.loadDefault, "function");
  assert.equal((await client.loadDefault()).projectKey, key);
  assert.deepEqual(calls, [
    origin + "/v1/default-project",
    origin + "/v1/projects/" + key + "/snapshot",
  ]);
  const denied = session(async () => response({}, 404));
  await assert.rejects(denied.loadDefault(), (error) => error.status === 404);
  assert.equal(denied.snapshot(), null);
});

test("the signed-in account selects its last hosted project and checks metadata without loading documents", async () => {
  const calls = [];
  const snapshot = await snap(2);
  const client = session(async (url, options) => {
    calls.push([new URL(url).pathname, options.method, options.body]);
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers.Authorization, "Bearer synthetic-access-token");
    if (url.endsWith("/last-opened")) return new Response(null, { status: 204 });
    if (url.endsWith("/revision")) {
      const { document, ...meta } = snapshot;
      return response(meta);
    }
    return response({
      projects: [{ projectKey: key }, { projectKey: "another" }],
      lastProjectKey: key,
    });
  });
  assert.deepEqual(await client.listProjects(), {
    projects: [{ projectKey: key }, { projectKey: "another" }],
    lastProjectKey: key,
  });
  await client.rememberProject(key);
  const { document, ...meta } = snapshot;
  assert.deepEqual(await client.revision(key), meta);
  assert.deepEqual(calls, [
    ["/v1/projects", "GET", undefined],
    ["/v1/projects/last-opened", "PUT", JSON.stringify({ projectKey: key })],
    ["/v1/projects/" + key + "/revision", "GET", undefined],
  ]);
  assert.equal(client.snapshot(), null);
  const malformed = session(async () =>
    response({ projects: [{ projectKey: key }], lastProjectKey: "not-granted" }),
  );
  await assert.rejects(malformed.listProjects(), /malformed/i);
});
