import assert from "node:assert/strict";
import { test } from "node:test";
import { connectEarthViewer } from "./earth-viewer.mjs";

const env = {
  LUM_DB_URL: "https://synthetic.surrealdb.earth",
  LUM_DB_NAMESPACE: "synthetic",
  LUM_DB_DATABASE: "projects",
};

test("Earth viewer validates the destination before loading credentials", async () => {
  for (const invalid of [
    { LUM_DB_URL: "http://synthetic.surrealdb.earth" },
    { LUM_DB_URL: "https://synthetic.surrealdb.earth.example" },
    { LUM_DB_URL: "https://synthetic.surrealdb.earth:444" },
    { LUM_DB_URL: "https://user@synthetic.surrealdb.earth" },
    { LUM_DB_URL: "https://synthetic.surrealdb.earth/rpc" },
    { LUM_DB_NAMESPACE: undefined },
    { LUM_DB_DATABASE: "*" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  ]) {
    await assert.rejects(
      connectEarthViewer(
        { ...env, ...invalid },
        {
          credentials: () => assert.fail("Credentials must stay unloaded for invalid destinations"),
        },
      ),
      /earth_viewer_settings_invalid/,
    );
  }
});

test("Earth viewer verifies compatibility, exact scope and a database-scoped viewer", async () => {
  const valid = {
    ns: "synthetic",
    db: "projects",
    compatibility: 4,
    role: "DEFINE USER viewer ON DATABASE ROLES VIEWER DURATION FOR SESSION 1h",
  };
  for (const change of [
    {},
    { ns: "other" },
    { db: "other" },
    { compatibility: 3 },
    { role: "DEFINE USER viewer ON ROOT ROLES VIEWER DURATION FOR SESSION 1h" },
    { role: "DEFINE USER viewer ON DATABASE ROLES VIEWER, EDITOR DURATION FOR SESSION 1h" },
  ]) {
    let closed = false;
    const driver = {
      async query(sql, params) {
        assert.match(sql, /INFO FOR DB/);
        assert.doesNotMatch(sql, /CREATE|UPDATE|DELETE|UPSERT|DEFINE/);
        assert.deepEqual(params, { identity: "viewer" });
        return [null, { ...valid, ...change }];
      },
      async close() {
        closed = true;
      },
    };
    const result = connectEarthViewer(env, {
      credentials: async () => ({ username: "viewer", password: "synthetic" }),
      connect: ({ url, namespace, database, username }) => {
        assert.deepEqual(
          { url, namespace, database, username },
          {
            url: env.LUM_DB_URL,
            namespace: "synthetic",
            database: "projects",
            username: "viewer",
          },
        );
        return driver;
      },
    });
    if (Object.keys(change).length) {
      await assert.rejects(result, /earth_viewer_scope_mismatch/);
      assert.equal(closed, true);
    } else {
      assert.equal(await result, driver);
      assert.equal(closed, false);
    }
  }
});
