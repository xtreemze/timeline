import { expect, test } from "vite-plus/test";
import { activeCueIndexes, readWebVtt, writeWebVtt } from "../site/evidence-transcript.ts";

const sample =
  "WEBVTT\n\n00:00:00.500 --> 00:00:02.000\nOpening line\n\n00:00:01.000 --> 00:00:03.250\nSecond line\n";
test("reviewed cues round-trip in recording-relative milliseconds and allow overlap", () => {
  const cues = readWebVtt(sample);
  expect(cues[0]).toEqual({ startMs: 500, endMs: 2000, text: "Opening line" });
  expect(readWebVtt(writeWebVtt(cues))).toEqual(cues);
  expect(activeCueIndexes(cues, 1.5)).toEqual([0, 1]);
  expect(activeCueIndexes(cues, 2)).toEqual([1]);
});
test("rejects malformed, unordered, or over-limit drafts atomically", () => {
  for (const draft of [
    "hello",
    sample.replace("02.000", "00.000"),
    sample.replace("01.000", "00.000"),
    "WEBVTT\n\n" + "x".repeat(300_000),
  ]) {
    expect(() => readWebVtt(draft)).toThrow();
  }
});

test("round-trips approved entities while rejecting markup and unknown escapes", () => {
  const cue = "WEBVTT\n\n00:01.000 --> 00:02.000\n";
  const cues = readWebVtt(cue + "R &amp; D &lt;draft&gt;");
  expect(cues[0].text).toBe("R & D <draft>");
  expect(readWebVtt(writeWebVtt(cues))).toEqual(cues);
  expect(() => readWebVtt(cue + "<v Speaker>Hi")).toThrow();
  expect(() => readWebVtt(cue + "A &unknown; B")).toThrow();
});
