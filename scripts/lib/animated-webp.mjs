/**
 * FFmpeg arguments for the showcase's animated WebP.
 *
 * Playwright's raw capture carries irregular timestamps. Copying them through
 * (`-fps_mode passthrough`) makes WebP frame durations drift off the source
 * frame grid by a few milliseconds, or collapse to 0 ms, and the media
 * verification then fails on whichever clip happens to jitter. Resampling to
 * the measured source rate places every frame on that grid, so each duration
 * is one source frame (16 or 17 ms at 60 fps) or a whole multiple of it.
 */
export function animatedWebpArgs({ videoPath, outputPath, startSeconds, durationSeconds, fps }) {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Animated WebP needs a positive source frame rate; received ${String(fps)}.`);
  }
  return [
    "-y",
    "-ss",
    String(startSeconds),
    "-t",
    String(durationSeconds),
    "-i",
    videoPath,
    "-an",
    "-vf",
    `fps=${String(fps)}`,
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "0",
    "-q:v",
    "82",
    "-compression_level",
    "4",
    "-loop",
    "0",
    "-fps_mode",
    "cfr",
    outputPath,
  ];
}
