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
import { dirname, isAbsolute, join, resolve } from "node:path";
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

// The trusted Vite build also contains unrelated sites, example projects,
// service workers and other entry points. Follow only the reader's graph.
async function packageRenderer(dist, output) {
  if (!isAbsolute(dist)) throw new Error("Renderer build path must be absolute.");
  for (const dir of ["", "lum", "assets", ".vite"]) {
    if (!(await lstat(join(dist, dir))).isDirectory())
      throw new Error("Renderer directories must not be links.");
  }
  async function regular(path) {
    const file = join(dist, path);
    if (!(await lstat(file)).isFile()) throw new Error("Expected an ordinary renderer file.");
    return file;
  }
  const manifest = JSON.parse(await readFile(await regular(".vite/manifest.json"), "utf8"));
  const entry = "lum/index.html";
  if (!manifest[entry]?.isEntry) throw new Error("Required renderer entry missing.");
  const queue = new Set([entry]);
  const files = new Set();
  for (const name of queue) {
    const chunk = manifest[name];
    if (!chunk?.file) throw new Error("Missing renderer dependency.");
    for (const id of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) queue.add(id);
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      if (typeof file !== "string" || !/^assets\/[a-zA-Z0-9_~.-]+\.(?:js|mjs|css|svg)$/.test(file))
        throw new Error("Unexpected renderer asset path.");
      files.add(file);
    }
  }
  await mkdir(join(output, "assets"), { recursive: true });
  await mkdir(join(output, "lum"));
  for (const file of files) await cp(await regular(file), join(output, file));
  const html = await readFile(await regular(entry), "utf8");
  if (!html.includes(`src="../${manifest[entry].file}"`))
    throw new Error("Renderer HTML and manifest disagree.");
  await writeFile(
    join(output, entry),
    html.replace(/<link rel="(?:manifest|apple-touch-icon)"[^>]*>/g, ""),
  );
}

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
  const manifest = {
    id: "/hosted/",
    name: "Lūm Private Workspace",
    short_name: "Lūm Private",
    start_url: "/hosted/",
    scope: "/hosted/",
    display: "standalone",
    background_color: "#111111",
    theme_color: "#111111",
    launch_handler: { client_mode: "navigate-existing" },
    icons: [192, 512].map((size) => ({
      src: `./pwa-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
  await writeFile(join(pending, "manifest.webmanifest"), JSON.stringify(manifest) + "\n");
  for (const icon of manifest.icons)
    await cp(join(source, "../public", icon.src), join(pending, icon.src));
  for (const name of await readdir(join(packageRoot, "lib"))) {
    if (name.endsWith(".js"))
      await cp(join(packageRoot, "lib", name), join(pending, "vendor", name));
  }
  await cp(join(packageRoot, "LICENSE.txt"), join(pending, "vendor/LICENSE.txt"));
  if (process.env.LUM_INTERACTIVE_DIST) {
    await packageRenderer(process.env.LUM_INTERACTIVE_DIST, join(pending, "interactive"));
    distConfig.interactive = true;
  }
  const html = await readFile(join(source, "index.html"), "utf8");
  await writeFile(join(pending, "index.html"), html.replaceAll("%AUTH_ORIGIN%", config.authUrl));
  await writeFile(join(pending, "config.json"), JSON.stringify(distConfig, null, 2) + "\n");
  await rename(pending, target);
  console.log("Prepared private hosted workspace. Runtime configuration contains no credentials.");
} catch (error) {
  if (pending) await rm(pending, { recursive: true, force: true });
  throw error;
}
