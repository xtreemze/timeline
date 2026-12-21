import { connectEarthViewer } from "./earth-viewer.mjs";
import { SurrealRepository } from "./surreal.mjs";

let driver;
try {
  const project = process.env.LUM_RANKED_PROJECTS;
  if (project !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(project))
    throw new Error("earth_viewer_settings_invalid");

  driver = await connectEarthViewer(process.env, { timeoutMs: 10000 });
  const result = { connection: "ok", transport: "https", compatibility: 4, role: "VIEWER" };
  if (project !== undefined) {
    const head = await new SurrealRepository(driver).loadHead(project);
    if (head?.projectKey !== project) throw new Error("earth_viewer_head_missing");
    result.revision = head.revision;
  }
  process.stdout.write(JSON.stringify(result) + "\n");
} catch (error) {
  const reason = /^earth_viewer_[a-z_]+$/.test(error?.message ?? "")
    ? error.message
    : "earth_viewer_connection_failed";
  process.stderr.write(reason + "\n");
  process.exitCode = 1;
} finally {
  await driver?.close().catch(() => undefined);
}
