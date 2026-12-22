import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, open, rm, symlink } from "node:fs/promises";
import { createServer, get } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { prepareRangePilot } from "../scripts/lib/lum-evidence-range-pilot.mjs";

const size = 24 * 1024 * 1024;
const marker = Buffer.from("synthetic tail");
const headers = { Cookie: "lum-pilot=local-test-fixture" };
const scope = Object.freeze({
  project: "example",
  revision: 3,
  digest: "a".repeat(64),
  source: "demo",
});
const route = `/evidence/example/3/${scope.digest}/demo`;
let dir;
let root;
let sha256;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "lum-range-fixture-"));
  root = join(dir, "archive");
  await mkdir(root, { mode: 0o700 });
  const staged = join(dir, "staged");
  const file = await open(staged, "wx+", 0o600);
  try {
    const wav = Buffer.alloc(44);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(size - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(size - 44, 40);
    await file.truncate(size);
    await file.write(wav, 0, wav.length, 0);
    await file.write(marker, 0, marker.length, size - marker.length);
    const digest = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false })) digest.update(chunk);
    sha256 = digest.digest("hex");
  } finally {
    await file.close();
  }
  await copyFile(staged, join(root, sha256));
  await chmod(join(root, sha256), 0o400);
});
after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function fixture(
  t,
  archiveRoot = root,
  entry = { sha256, bytes: size, mimeType: "audio/wav" },
) {
  const transfers = [];
  let revoked = false;
  const bytes = await prepareRangePilot({
    archiveRoot,
    entry: { ...scope, ...entry },
    authorize(req, requested) {
      if (revoked || req.headers.cookie !== headers.Cookie) return false;
      assert.deepEqual(requested, scope);
      return true;
    },
  });
  const server = createServer((req, res) => {
    if (req.url === "/synthetic-fixture") {
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end("<!doctype html><title>Synthetic evidence range test</title>");
      return;
    }
    const socket = req.socket;
    const before = socket.bytesWritten;
    res.once("close", () =>
      transfers.push({
        range: req.headers.range,
        status: res.statusCode,
        wireBytes: socket.bytesWritten - before,
      }),
    );
    void bytes(req, res);
  });
  server.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    transfers,
    url: origin + route,
    revoke: () => {
      revoked = true;
    },
  };
}

