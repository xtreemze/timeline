import { sha256Blob } from "./evidence-store.ts";
import {
  chooseProjectFolder,
  inspectProjectSource,
  type LinkedProject,
  type ProjectSource,
  type ProjectSourceUpdate,
  projectPath,
  projectUrl,
  readLinkedProject,
  requestProjectFolderAccess,
  saveLinkedProject,
  startupMayOpen,
  supportsProjectFolder,
} from "./project-source.ts";

interface ProjectSourceHost {
  open(file: File, options: { automatic: boolean; canApply: () => boolean }): Promise<boolean>;
  snapshot(): string;
  empty(): boolean;
  status(message: string): void;
  closeMenu(): void;
  restoreFocus(): void;
  startupUrl?: string;
}

const CHECK_INTERVAL = 60_000;

export function installProjectSourcePanel(
  dialog: HTMLDialogElement,
  trigger: HTMLButtonElement,
  host: ProjectSourceHost,
) {
  const element = <T extends HTMLElement>(id: string) => {
    const node = dialog.querySelector<T>(`#${id}`);
    if (!node) throw new Error(`Missing project source control ${id}.`);
    return node;
  };
  const current = element<HTMLElement>("linked-project-name");
  const message = element<HTMLElement>("linked-project-status");
  const path = element<HTMLInputElement>("linked-project-path");
  const url = element<HTMLInputElement>("linked-project-url");
  const folderControls = element<HTMLElement>("linked-project-folder-controls");
  const folderButton = element<HTMLButtonElement>("linked-project-folder");
  const urlForm = element<HTMLFormElement>("linked-project-url-form");
  const urlButton = element<HTMLButtonElement>("linked-project-url-button");
  const checkButton = element<HTMLButtonElement>("linked-project-check");
  const applyButton = element<HTMLButtonElement>("linked-project-apply");
  const unlinkButton = element<HTMLButtonElement>("linked-project-unlink");

  let linked: LinkedProject | null = null;
  let pending: ProjectSourceUpdate | null = null;
  let operation: AbortController | null = null;
  let generation = 0;
  let writes = Promise.resolve(true);
  folderControls.hidden = !supportsProjectFolder();

  function render(): void {
    const source = linked?.source;
    if (!source) current.textContent = "No linked source";
    else if (source.kind === "folder") current.textContent = `${source.folder.name}/${source.path}`;
    else {
      const address = new URL(source.url);
      current.textContent = `${address.host}${address.pathname}`;
    }
    const busy = operation !== null;
    folderButton.disabled = urlButton.disabled = checkButton.disabled = applyButton.disabled = busy;
    checkButton.hidden = unlinkButton.hidden = !source;
    applyButton.hidden = !pending;
    const label = pending ? "Project source · update available" : "Project source";
    trigger.querySelector("span")?.replaceChildren(label);
    trigger.setAttribute("aria-label", label);
  }

  function report(text: string, announce = false): void {
    message.textContent = text;
    if (announce && !dialog.open) host.status(text);
  }

  function remember(value: LinkedProject | null): Promise<boolean> {
    linked = value;
    pending = null;
    writes = writes
      .then(async () => {
        await saveLinkedProject(value);
        return true;
      })
      .catch(() => {
        report(
          value
            ? "The browser could not save the source. It is available for this session."
            : "The browser could not save the disconnection.",
          true,
        );
        return false;
      });
    render();
    return writes;
  }

  function unlink(): void {
    generation += 1;
    operation?.abort();
    operation = null;
    void remember(null);
    report("Project source disconnected.");
  }

  async function run(
    task: (signal: AbortSignal) => Promise<void>,
    announceErrors = true,
  ): Promise<void> {
    if (operation) return;
    const controller = new AbortController();
    operation = controller;
    report("Checking the project source…");
    render();
    try {
      await task(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted)
        report(
          error instanceof Error ? error.message : "Could not read the project source.",
          announceErrors,
        );
    } finally {
      if (operation === controller) {
        operation = null;
        render();
      }
    }
  }

  async function apply(
    source: ProjectSource,
    update: ProjectSourceUpdate,
    automatic: boolean,
    signal: AbortSignal,
    snapshot: string,
  ): Promise<void> {
    const canApply = () => !signal.aborted && host.snapshot() === snapshot;
    if (!canApply()) return;
    if ((await host.open(update.file, { automatic, canApply })) && !signal.aborted) {
      const workspace = await sha256Blob(new Blob([host.snapshot()]));
      if (signal.aborted) return;
      const saved = await remember({ source, version: update.version, workspace });
      if (signal.aborted || !saved) return;
      report("Linked project opened.");
      if (!automatic && dialog.open) dialog.close();
    } else if (!signal.aborted) report("The project stays open. Check the source to try again.");
  }

  async function check(signal: AbortSignal, startup = false, userCheck = false): Promise<void> {
    const item = linked;
    if (!item) return;
    const snapshot = host.snapshot();
    const empty = host.empty();
    const needsWorkspace = startup && empty;
    if (userCheck && item.source.kind === "folder")
      await requestProjectFolderAccess(item.source.folder);
    const previous = needsWorkspace ? null : (pending?.version ?? item.version);
    const update = await inspectProjectSource(item.source, previous, globalThis.fetch, signal);
    if (signal.aborted) return;
    if (!update || (!needsWorkspace && update.version === item.version)) {
      if (update) pending = null;
      report(pending ? "A project update is available." : "Project source is up to date.");
      return;
    }
    if (startup) {
      const currentHash = await sha256Blob(new Blob([snapshot]));
      if (
        !signal.aborted &&
        startupMayOpen(empty, item.workspace, currentHash) &&
        host.snapshot() === snapshot
      ) {
        pending = update;
        await apply(item.source, update, true, signal, snapshot);
        return;
      }
    }
    pending = update;
    report("A project update is available.", true);
  }

  trigger.addEventListener("click", () => {
    host.closeMenu();
    render();
    dialog.showModal();
  });
  folderButton.addEventListener(
    "click",
    () =>
      void run(async (signal) => {
        const snapshot = host.snapshot();
        const name = projectPath(path.value).join("/");
        let folder: Awaited<ReturnType<typeof chooseProjectFolder>>;
        try {
          folder = await chooseProjectFolder();
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            report("Folder selection cancelled.");
            return;
          }
          throw error;
        }
        if (signal.aborted) return;
        const source: ProjectSource = { kind: "folder", folder, path: name };
        const update = await inspectProjectSource(source, null, globalThis.fetch, signal);
        if (update) await apply(source, update, false, signal, snapshot);
      }),
  );
  urlForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void run(async (signal) => {
      const snapshot = host.snapshot();
      const source: ProjectSource = { kind: "url", url: projectUrl(url.value, location.href).href };
      const update = await inspectProjectSource(source, null, globalThis.fetch, signal);
      if (update) await apply(source, update, false, signal, snapshot);
    });
  });
  checkButton.addEventListener("click", () => void run((signal) => check(signal, false, true)));
  applyButton.addEventListener(
    "click",
    () =>
      void run(async (signal) => {
        if (!linked || !pending) return;
        await apply(linked.source, pending, false, signal, host.snapshot());
      }),
  );
  unlinkButton.addEventListener("click", unlink);
  dialog.addEventListener("close", () => host.restoreFocus());

  const startupGeneration = generation;
  void (async () => {
    let saved: LinkedProject | null | undefined;
    try {
      saved = await readLinkedProject();
    } catch {
      // A configured installation can still load its file when browser storage is unavailable.
    }
    if (startupGeneration !== generation || operation) return;
    if (saved === undefined && host.startupUrl) {
      try {
        const address = projectUrl(host.startupUrl, location.href);
        if (address.origin !== location.origin)
          throw new Error("An installation’s startup file must be served from the same origin.");
        saved = { source: { kind: "url", url: address.href }, version: null, workspace: null };
      } catch (error) {
        report(
          error instanceof Error ? error.message : "The startup project URL is invalid.",
          true,
        );
      }
    }
    linked = saved ?? null;
    render();
    if (linked) await run((signal) => check(signal, true));
  })();
  window.setInterval(() => {
    // A large file without HTTP validators requires transferring every byte to check it.
    if (
      linked &&
      !(pending?.version ?? linked.version)?.startsWith("sha256-blocks:") &&
      document.visibilityState === "visible"
    ) {
      void run((signal) => check(signal), false);
    }
  }, CHECK_INTERVAL);
  render();
  return {
    unlinkIfLinked: () => {
      if (linked || operation) unlink();
      else generation += 1;
    },
  };
}
