import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { animatedWebpArgs } from "../scripts/lib/animated-webp.mjs";

const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;

function frameDurationsMs(filePath) {
  const data = readFileSync(filePath);
  const durations = [];
  let offset = 12;
  while (offset + 8 <= data.length) {
    const type = data.toString("ascii", offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    if (type === "ANMF") durations.push(data.readUIntLE(offset + 8 + 12, 3));
    offset += 8 + size + (size % 2);
  }
  return durations;
}

test("animated WebP encoding resamples to a constant frame rate", () => {
  const args = animatedWebpArgs({
    videoPath: "in.mkv",
    outputPath: "out.webp",
    startSeconds: 1,
    durationSeconds: 4,
    fps: 60,
  });
  assert.ok(args.includes("fps=60"), "frames are placed on the source frame grid");
  assert.equal(args[args.indexOf("-fps_mode") + 1], "cfr");
  assert.ok(!args.includes("passthrough"), "raw capture timestamps must not reach the WebP");
  assert.equal(args.at(-1), "out.webp");
});

test(
  "a jittery variable-frame-rate capture still yields frames aligned to the source timeline",
  { skip: !hasFfmpeg && "ffmpeg is not installed" },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), "webp-"));
    try {
      const source = path.join(dir, "source.mkv");
      const output = path.join(dir, "out.webp");
      execFileSync(ffmpeg, [
        "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=60",
        "-t", "6",
        "-vf", "select='gt(random(0),0.55)+lt(mod(n,200),2)',setpts='PTS+random(1)*0.004/TB'",
        "-fps_mode", "vfr", "-c:v", "libvpx", "-b:v", "1M", source,
      ]);
      execFileSync(
        ffmpeg,
        animatedWebpArgs({
          videoPath: source,
          outputPath: output,
          startSeconds: 0.5,
          durationSeconds: 4,
          fps: 60,
        }),
      );
      const sourceFrameMs = 1000 / 60;
      const durations = frameDurationsMs(output);
      assert.ok(durations.length > 1);
      for (const duration of durations) {
        const aligned = Math.max(1, Math.round(duration / sourceFrameMs)) * sourceFrameMs;
        assert.ok(Math.abs(duration - aligned) <= 1.5, `${duration} ms frame is off the 60 fps grid`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
