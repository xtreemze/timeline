import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";

const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const CHUNK_BYTES = 64 * 1024;
const MAX_ARCHIVE_BYTES = 4 * 1024 ** 3;
const MAX_ACTIVE = 4;
const FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const COMMON = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Referrer-Policy": "no-referrer",
};

function selectRange(range, size) {
  if (!range) return { status: 200, start: 0, end: size - 1 };
  if (range.length > 128) return { status: 400 };
  if (/^[a-z][a-z0-9-]*=/i.test(range) && !/^bytes=/i.test(range)) {
    return { status: 200, start: 0, end: size - 1 };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!match || (!match[1] && !match[2])) return { status: 400 };
  const total = BigInt(size);
  const a = match[1] ? BigInt(match[1]) : null;
  const b = match[2] ? BigInt(match[2]) : null;
  if (a !== null && b !== null && a > b) return { status: 400 };
  if (a === null) {
    if (b === 0n) return { status: 416 };
    return { status: 206, start: b >= total ? 0 : Number(total - b), end: size - 1 };
  }
  if (a >= total) return { status: 416 };
  return { status: 206, start: Number(a), end: b === null || b >= total ? size - 1 : Number(b) };
}

function validStat(stat, bytes) {
  return (
    stat.isFile() &&
    stat.uid === BigInt(process.getuid()) &&
    stat.size === BigInt(bytes) &&
    (stat.mode & 0o377n) === 0n
  );
}

function fingerprint(stat) {
  return [stat.dev, stat.ino, stat.mode, stat.uid, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
}

async function verifyFile(file, bytes, sha256, mimeType) {
  const stat = await file.stat({ bigint: true });
  if (!validStat(stat, bytes)) throw new Error("Archive integrity: invalid file metadata");
  const prefix = Buffer.alloc(12);
  await file.read(prefix, 0, prefix.length, 0);
  const matchesMime =
    mimeType === "audio/wav"
      ? prefix.toString("latin1", 0, 4) === "RIFF" && prefix.toString("latin1", 8, 12) === "WAVE"
      : prefix.toString("latin1", 0, 5) === "%PDF-";
  if (!matchesMime) throw new Error("Archive integrity: unexpected file signature");
  const digest = createHash("sha256");
  for await (const chunk of file.createReadStream({
    start: 0,
    end: bytes - 1,
    autoClose: false,
    highWaterMark: CHUNK_BYTES,
  })) {
    digest.update(chunk);
  }
  const pin = fingerprint(stat);
  if (digest.digest("hex") !== sha256 || fingerprint(await file.stat({ bigint: true })) !== pin) {
    throw new Error("Archive integrity: digest or file changed");
  }
  return pin;
}

function end(res, status, extra = {}) {
  if (!res.destroyed) res.writeHead(status, { ...COMMON, "Content-Length": "0", ...extra }).end();
}

// Offline proof only: the owner provisions an immutable, verified archive.
// The host application, not this transport, owns the session and grant.
export async function prepareRangePilot({ archiveRoot, entry, authorize }) {
  const { project, revision, digest, source, sha256, bytes, mimeType } = entry;
  if (
    process.platform === "win32" ||
    typeof authorize !== "function" ||
    !isAbsolute(archiveRoot) ||
    typeof project !== "string" ||
    !ID.test(project) ||
    typeof source !== "string" ||
    !ID.test(source) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof digest !== "string" ||
    !DIGEST.test(digest) ||
    typeof sha256 !== "string" ||
    !DIGEST.test(sha256) ||
    !Number.isSafeInteger(bytes) ||
    bytes < 12 ||
    bytes > MAX_ARCHIVE_BYTES ||
    !["audio/wav", "application/pdf"].includes(mimeType)
  ) {
    throw new Error("Invalid pilot configuration");
  }
  const dir = await lstat(archiveRoot);
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077) !== 0) {
    throw new Error("Archive directory must be private");
  }
  const objectPath = join(archiveRoot, sha256);
  const initial = await open(objectPath, FLAGS);
  let pin;
  try {
    pin = await verifyFile(initial, bytes, sha256, mimeType);
  } finally {
    await initial.close();
  }
  const scope = Object.freeze({ project, revision, digest, source });
  const route = `/evidence/${encodeURIComponent(project)}/${revision}/${digest}/${encodeURIComponent(source)}`;
  const etag = `"${sha256}"`;
  let active = 0;

  return async (req, res) => {
    if (
      req.socket.localAddress !== "127.0.0.1" ||
      req.socket.remoteAddress !== "127.0.0.1" ||
      req.headers.host !== `127.0.0.1:${req.socket.localPort}` ||
      (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
    )
      return end(res, 403);
    if (req.url !== route) return end(res, 404);
    if (req.method !== "GET" && req.method !== "HEAD") {
      return end(res, 405, { Allow: "GET, HEAD" });
    }
    if (active >= MAX_ACTIVE) return end(res, 503, { "Retry-After": "1" });
    active += 1;
    let file;
    try {
      if ((await authorize(req, scope)) !== true) return end(res, 401);
      if (res.destroyed) return;
      file = await open(objectPath, FLAGS);
      if (fingerprint(await file.stat({ bigint: true })) !== pin) return end(res, 404);
      if (res.destroyed) return;
      const ifRange = req.headers["if-range"];
      const range =
        req.method === "GET" && (ifRange === undefined || ifRange === etag)
          ? req.headers.range
          : null;
      const { status, start, end: last } = selectRange(range, bytes);
      if (status === 400) return end(res, status);
      if (status === 416) return end(res, status, { "Content-Range": `bytes */${bytes}` });
      res.writeHead(status, {
        ...COMMON,
        "Accept-Ranges": "bytes",
        "Content-Type": mimeType,
        "Content-Length": String(last - start + 1),
        ETag: etag,
        ...(status === 206 ? { "Content-Range": `bytes ${start}-${last}/${bytes}` } : {}),
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      await pipeline(file.createReadStream({ start, end: last, highWaterMark: CHUNK_BYTES }), res);
    } catch {
      if (res.headersSent) res.destroy();
      else end(res, 404);
    } finally {
      await file?.close().catch(() => undefined);
      active -= 1;
    }
  };
}
