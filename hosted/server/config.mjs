import { readFile } from "node:fs/promises";
export function databaseConfig(env = process.env) {
  return {
    url: env.LUM_DB_URL,
    namespace: env.LUM_DB_NAMESPACE ?? "lum",
    database: env.LUM_DB_DATABASE ?? "projects",
  };
}
async function secret(path, label) {
  if (typeof path !== "string" || !path) throw new Error("Missing " + label + " file setting");
  const value = (await readFile(path, "utf8")).replace(/\r?\n$/, "");
  if (!value || value.length > 4096 || /[\u0000\r\n]/.test(value))
    throw new Error("Invalid " + label + " file");
  return value;
}
export async function databaseCredentials(env = process.env, kind = "backend") {
  const root = kind === "root";
  return {
    username: await secret(
      root ? env.LUM_DB_ROOT_USER_FILE : (env.LUM_DB_BACKEND_USER_FILE ?? env.LUM_DB_USER_FILE),
      "database user",
    ),
    password: await secret(
      root
        ? env.LUM_DB_ROOT_PASSWORD_FILE
        : (env.LUM_DB_BACKEND_PASSWORD_FILE ?? env.LUM_DB_PASSWORD_FILE),
      "database password",
    ),
  };
}
