import { databaseConfig, databaseCredentials } from "./config.mjs";
import { SAFE_NAME } from "./surreal.mjs";
import { createSurrealSdk } from "./surreal-sdk.mjs";

export const EARTH_ORIGIN = /^https:\/\/[a-z0-9]+\.surrealdb\.earth\/?$/;

export async function connectEarthViewer(
  env = process.env,
  { credentials = databaseCredentials, connect = createSurrealSdk, timeoutMs } = {},
) {
  const db = databaseConfig(env);
  if (
    !EARTH_ORIGIN.test(db.url ?? "") ||
    !SAFE_NAME.test(env.LUM_DB_NAMESPACE ?? "") ||
    !SAFE_NAME.test(env.LUM_DB_DATABASE ?? "") ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === "0"
  )
    throw new Error("earth_viewer_settings_invalid");

  const account = await credentials(env);
  const driver = connect({ ...db, ...account, timeoutMs });
  try {
    const [, scope] = await driver.query(
      `LET $db = (INFO FOR DB);
       RETURN {ns: session::ns(), db: session::db(), compatibility: $db.compatibility,
               role: $db.users[$identity]};`,
      { identity: account.username },
    );
    if (
      scope?.ns !== db.namespace ||
      scope?.db !== db.database ||
      scope?.compatibility !== 4 ||
      !/\bON DATABASE\b.*\bROLES VIEWER(?: DURATION |$)/.test(scope.role ?? "")
    )
      throw new Error("earth_viewer_scope_mismatch");

    return driver;
  } catch (error) {
    await driver.close().catch(() => undefined);
    throw error;
  }
}
