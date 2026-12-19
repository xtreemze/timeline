import {
  activeCueIndexes,
  type EvidenceCue,
  evidenceCueTime,
  MAX_TRANSCRIPT_BYTES,
  readWebVtt,
  writeWebVtt,
} from "../evidence-transcript.ts";

export function createEvidenceTranscriptView(src: string, title: string): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "evidence-transcript-view";
  const audio = document.createElement("audio");
  audio.src = src;
  audio.controls = true;
  audio.preload = "metadata";
  audio.setAttribute("aria-label", title);
  const label = document.createElement("label");
  label.textContent = "Edit WebVTT transcript";
  const draft = document.createElement("textarea");
  draft.rows = 7;
  draft.maxLength = MAX_TRANSCRIPT_BYTES;
  draft.value = "WEBVTT\n\n";
  label.append(draft);
  const fileLabel = document.createElement("label");
  fileLabel.textContent = "Import WebVTT";
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".vtt,text/vtt";
  fileLabel.append(file);
  const apply = document.createElement("button");
  apply.type = "button";
  apply.textContent = "Apply edited cues";
  const exportButton = document.createElement("button");
  exportButton.type = "button";
  exportButton.textContent = "Export WebVTT";
  exportButton.disabled = true;
  const hint = document.createElement("p");
  hint.textContent =
    "Edit cue text or times relative to the recording. Nothing is saved unless you export it.";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const list = document.createElement("ol");
  list.setAttribute("aria-label", "Transcript cues");
  let cues: EvidenceCue[] = [];
  let buttons: HTMLButtonElement[] = [];
  let active: number[] = [];
  const track = () => {
    const next = activeCueIndexes(cues, audio.currentTime);
    for (const index of active)
      if (!next.includes(index)) buttons[index]?.removeAttribute("aria-current");
    for (const index of next)
      if (!active.includes(index)) buttons[index]?.setAttribute("aria-current", "true");
    active = next;
  };
  for (const type of ["timeupdate", "seeking", "seeked", "loadedmetadata"])
    audio.addEventListener(type, track);
  function accept(value: string) {
    try {
      const proposed = readWebVtt(value);
      if (
        Number.isFinite(audio.duration) &&
        proposed.some((cue) => cue.endMs / 1000 > audio.duration + 0.001)
      ) {
        throw new Error("A cue extends beyond the audio duration.");
      }
      cues = proposed;
      active = [];
      list.replaceChildren();
      buttons = cues.map((cue) => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${evidenceCueTime(cue.startMs)}  ${cue.text}`;
        button.addEventListener("click", () => {
          if (!Number.isFinite(audio.duration) || cue.startMs / 1000 >= audio.duration) {
            status.textContent = "The audio isn’t ready or this cue is outside the recording.";
            return;
          }
          audio.currentTime = cue.startMs / 1000;
          track();
        });
        row.append(button);
        list.append(row);
        return button;
      });
      draft.value = writeWebVtt(cues);
      exportButton.disabled = cues.length === 0;
      track();
      status.textContent = `${cues.length} cues applied.`;
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : "Could not read the transcript.";
    }
  }
  apply.addEventListener("click", () => accept(draft.value));
  let revision = 0;
  draft.addEventListener("input", () => {
    revision++;
  });
  apply.addEventListener("click", () => {
    revision++;
  });
  file.addEventListener("change", () => {
    const selected = file.files?.item(0);
    file.value = "";
    if (!selected) return;
    if (selected.size > MAX_TRANSCRIPT_BYTES) {
      status.textContent = "Transcript exceeds 256 KB.";
      return;
    }
    const version = ++revision;
    void selected.text().then(
      (text) => {
        if (version === revision && panel.isConnected) accept(text);
      },
      () => {
        if (version === revision && panel.isConnected)
          status.textContent = "Could not read the local file.";
      },
    );
  });
  exportButton.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([writeWebVtt(cues)], { type: "text/vtt" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "reviewed-transcript.vtt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  panel.append(audio, hint, fileLabel, label, apply, exportButton, status, list);
  return panel;
}