test("scoped HEAD and single-range GET serve exact tail bytes from a file above 16 MiB", async (t) => {
  const { url } = await fixture(t);
  const head = await fetch(url, { method: "HEAD", headers: { ...headers, Range: "bytes=0-8" } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), String(size));
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(head.headers.get("content-type"), "audio/wav");
  assert.equal(head.headers.get("cache-control"), "private, no-store");
  assert.equal(await head.text(), "");
  const etag = head.headers.get("etag");
  assert.match(etag, /^"[a-f0-9]{64}"$/);
  for (const range of [
    `bytes=-${marker.length}`,
    `bytes=${size - marker.length}-`,
    `BYTES=${size - marker.length}-${size + 15}`,
  ]) {
    const part = await fetch(url, { headers: { ...headers, Range: range, "If-Range": etag } });
    assert.equal(part.status, 206);
    assert.equal(
      part.headers.get("content-range"),
      `bytes ${size - marker.length}-${size - 1}/${size}`,
    );
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), marker);
  }
  const stale = await fetch(url, {
    headers: { ...headers, Range: "bytes=0-1", "If-Range": `W/${etag}` },
  });
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("content-range"), null);
  await stale.body.cancel();
  const invalid = await fetch(url, { headers: { ...headers, Range: `bytes=${size}-` } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${size}`);
  assert.equal(await invalid.text(), "");
  const multi = await fetch(url, { headers: { ...headers, Range: "bytes=0-1,4-5" } });
  assert.equal(multi.status, 400);
});

test("no asset metadata before authorization; revocation blocks subsequent reads", async (t) => {
  const { url, revoke } = await fixture(t);
  for (const req of [
    [url, { method: "HEAD" }, 401],
    [url, { headers: { Range: "bytes=0-1" } }, 401],
    [url.replace("/3/", "/4/"), { headers }, 404],
    [url.replace(/demo$/, "other"), { headers }, 404],
    [url, { method: "POST", headers }, 405],
    [url, { headers: { ...headers, "sec-fetch-site": "cross-site" } }, 403],
    [`${url}?token=bad`, { headers }, 404],
  ]) {
    const response = await fetch(req[0], req[1]);
    assert.equal(response.status, req[2]);
    assert.equal(response.headers.get("etag"), null);
    assert.equal(response.headers.get("content-range"), null);
  }
  revoke();
  const response = await fetch(url, { headers });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("etag"), null);
});

test("an interrupted full stream does not block a later seek", async (t) => {
  const { url } = await fixture(t);
  await new Promise((resolve, reject) => {
    const req = get(url, { headers }, (res) => {
      res.once("data", () => {
        res.destroy();
        resolve();
      });
    });
    req.once("error", reject);
  });
  const part = await fetch(url, { headers: { ...headers, Range: `bytes=-${marker.length}` } });
  assert.equal(part.status, 206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), marker);
});

test("verified restore works; in-place tampering and symlinks are refused", async (t) => {
  const restored = join(dir, "restore");
  await mkdir(restored, { mode: 0o700 });
  const restoredFile = join(restored, sha256);
  await copyFile(join(root, sha256), restoredFile);
  await chmod(restoredFile, 0o400);
  const { url } = await fixture(t, restored);
  const original = await fetch(url, { headers: { ...headers, Range: "bytes=0-0" } });
  assert.equal(original.status, 206);
  await original.arrayBuffer();
  await chmod(restoredFile, 0o600);
  const fh = await open(restoredFile, "r+");
  await fh.write(Buffer.from([0x42]), 0, 1, 1024);
  await fh.close();
  await chmod(restoredFile, 0o400);
  const altered = await fetch(url, { headers: { ...headers, Range: "bytes=0-0" } });
  assert.equal(altered.status, 404);
  await assert.rejects(
    () =>
      prepareRangePilot({
        archiveRoot: restored,
        entry: { ...scope, sha256, bytes: size, mimeType: "audio/wav" },
        authorize: () => true,
      }),
    /integrity/,
  );
  const linked = join(dir, "linked");
  await mkdir(linked, { mode: 0o700 });
  await symlink(join(root, sha256), join(linked, sha256));
  await assert.rejects(
    () =>
      prepareRangePilot({
        archiveRoot: linked,
        entry: { ...scope, sha256, bytes: size, mimeType: "audio/wav" },
        authorize: () => true,
      }),
    /ELOOP/,
  );
});

test("PDF.js reads the last page of a synthetic 24 MiB PDF without fetching the padding", async (t) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const staged = join(dir, "large-pdf");
  const fd = await open(staged, "wx+", 0o600);
  let length = 0;
  let hash;
  try {
    async function append(data) {
      const buf = Buffer.from(data, "ascii");
      await fd.write(buf, 0, buf.length, length);
      length += buf.length;
    }
    const offsets = [0];
    async function object(body) {
      const id = offsets.length;
      offsets.push(length);
      await append(`${id} 0 obj\n${body}\nendobj\n`);
    }
    const page = (contents) =>
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ${contents} 0 R >>`;
    const content = (label) => {
      const contents = `BT /F1 12 Tf 72 650 Td (${label}) Tj ET\n`;
      return `<< /Length ${contents.length} >>\nstream\n${contents}endstream`;
    };
    await append("%PDF-1.7\n");
    await object("<< /Type /Catalog /Pages 2 0 R >>");
    await object("<< /Type /Pages /Kids [3 0 R 7 0 R] /Count 2 >>");
    await object(page(4));
    await object(content("Early synthetic page"));
    await object("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    offsets.push(length);
    await append(`6 0 obj\n<< /Length ${size} >>\nstream\n`);
    length += size;
    await append("\nendstream\nendobj\n");
    await object(page(8));
    await object(content("Late synthetic page"));
    const xref = length;
    await append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (const offset of offsets.slice(1)) {
      await append(`${String(offset).padStart(10, "0")} 00000 n \n`);
    }
    await append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const digest = createHash("sha256");
    for await (const chunk of fd.createReadStream({ autoClose: false })) digest.update(chunk);
    hash = digest.digest("hex");
  } finally {
    await fd.close();
  }
  await copyFile(staged, join(root, hash));
  await chmod(join(root, hash), 0o400);
  const { url, transfers } = await fixture(t, root, {
    sha256: hash,
    bytes: length,
    mimeType: "application/pdf",
  });
  const task = getDocument({
    url,
    httpHeaders: headers,
    disableStream: true,
    disableAutoFetch: true,
    standardFontDataUrl:
      join(
        dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json"))),
        "standard_fonts",
      ) + sep,
  });
  try {
    const pdf = await task.promise;
    assert.equal(pdf.numPages, 2);
    const page = await pdf.getPage(2);
    const text = await page.getTextContent();
    assert.ok(text.items.some((item) => item.str === "Late synthetic page"));
  } finally {
    await task.destroy();
  }
  assert.ok(transfers.some(({ status, range }) => status === 206 && /^bytes=[1-9]/.test(range)));
  const total = transfers.reduce((sum, transfer) => sum + transfer.wireBytes, 0);
  assert.ok(total > 0 && total < length / 4, `transferred ${total} of ${length} bytes`);
  t.diagnostic(`HTTP bytes (including headers): ${total} for PDF containing ${length} bytes`);
});

