export interface EvidenceCue {
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

export const MAX_TRANSCRIPT_BYTES = 256_000;
const MAX_CUES = 1000;

function timestamp(value: string): number {
  const match = /^(?:(\d{2,4}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
  if (!match) throw new Error("Use WebVTT timestamps such as 00:01.250.");
  return (
    ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 +
    Number(match[4])
  );
}

/** A bounded, plain-text WebVTT profile. Unsupported blocks are rejected, not silently discarded. */
export function readWebVtt(value: string): EvidenceCue[] {
  if (new TextEncoder().encode(value).length > MAX_TRANSCRIPT_BYTES)
    throw new Error("Transcript exceeds 256 KB.");
  const [header, ...blocks] = value
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trimEnd()
    .split(/\n(?:[ \t]*\n)+/);
  if (header !== "WEBVTT") throw new Error("Start with a WEBVTT header and a blank line.");
  if (blocks.length > MAX_CUES) throw new Error("Use no more than 1,000 cues.");
  const cues: EvidenceCue[] = [];
  for (const [index, block] of blocks.entries()) {
    const [range, ...lines] = block.split("\n");
    const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)$/.exec(range ?? "");
    const text = lines.join("\n").trim();
    if (!timing || !text || text.includes("-->"))
      throw new Error(
        `Cue ${index + 1} needs a timing line and plain text; settings and cue IDs are not supported.`,
      );
    if (/<|&(?!amp;|lt;|gt;)/.test(text))
      throw new Error(
        `Cue ${index + 1} contains unsupported markup or entities. Use &amp;, &lt;, or &gt; for literal characters.`,
      );
    const startMs = timestamp(timing[1] ?? "");
    const endMs = timestamp(timing[2] ?? "");
    if (endMs <= startMs || startMs < (cues.at(-1)?.startMs ?? 0))
      throw new Error(`Cue ${index + 1} has an invalid or out-of-order time range.`);
    cues.push({
      startMs,
      endMs,
      text: text.replace(/&(amp|lt|gt);/g, (entity) =>
        entity === "&amp;" ? "&" : entity === "&lt;" ? "<" : ">",
      ),
    });
  }
  return cues;
}

export function evidenceCueTime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const fields = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return `${fields.map((part) => String(part).padStart(2, "0")).join(":")}.${String(ms % 1000).padStart(3, "0")}`;
}

export function writeWebVtt(cues: readonly EvidenceCue[]): string {
  return `WEBVTT\n\n${cues.map((cue) => `${evidenceCueTime(cue.startMs)} --> ${evidenceCueTime(cue.endMs)}\n${cue.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}\n`).join("\n")}`;
}

export function activeCueIndexes(cues: readonly EvidenceCue[], timeSeconds: number): number[] {
  const timeMs = timeSeconds * 1000;
  return cues.flatMap(({ startMs, endMs }, i) => (startMs <= timeMs && timeMs < endMs ? [i] : []));
}
