import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { normalizeExportScope } from "../auth/index.mjs";
import { databaseConfig, databaseCredentials } from "./config.mjs";
import { canonicalJson, documentDigest, normalizeTaskScope } from "./service.mjs";
import { createSurrealRpc, identityText } from "./surreal.mjs";

const ROLES = [
  "owner",
  "admin",
  "investigator",
  "reviewer",
  "reader",
  "exporter",
  "service",
  "task",
];
const ACTIONS = ["read", "write", "export", "review", "manage"];
const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
const PROJECT_KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
function checkedName(value) {
  if (!SAFE_NAME.test(value ?? "")) throw new Error("Invalid database name");
  return value;
}
export async function initialize({
  root,
  backend,
  namespace,
  database,
  backendUsername,
  backendPassword,
}) {
  await root.query("DEFINE NAMESPACE IF NOT EXISTS " + checkedName(namespace) + ";", {}, "root");
  await root.query("DEFINE DATABASE IF NOT EXISTS " + checkedName(database) + ";", {}, "namespace");
  const schema = await readFile(new URL("./schema.surql", import.meta.url), "utf8");
  await root.query(schema);
  const [hash] = await root.query("RETURN crypto::argon2::generate($password);", {
    password: backendPassword,
  });
  if (typeof hash !== "string" || !/^[a-zA-Z0-9$=,+/.\-]+$/.test(hash))
    throw new Error("Invalid generated password hash");
  await root.query(
    "DEFINE USER IF NOT EXISTS " +
      checkedName(backendUsername) +
      " ON DATABASE PASSHASH " +
      JSON.stringify(hash) +
      " ROLES EDITOR;",
  );
  await backend.query("RETURN 1;");
}
export async function setGrant(
  root,
  { issuer, subject, projectKey, role, actions, visibility, taskScope, exportScope },
  revoke = false,
) {
  const u = new URL(issuer);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    issuer.endsWith("/") ||
    issuer.length > 2048
  )
    throw new Error("Invalid issuer");
  if (
    !subject ||
    subject.length > 256 ||
    /[\u0000-\u001f\u007f]/.test(subject) ||
    !PROJECT_KEY.test(projectKey)
  )
    throw new Error("Invalid grant identity");
  const id = documentDigest([projectKey, issuer, subject]);
  if (revoke) {
    await root.query('DELETE type::record("lum_project_grant",$id);', { id });
  } else {
    // Current grants have project-wide visibility. Force a deliberate operator
    // acknowledgment rather than implying read scope or field caps are ACLs.
    if (role === "service" ? visibility !== "project-wide" : visibility !== undefined)
      throw new Error("Missing or invalid project-wide service visibility acknowledgment");
    if (
      !ROLES.includes(role) ||
      !Array.isArray(actions) ||
      actions.some((a) => !ACTIONS.includes(a)) ||
      new Set(actions).size !== actions.length ||
      (role === "service" ? actions.length === 0 : actions.length !== 0)
    )
      throw new Error("Invalid role/action grant");
    if (role !== "task" && taskScope !== undefined)
      throw new Error("Task scope requires task role");
    if (role !== "exporter" && exportScope !== undefined)
      throw new Error("Export scope requires exporter role");
    const approvedExport = role === "exporter" ? normalizeExportScope(exportScope) : undefined;
    const scope = role === "task" ? normalizeTaskScope(taskScope, Date.now()) : undefined;
    await root.query('UPSERT type::record("lum_project_grant",$id) CONTENT $grant;', {
      id,
      grant: {
        issuer: identityText(issuer),
        subject: identityText(subject),
        project_key: identityText(projectKey),
        role,
        actions,
        ...(scope ? { task_scope_json: canonicalJson(scope) } : {}),
        ...(approvedExport ? { export_scope_json: canonicalJson(approvedExport) } : {}),
      },
    });
  }
}
function parseArgs(args) {
  const flags = {};
  if (args.length % 2) throw new Error("Every flag needs a value");
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if (
      ![
        "--issuer",
        "--subject",
        "--project",
        "--role",
        "--actions",
        "--visibility",
        "--task-scope",
        "--export-scope",
      ].includes(name) ||
      Object.hasOwn(flags, name)
    )
      throw new Error("Unknown or duplicate flag");
    flags[name] = args[i + 1];
  }
  return flags;
}
async function readGrantScope(path) {
  const raw = await readFile(path);
  if (raw.length > 16 * 1024) throw new Error("Grant scope file exceeds byte limit");
  return JSON.parse(raw.toString("utf8"));
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!["init", "grant", "revoke"].includes(command))
    throw new Error(
      "Usage: admin.mjs init | grant --issuer HTTPS --subject SUB --project KEY --role ROLE [--actions read,write --visibility project-wide] | grant --issuer HTTPS --subject SUB --project KEY --role task --task-scope PRIVATE_JSON | grant --issuer HTTPS --subject SUB --project KEY --role exporter --export-scope PRIVATE_JSON | revoke --issuer HTTPS --subject SUB --project KEY",
    );
  const cfg = databaseConfig();
  const root = createSurrealRpc({
    ...cfg,
    ...(await databaseCredentials(process.env, "root")),
    root: true,
  });
  if (command === "init") {
    if (args.length) throw new Error("init takes no flags");
    const backendCred = await databaseCredentials(process.env, "backend");
    const backend = createSurrealRpc({ ...cfg, ...backendCred });
    await initialize({
      root,
      backend,
      namespace: cfg.namespace,
      database: cfg.database,
      backendUsername: backendCred.username,
      backendPassword: backendCred.password,
    });
    process.stdout.write("Database schema and scoped backend access verified.\n");
    return;
  }
  const flags = parseArgs(args);
  if (
    command === "revoke" &&
    (flags["--role"] ||
      flags["--actions"] ||
      flags["--visibility"] ||
      flags["--task-scope"] ||
      flags["--export-scope"])
  )
    throw new Error("revoke accepts identity flags only");
  await setGrant(
    root,
    {
      issuer: flags["--issuer"],
      subject: flags["--subject"],
      projectKey: flags["--project"],
      role: flags["--role"],
      actions: flags["--actions"]?.split(",") ?? [],
      visibility: flags["--visibility"],
      taskScope: flags["--task-scope"] ? await readGrantScope(flags["--task-scope"]) : undefined,
      exportScope: flags["--export-scope"]
        ? await readGrantScope(flags["--export-scope"])
        : undefined,
    },
    command === "revoke",
  );
  process.stdout.write("Project grant updated.\n");
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    process.stderr.write(
      "Administration failed. Check private configuration and database availability; no credentials or case data are logged.\n",
    );
    process.exitCode = 1;
  });
}
