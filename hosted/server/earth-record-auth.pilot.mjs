// Opt-in local-only probe: creates a fresh in-memory SurrealDB on loopback.
// Usage: node hosted/server/earth-record-auth.pilot.mjs /path/to/surreal-4.0.2
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const executable = process.argv[2];
if (!executable || !executable.startsWith("/") || process.argv.length !== 3)
  throw new Error("Provide the absolute path to the SurrealDB 4.0.2 executable.");
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const p = server.address().port;
    server.close(() => resolve(p));
  });
});
const url = "http://127.0.0.1:" + port;
const pass = randomUUID();
const server = spawn(
  executable,
  ["start", "--bind", "127.0.0.1:" + port, "--user", "root", "--pass", pass, "memory"],
  { stdio: "ignore" },
);
const basic = "Basic " + Buffer.from("root:" + pass).toString("base64");
let tests = 0;
function passCase(name) {
  tests++;
  console.log("PASS: " + name);
}
const ns = "synthetic_lum",
  db = "record_auth";
function request(path, auth, body, json = false) {
  return fetch(url + path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": json ? "application/json" : "text/plain",
      "surreal-ns": ns,
      "surreal-db": db,
      ...(auth ? { Authorization: auth } : {}),
    },
    body: json ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(5000),
  });
}
async function sql(auth, q) {
  const r = await request("/sql", auth, q);
  return { status: r.status, payload: await r.json() };
}
async function good(auth, q) {
  const v = await sql(auth, q);
  assert.equal(v.status, 200, JSON.stringify(v));
  for (const stmt of v.payload) assert.equal(stmt.status, "OK", JSON.stringify(v));
  return v.payload.at(-1)?.result;
}
function ids(rows) {
  return rows.map((r) => r.id);
}
async function login(account, password) {
  const r = await request(
    "/signin",
    null,
    { NS: ns, DB: db, AC: "workspace", email: account, password },
    true,
  );
  if (!r.ok) return null;
  const p = await r.json();
  return p.token ? "Bearer " + p.token : null;
}
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      ready = (await fetch(url + "/health", { signal: AbortSignal.timeout(1000) })).ok;
      if (ready) break;
    } catch {}
    await delay(60);
  }
  assert.ok(ready);
  const version = await (
    await fetch(url + "/version", { signal: AbortSignal.timeout(1000) })
  ).text();
  assert.match(version, /4\.0\.2(?:\b|[-+])/);
  console.log("SurrealDB", version);
  await good(basic, "DEFINE NAMESPACE synthetic_lum;");
  await good(basic, "DEFINE DATABASE record_auth;");
  await good(
    basic,
    `
 DEFINE TABLE person_account SCHEMAFULL PERMISSIONS NONE;
 DEFINE FIELD email ON person_account TYPE string;
 DEFINE FIELD password_hash ON person_account TYPE string;
 DEFINE FIELD enabled ON person_account TYPE bool;
 DEFINE INDEX unique_email ON person_account FIELDS email UNIQUE;
 DEFINE ACCESS workspace ON DATABASE TYPE RECORD
   SIGNIN (SELECT * FROM person_account WHERE email = $email AND enabled AND crypto::argon2::compare(password_hash,$password))
   DURATION FOR TOKEN 10m, FOR SESSION 10m;
 DEFINE TABLE case_project SCHEMAFULL PERMISSIONS FOR select WHERE id IN (SELECT VALUE project FROM case_grant WHERE account = $auth.id), FOR create, update, delete NONE;
 DEFINE FIELD title ON case_project TYPE string;
 DEFINE FIELD revision ON case_project TYPE int;
 DEFINE FIELD snapshot ON case_project TYPE object FLEXIBLE;
 DEFINE TABLE case_grant SCHEMAFULL PERMISSIONS FOR select WHERE account = $auth.id, FOR create, update, delete NONE;
 DEFINE FIELD account ON case_grant TYPE record<person_account>;
 DEFINE FIELD project ON case_grant TYPE record<case_project>;
 DEFINE TABLE preference SCHEMAFULL PERMISSIONS FOR select WHERE account = $auth.id AND project IN (SELECT VALUE project FROM case_grant WHERE account = $auth.id), FOR create, update WHERE account = $auth.id AND project IN (SELECT VALUE project FROM case_grant WHERE account = $auth.id), FOR delete NONE;
 DEFINE FIELD account ON preference TYPE record<person_account> READONLY;
 DEFINE FIELD project ON preference TYPE record<case_project>;
 DEFINE INDEX unique_account ON preference FIELDS account UNIQUE;
 CREATE person_account:alice SET email="alice@example.test", password_hash=crypto::argon2::generate("fixture-alice-only"), enabled=true;
 CREATE person_account:bob SET email="bob@example.test", password_hash=crypto::argon2::generate("fixture-bob-only"), enabled=true;
 CREATE case_project:alpha SET title="Synthetic Alpha", revision=2, snapshot={tag:"alpha-marker"};
 CREATE case_project:beta SET title="Synthetic Beta", revision=3, snapshot={tag:"beta-marker"};
 CREATE case_grant:alpha_alice SET account=person_account:alice, project=case_project:alpha;
 CREATE case_grant:beta_bob SET account=person_account:bob, project=case_project:beta;
 `,
  );
  const guest = await sql(null, "SELECT * FROM case_project;");
  assert.notEqual(guest.status, 200);
  passCase("unauthenticated raw query rejected");
  const newAccount = await request(
    "/signup",
    null,
    { NS: ns, DB: db, AC: "workspace", email: "other@example.test", password: "unused-fixture" },
    true,
  );
  assert.equal(newAccount.ok, false);
  assert.equal(await login("alice@example.test", "not-alice"), null);
  assert.equal(await login("other@example.test", "unused-fixture"), null);
  const alice = await login("alice@example.test", "fixture-alice-only"),
    bob = await login("bob@example.test", "fixture-bob-only");
  assert.ok(alice && bob);
  passCase(
    "admin-provisioned identities can sign in; no public signup; invalid/unprovisioned logins denied",
  );
  assert.deepEqual(ids(await good(alice, "SELECT id,title,revision FROM case_project;")), [
    "case_project:alpha",
  ]);
  assert.deepEqual(ids(await good(bob, "SELECT id,title,revision FROM case_project;")), [
    "case_project:beta",
  ]);
  assert.deepEqual(await good(alice, "SELECT VALUE snapshot FROM case_project:alpha;"), [
    { tag: "alpha-marker" },
  ]);
  assert.deepEqual(await good(alice, "SELECT * FROM case_project:beta;"), []);
  assert.deepEqual(await good(alice, "SELECT * FROM person_account;"), []);
  assert.deepEqual(ids(await good(alice, "SELECT id FROM case_grant;")), [
    "case_grant:alpha_alice",
  ]);
  passCase(
    "catalog/snapshot and raw SQL show only authorized case; account hashes and other grants inaccessible",
  );
  for (const [auth, q] of [
    [alice, "UPDATE case_project:alpha SET title='tamper' RETURN AFTER"],
    [alice, "UPDATE case_project:beta SET title='tamper' RETURN AFTER"],
    [
      alice,
      "CREATE case_grant:malicious SET account=person_account:alice,project=case_project:beta",
    ],
    [alice, "DELETE case_project:alpha RETURN BEFORE"],
  ]) {
    const x = await sql(auth, q);
    assert.ok(
      x.status >= 400 ||
        x.payload.some((x) => x.status === "ERR") ||
        x.payload.every((x) => Array.isArray(x.result) && x.result.length === 0),
      JSON.stringify(x),
    );
  }
  assert.deepEqual(await good(basic, "SELECT VALUE title FROM case_project;"), [
    "Synthetic Alpha",
    "Synthetic Beta",
  ]);
  passCase("record users cannot mutate project snapshots or self-grant");
  assert.deepEqual(await good(alice, "SELECT * FROM preference;"), []);
  const preferred = await good(
    alice,
    "CREATE preference:alice SET account=person_account:alice,project=case_project:alpha RETURN AFTER;",
  );
  assert.equal(preferred[0].project, "case_project:alpha");
  const forbiddenPreference = await sql(
    alice,
    "UPDATE preference:alice SET project=case_project:beta RETURN AFTER;",
  );
  assert.ok(
    forbiddenPreference.status >= 400 ||
      forbiddenPreference.payload.some((x) => x.status === "ERR") ||
      forbiddenPreference.payload.every((x) => Array.isArray(x.result) && x.result.length === 0),
    JSON.stringify(forbiddenPreference),
  );
  assert.deepEqual(await good(bob, "SELECT * FROM preference;"), []);
  assert.deepEqual(await good(alice, "SELECT VALUE project FROM preference;"), [
    "case_project:alpha",
  ]);
  passCase(
    "last-opened preference can be stored only for own granted project and is invisible to another account",
  );
  await good(basic, "DELETE case_grant:alpha_alice;");
  assert.deepEqual(await good(alice, "SELECT * FROM case_project:alpha;"), []);
  assert.deepEqual(await good(alice, "SELECT * FROM preference;"), []);
  assert.deepEqual(ids(await good(bob, "SELECT id FROM case_project;")), ["case_project:beta"]);
  passCase("revoking grant hides snapshot and preference on next query with same issued token");
  {
    const { Surreal } = await import("surrealdb");
    const sdk = new Surreal();
    try {
      await sdk.connect(url.replace("http://", "ws://") + "/rpc", {
        namespace: ns,
        database: db,
        reconnect: false,
      });
      await sdk.signin({
        access: "workspace",
        variables: { email: "bob@example.test", password: "fixture-bob-only" },
      });
      const [snapshots] = await sdk.query("SELECT VALUE snapshot FROM case_project;").collect();
      assert.deepEqual(snapshots, [{ tag: "beta-marker" }]);
      await good(basic, "DELETE case_grant:beta_bob;");
      const [next] = await sdk.query("SELECT VALUE snapshot FROM case_project;").collect();
      assert.deepEqual(next, []);
      passCase(
        "official JS SDK connects over WebSocket, signs in as record user and honors revocation",
      );
    } finally {
      await sdk.close();
    }
  }
  await good(
    basic,
    "CREATE case_grant:beta_bob SET account=person_account:bob, project=case_project:beta;",
  );
  assert.deepEqual(ids(await good(bob, "SELECT id FROM case_project;")), ["case_project:beta"]);
  async function noPrivateCases(auth) {
    for (const q of [
      "SELECT id FROM case_project;",
      "SELECT VALUE snapshot FROM case_project:beta;",
    ]) {
      const result = await sql(auth, q);
      if (result.status === 200) {
        assert.ok(
          result.payload.every(
            (stmt) =>
              stmt.status === "ERR" || (Array.isArray(stmt.result) && stmt.result.length === 0),
          ),
          "Public identity must not read any private case",
        );
      } else {
        assert.ok([401, 403].includes(result.status));
      }
    }
  }
  const publicDb = "public_accounts";
  async function publicRequest(path, auth, body) {
    return fetch(url + path, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": typeof body === "string" ? "text/plain" : "application/json",
        "surreal-ns": ns,
        "surreal-db": publicDb,
        ...(auth ? { Authorization: auth } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  }
  async function publicSql(auth, query) {
    const response = await publicRequest("/sql", auth, query);
    assert.equal(response.status, 200);
    const results = await response.json();
    for (const result of results) assert.equal(result.status, "OK");
    return results.at(-1)?.result;
  }
  const credentials = {
    NS: ns,
    DB: publicDb,
    AC: "public_registration",
    email: "bob@example.test", // matches a private fixture identity on purpose
    password: "unique-synthetic-public-passphrase",
  };
  await good(basic, "DEFINE DATABASE public_accounts;");
  await publicSql(
    basic,
    await readFile(new URL("./public-registration.pilot.surql", import.meta.url), "utf8"),
  );
  const signup = await publicRequest("/signup", null, {
    ...credentials,
    verified: true,
    enabled: true,
    role: "owner",
  });
  assert.ok(signup.ok, "Public registration must be available in the isolated account database");
  const pendingToken = "Bearer " + (await signup.json()).token;
  assert.notEqual(pendingToken, "Bearer undefined");
  assert.equal((await publicRequest("/signin", null, credentials)).ok, false);
  const ownEdit = await publicRequest(
    "/sql",
    pendingToken,
    "UPDATE public_account SET verified = true WHERE email = 'bob@example.test' RETURN AFTER;",
  );
  if (ownEdit.ok) {
    const [result] = await ownEdit.json();
    assert.ok(result.status === "ERR" || result.result?.length === 0);
  }
  assert.equal((await publicRequest("/signin", null, credentials)).ok, false);
  assert.deepEqual(await publicSql(pendingToken, "SELECT * FROM public_account;"), []);
  await noPrivateCases(pendingToken);
  assert.equal((await publicRequest("/signup", null, credentials)).ok, false);
  assert.equal((await good(basic, "SELECT count() FROM person_account GROUP ALL;"))[0].count, 2);
  passCase("public registration is verification-pending and cannot enter the private database");
  await publicSql(
    basic,
    "UPDATE public_account SET verified = true WHERE email = 'bob@example.test';",
  );
  const signedIn = await publicRequest("/signin", null, credentials);
  assert.ok(signedIn.ok);
  const verifiedToken = "Bearer " + (await signedIn.json()).token;
  assert.deepEqual(await publicSql(verifiedToken, "SELECT * FROM public_account;"), []);
  await noPrivateCases(verifiedToken);
  assert.equal(await login(credentials.email, credentials.password), null);
  passCase("verified public login does not inherit private access from a matching email");
  console.log(tests + " checks passed");
} finally {
  server.kill();
  await Promise.race([onceClosed(server), delay(1000)]);
}
function onceClosed(server) {
  return new Promise((resolve) => server.once("close", resolve));
}
