import { expect, test } from "@playwright/test";

test("reviews an edited transcript from the audio evidence deck", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    const modulePath = "/components/occurrence-media-deck.ts";
    const wav = new Uint8Array(44 + 64000);
    const view = new DataView(wav.buffer);
    for (const [offset, text] of [
      [0, "RIFF"],
      [8, "WAVEfmt "],
      [36, "data"],
    ] as const) {
      wav.set(new TextEncoder().encode(text), offset);
    }
    view.setUint32(4, wav.length - 8, true);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    view.setUint32(40, 64000, true);
    const { LuumOccurrenceDeckElement } = await import(modulePath);
    const deck = new LuumOccurrenceDeckElement();
    deck.setDeck({
      occurrenceId: "synthetic",
      frames: [
        { kind: "audio", blob: new Blob([wav], { type: "audio/wav" }), alt: "Synthetic evidence" },
      ],
    });
    document.body.append(deck);
  });
  await page.getByRole("button", { name: "Review audio transcript" }).click();
  const dialog = page.getByRole("dialog", { name: "Synthetic evidence" });
  await expect(dialog).toBeVisible();
  const wav = dialog.locator("audio");
  await expect.poll(() => wav.evaluate((node: HTMLAudioElement) => node.duration)).toBe(4);
  // Exercise late metadata without nondeterministic decoding or an external server.
  await wav.evaluate((node) =>
    Object.defineProperty(node, "duration", { configurable: true, value: Number.NaN }),
  );
  await dialog.getByLabel("Import WebVTT").setInputFiles({
    name: "too-long.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from("WEBVTT\n\n00:01.000 --> 00:09.000\nToo long\n"),
  });
  await expect(dialog.getByRole("button", { name: /Too long/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Export WebVTT" })).toBeDisabled();
  await wav.evaluate((node) => {
    Reflect.deleteProperty(node, "duration");
    node.dispatchEvent(new Event("loadedmetadata"));
  });
  await expect(dialog.getByRole("status")).toContainText("beyond the audio duration");
  await expect(dialog.getByRole("button", { name: "Export WebVTT" })).toBeDisabled();
  await dialog.getByLabel("Import WebVTT").setInputFiles({
    name: "synthetic.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from("WEBVTT\n\n00:00.500 --> 00:01.500\nImported line\n"),
  });
  await expect(dialog.getByRole("button", { name: /Imported line/ })).toBeVisible();
  const draft = dialog.getByLabel("Edit WebVTT transcript");
  await draft.fill("WEBVTT\n\n00:01.000 --> 00:02.500\nReviewed line\n");
  await dialog.getByRole("button", { name: "Apply edited cues" }).click();
  const cue = dialog.getByRole("button", { name: /Reviewed line/ });
  await cue.focus();
  await cue.press("Enter");
  await expect(cue).toHaveAttribute("aria-current", "true");
  await expect.poll(() => wav.evaluate((node: HTMLAudioElement) => node.currentTime)).toBe(1);
  expect(await wav.evaluate((node: HTMLAudioElement) => node.paused)).toBe(true);
  await wav.evaluate((node: HTMLAudioElement) => {
    node.currentTime = 1.25;
  });
  await dialog.getByRole("button", { name: "Set selected cue start to playhead" }).click();
  await expect(draft).toHaveValue(/00:00:01.250 --> 00:00:02.500/);
  await wav.evaluate((node: HTMLAudioElement) => {
    node.currentTime = 2.75;
  });
  await dialog.getByRole("button", { name: "Set selected cue end to playhead" }).click();
  await expect(draft).toHaveValue(/00:00:01.250 --> 00:00:02.750/);
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export WebVTT" }).click();
  expect((await downloading).suggestedFilename()).toBe("reviewed-transcript.vtt");
  await draft.fill("invalid draft");
  await dialog.getByRole("button", { name: "Apply edited cues" }).click();
  await expect(dialog.getByRole("status")).toContainText("WEBVTT");
  await expect(cue).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