test("native browser media performs an authorized seek near the end of the WAV", {
  skip: process.env.LUM_RANGE_BROWSER !== "1",
  timeout: 15000,
}, async (t) => {
  const { chromium } = await import("@playwright/test");
  const { origin, url, transfers } = await fixture(t);
  const channel = process.env.LUM_RANGE_BROWSER_CHANNEL;
  const browser = await chromium.launch(channel ? { channel } : {});
  try {
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: "lum-pilot",
        value: "local-test-fixture",
        url: origin,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    await page.goto(`${origin}/synthetic-fixture`);
    const tail = page.waitForResponse(
      async (response) => {
        if (response.url() !== url || response.status() !== 206) return false;
        const range = await response.headerValue("content-range");
        const start = Number(/^bytes (\d+)-/.exec(range ?? "")?.[1]);
        return start > size / 2;
      },
      { timeout: 8000 },
    );
    const seek = page.evaluate(async (source) => {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      document.body.append(audio);
      const event = (type) =>
        new Promise((resolve, reject) => {
          audio.addEventListener(type, resolve, { once: true });
          audio.addEventListener("error", () => reject(new Error("Fixture audio failed")), {
            once: true,
          });
        });
      const metadata = event("loadedmetadata");
      audio.src = source;
      await metadata;
      const finished = event("seeked");
      audio.currentTime = audio.duration - 2;
      await finished;
      return { position: audio.currentTime, duration: audio.duration };
    }, url);
    const [response, result] = await Promise.all([tail, seek]);
    assert.ok(Math.abs(result.position - (result.duration - 2)) < 0.1);
    const servedRange = await response.headerValue("content-range");
    await context.close();
    const total = transfers.reduce((sum, transfer) => sum + transfer.wireBytes, 0);
    assert.ok(total > 0 && total < size, `transferred ${total} of ${size} bytes`);
    t.diagnostic(
      `Native seek near ${Math.round(result.position)}s returned ${servedRange}; ${total} total HTTP bytes`,
    );
  } finally {
    await browser.close();
  }
});
