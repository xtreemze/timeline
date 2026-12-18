import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConfig } from "./hosted-client.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--out")
  throw new Error("Usage: node prepare.mjs --out /private/web/hosted");
const target = resolve(args[1]);
const issuer = process.env.LUM_OIDC_ISSUER ?? process.env.LUM_AUTH_ISSUER;
const appOrigin = process.env.LUM_APP_ORIGIN;
const config = parseConfig(
  { issuer, appOrigin, workspacePath: process.env.LUM_WORKSPACE_PATH || null },
  appOrigin + "/hosted/",
);
const distConfig = { appOrigin, issuer, workspacePath: config.workspacePath };
const stat = await lstat(target).catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
// Provisioning creates an empty private web bind-mount directory. Accept only
// an actual empty directory; never replace existing content or follow a link.
// POSIX rename also refuses to replace a directory made nonempty meanwhile.
if (stat && (!stat.isDirectory() || (await readdir(target)).length))
  throw new Error(
    "Output directory already exists; use a new directory and explicitly switch the private deployment.",
  );
if (target === source || target.startsWith(source + "/"))
  throw new Error("Build into a separate private deployment directory.");

let pending;
try {
  const packageRoot = join(source, "node_modules/keycloak-js");
  const metadata = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8"));
  if (metadata.version !== "26.2.5")
    throw new Error("Run npm ci to install the pinned Keycloak adapter.");
  await mkdir(dirname(target), { recursive: true });
  pending = await mkdtemp(target + ".build-");
  await mkdir(join(pending, "vendor"));
  for (const name of ["hosted-client.mjs", "workspace.mjs", "workspace.css"]) {
    await cp(join(source, name), join(pending, name));
  }
  for (const name of await readdir(join(packageRoot, "lib"))) {
    if (name.endsWith(".js"))
      await cp(join(packageRoot, "lib", name), join(pending, "vendor", name));
  }
  await cp(join(packageRoot, "LICENSE.txt"), join(pending, "vendor/LICENSE.txt"));
  const html = await readFile(join(source, "index.html"), "utf8");
  await writeFile(join(pending, "index.html"), html.replaceAll("%AUTH_ORIGIN%", config.authUrl));
  await writeFile(join(pending, "config.json"), JSON.stringify(distConfig, null, 2) + "\n");
  await rename(pending, target);
  console.log("Prepared private hosted workspace. Runtime configuration contains no credentials.");
} catch (error) {
  if (pending) await rm(pending, { recursive: true, force: true });
  throw error;
}
