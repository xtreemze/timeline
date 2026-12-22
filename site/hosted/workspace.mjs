import {
  createAuthSession,
  createReadingView,
  createTransferSession,
  HostedError,
  isReadingLink,
  parseConfig,
} from "./hosted-client.mjs";
import Keycloak from "./vendor/keycloak.js";

const el = (id) => document.getElementById(id);
const status = (message) => {
  el("status").textContent = message;
};
const setText = (id, value) => {
  el(id).textContent = String(value);
};
const MAX_BYTES = 32 * 1024 * 1024;
let auth;
let transfer;
let preview = null;
let review = null;
let busy = false;

let interactive = false;
let catalog = null;
const RESUME_STORAGE = "lum:hosted:device-resume:v1";
function rememberedProject() {
  try {
    const id = localStorage.getItem(RESUME_STORAGE);
    const match = catalog?.projects.find(({ resumeId }) => resumeId === id);
    if (id && catalog && !match) localStorage.removeItem(RESUME_STORAGE);
    return match?.projectKey;
  } catch {
    return undefined;
  }
}
function resumeIdFor(key) {
  return catalog?.projects.find(({ projectKey }) => projectKey === key)?.resumeId;
}
function forgetDeniedResume(resumeId, error) {
  if (
    !resumeId ||
    !(error instanceof HostedError) ||
    (error.status !== 403 && error.status !== 404)
  )
    return;
  try {
    // Another tab may have saved a different project while the request was pending.
    if (localStorage.getItem(RESUME_STORAGE) === resumeId) localStorage.removeItem(RESUME_STORAGE);
  } catch {
    // Storage may be disabled; access remains denied.
  }
}
function rememberProject(key) {
  const resumeId = resumeIdFor(key);
  if (!resumeId) return true;
  try {
    localStorage.setItem(RESUME_STORAGE, resumeId);
    return true;
  } catch {
    return false;
  }
}
let frame;
let channel;
let monitor;
let rechecking = false;
let pinnedView = false;
const interactivePattern = /^#\/interactive\/1\/([a-f0-9]{64})\/([A-Za-z0-9_-]{1,8100})$/;
const bookmark = (hash) => isReadingLink(hash) || interactivePattern.test(hash);
function closeInteractive() {
  clearInterval(monitor);
  channel?.close();
  channel = undefined;
  frame?.remove();
  frame = undefined;
  el("interactive-stage").hidden = true;
  el("back-workspace").hidden = true;
  el("workspace").hidden = false;
}
function startInteractive(snapshot, token) {
  closeInteractive();
  frame = document.createElement("iframe");
  frame.id = "interactive-reader";
  frame.title = "Interactive project";
  frame.referrerPolicy = "no-referrer";
  frame.src = "./interactive/lum/";
  const active = frame;
  frame.addEventListener(
    "load",
    () => {
      if (active !== frame || preview !== snapshot || !auth.isAuthenticated()) return;
      if (active.contentWindow.location.href !== new URL("./interactive/lum/", location.href).href)
        return;
      const pair = new MessageChannel();
      channel = pair.port1;
      channel.onmessage = (event) => {
        if (active !== frame || preview !== snapshot) return;
        const hash = event.data;
        if (typeof hash === "string" && /^#\/view\/1\/[A-Za-z0-9_-]{1,8100}$/.test(hash)) {
          setFragment("#/interactive/1/" + snapshot.digest + "/" + hash.slice(9), !pinnedView);
        } else if (hash === "failed") {
          clearTransfer();
          render();
          status("Interactive project validation failed. Request a current link.");
        }
      };
      active.contentWindow.postMessage(
        { type: "lum.verified", document: snapshot.document, digest: snapshot.digest, token },
        location.origin,
        [pair.port2],
      );
    },
    { once: true },
  );
  el("workspace").hidden = true;
  el("back-workspace").hidden = false;
  el("interactive-stage").hidden = false;
  el("interactive-stage").append(frame);
  monitor = setInterval(() => {
    if (!document.hidden) void recheckActive();
  }, 60000);
}

async function recheckActive() {
  const active = frame;
  const snapshot = preview;
  if (!active || !snapshot || !auth?.isAuthenticated() || rechecking || busy) return;
  const resumeId = resumeIdFor(snapshot.projectKey);
  rechecking = true;
  try {
    if (!catalog) {
      // Compatibility with a hosted server predating the account catalog.
      if ((await transfer.defaultKey()) !== snapshot.projectKey)
        throw new HostedError("Project access changed.");
      return;
    }
    const meta = await transfer.revision(snapshot.projectKey);
    if (frame !== active) return;
    if (meta.revision === snapshot.revision && meta.digest === snapshot.digest) return;
    if (pinnedView) {
      clearTransfer(true);
      render();
      status("This link does not match the authorized revision. Request a current link.");
      return;
    }
    closeInteractive();
    setFragment("");
    status("Verifying the newer hosted revision…");
    await action(() => openProject(snapshot.projectKey));
  } catch (error) {
    if (frame !== active) return;
    forgetDeniedResume(resumeId, error);
    clearTransfer();
    el("project-key").value = "";
    catalog = null;
    if (error instanceof HostedError && error.status === 401) await auth.clearSession();
    render();
    status(
      auth.isAuthenticated()
        ? "Project access could not be verified. Reload the workspace to try again."
        : "Session expired. Sign in again.",
    );
  } finally {
    rechecking = false;
  }
}

async function openProject(key, { remember = false } = {}) {
  const hash = location.hash;
  const target = interactivePattern.exec(hash);
  const localView = history.state?.lumHostedResumeHash === hash;
  status("Verifying central snapshot…");
  const resumeId = resumeIdFor(key);
  const snapshot = await transfer.load(key).catch((error) => {
    forgetDeniedResume(resumeId, error);
    throw error;
  });
  if (target && target[1] !== snapshot.digest && !localView) {
    clearTransfer(true);
    status(
      "This link does not match the authorized revision. Choose its project or request a current link.",
    );
    return;
  }
  preview = snapshot;
  el("project-key").value = snapshot.projectKey;
  if (preview !== snapshot || !auth.isAuthenticated()) return;
  // Save only an explicit, successfully opened project; never write a server preference.
  const saved = !remember || rememberProject(key);
  if (target && target[1] !== snapshot.digest) setFragment("");
  if (interactive && !isReadingLink(hash)) {
    pinnedView = Boolean(target && !localView);
    status(
      saved
        ? "Current hosted revision verified."
        : "Revision verified. Could not save your project preference.",
    );
    startInteractive(snapshot, target?.[1] === snapshot.digest ? target[2] : undefined);
  } else {
    const matched = await openReading();
    status(
      !matched
        ? "This link does not match the loaded revision. Showing the first section."
        : saved
          ? "Current hosted revision verified."
          : "Revision verified. Could not save your project preference.",
    );
  }
}

async function afterLogin() {
  status("Checking project access…");
  try {
    catalog = await transfer.listProjects();
  } catch (error) {
    if (!(error instanceof HostedError && error.status === 404)) throw error;
    catalog = null;
  }
  if (catalog) {
    const key =
      rememberedProject() ??
      (catalog.projects.length === 1 ? catalog.projects[0].projectKey : null);
    if (key) await openProject(key);
    else
      status(
        catalog.projects.length
          ? "Choose a saved project to continue."
          : "No hosted projects are available to this account.",
      );
  } else if (interactive && !isReadingLink(location.hash)) {
    await openProject(await transfer.defaultKey());
  } else {
    status("Signed in. Enter a project key.");
  }
}
el("back-workspace").addEventListener("click", () => {
  closeInteractive();
  if (preview) void openReading();
  render();
});
let reading;
let section = 0;
let page = 0;

// Keep only a validated view fragment across the identity provider's fragment callback.
const returnKey = "lum.hosted.return-view.v1";
function saveReturnView({ keepPending = false } = {}) {
  try {
    if (bookmark(location.hash)) {
      sessionStorage.setItem(
        returnKey,
        JSON.stringify({
          hash: location.hash,
          resume: history.state?.lumHostedResumeHash === location.hash,
        }),
      );
    } else if (!keepPending) {
      sessionStorage.removeItem(returnKey);
    }
  } catch {
    // Storage may be disabled. Sign-in remains available without view restoration.
  }
}

function takeReturnView() {
  try {
    const value = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    const saved = value ? JSON.parse(value) : null;
    return saved && bookmark(saved.hash) ? saved : null;
  } catch {
    return null;
  }
}

function setFragment(hash, resume = false) {
  history.replaceState({ lumHostedResumeHash: resume ? hash : null }, "", location.pathname + hash);
}

async function updateLink() {
  const view = reading;
  const start = section;
  const offset = page;
  const hash = await view.fragment(start, offset);
  if (hash && view === reading && section === start && page === offset) setFragment(hash);
}

function showReadingPage() {
  const part = reading?.page(section, page);
  el("hosted-reader").hidden = !part;
  setText("reading-title", part?.title ?? "");
  setText("reading-description", part?.description ?? "");
  setText("reading-position", "");
  const entries = el("reading-entries");
  entries.replaceChildren();
  if (!part) return;
  setText(
    "reading-position",
    `Section ${section + 1} of ${reading.sections} · Page ${page + 1} of ${part.pages}`,
  );
  entries.start = part.start;
  for (const entry of part.entries) {
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = entry.title;
    const refs = document.createElement("p");
    refs.textContent = entry.sources.length
      ? "Sources · " +
        entry.sources.join(" · ") +
        (entry.remaining ? ` · ${entry.remaining} more in file` : "")
      : "No direct source listed";
    row.append(title);
    if (entry.context) {
      const context = document.createElement("p");
      context.textContent = entry.context;
      row.append(context);
    }
    row.append(refs);
    entries.append(row);
  }
  el("previous-section").disabled = section === 0;
  el("next-section").disabled = section + 1 >= reading.sections;
  el("previous-page").disabled = page === 0;
  el("next-page").disabled = page + 1 >= part.pages;
  for (const id of ["previous-page", "next-page"]) el(id).hidden = part.pages === 1;
  for (const id of ["previous-section", "next-section"]) el(id).hidden = reading.sections === 1;
}

async function openReading() {
  const hash = isReadingLink(location.hash) ? location.hash : "";
  const view = createReadingView(preview.document.project, preview.digest);
  reading = view;
  const target = await view.resolve(hash);
  if (view !== reading) return false;
  section = target?.section ?? 0;
  page = target?.page ?? 0;
  showReadingPage();
  el("reading-title").focus();
  await updateLink();
  return !hash || Boolean(target);
}

globalThis.addEventListener("hashchange", async () => {
  if (interactive && interactivePattern.test(location.hash) && auth?.isAuthenticated()) {
    clearTransfer(true);
    await action(afterLogin);
    return;
  }
  const view = reading;
  const hash = location.hash;
  if (!view || !isReadingLink(hash)) return;
  const target = await view.resolve(hash);
  if (view !== reading || hash !== location.hash) return;
  if (!target) {
    status("This link does not match the loaded revision.");
    await updateLink();
    return;
  }
  section = target.section;
  page = target.page;
  showReadingPage();
  el("reading-title").focus();
});

for (const [direction, delta] of [
  ["previous", -1],
  ["next", 1],
]) {
  for (const unit of ["section", "page"]) {
    el(direction + "-" + unit).addEventListener("click", () => {
      if (!reading) return;
      if (unit === "section") {
        section += delta;
        page = 0;
      } else page += delta;
      showReadingPage();
      void updateLink();
      el("reading-title").focus();
    });
  }
}

el("clear-preview").addEventListener("click", () => {
  clearTransfer();
  render();
  status("Preview cleared.");
  el("project-key").focus();
});

function render() {
  el("clear-preview").disabled = busy;
  const signedIn = auth?.isAuthenticated() === true;
  el("sign-in").hidden = signedIn;
  el("sign-in").disabled = !auth || busy;
  el("sign-out").hidden = !signedIn;
  el("sign-out").disabled = busy;
  el("manage-account").hidden = !signedIn;
  el("saved-project-form").hidden = !signedIn || !catalog?.projects.length;
  el("project-form").hidden = Boolean(catalog);
  const picker = el("saved-project");
  const selected = preview?.projectKey ?? (picker.value || rememberedProject());
  picker.replaceChildren();
  if (signedIn && catalog) {
    const prompt = document.createElement("option");
    prompt.value = "";
    prompt.textContent = "Choose a project";
    prompt.disabled = true;
    picker.append(prompt);
    for (const { projectKey } of catalog.projects) {
      const option = document.createElement("option");
      option.value = projectKey;
      option.textContent = projectKey;
      picker.append(option);
    }
    picker.value = catalog.projects.some(({ projectKey }) => projectKey === selected)
      ? selected
      : "";
  }
  picker.disabled = !signedIn || busy;
  el("open-saved-project").disabled = !signedIn || busy;
  el("project-key").disabled = !signedIn || busy;
  el("load").disabled = !signedIn || busy;
  el("central").hidden = !preview;
  el("candidate").hidden = !preview;
  el("download").disabled = !signedIn || busy || !preview;
  el("project-file").disabled = !signedIn || busy || !preview;
  el("stage").disabled = !signedIn || busy || !preview || !el("project-file").files?.length;
  el("review").hidden = !review;
  el("confirm").disabled = !signedIn || busy || !review;
  el("commit").disabled = !signedIn || busy || !review || !el("confirm").checked;
  if (preview) {
    setText("central-key", preview.projectKey);
    setText("central-revision", preview.revision);
    setText("central-saved", preview.savedAt);
    setText("central-digest", preview.digest);
  } else {
    // Removed from the page, not merely hidden after logout or rejected access.
    for (const id of ["central-key", "central-revision", "central-saved", "central-digest"])
      setText(id, "");
  }
  el("review-counts").replaceChildren();
  if (review) {
    setText("review-revision", review.expectedRevision);
    setText("review-base", review.previousDigest);
    setText("review-digest", review.digest);
    for (const [collection, count] of Object.entries(review.previous)) {
      const row = document.createElement("tr");
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = collection;
      row.append(heading);
      for (const value of [count, review.candidate[collection]]) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.append(cell);
      }
      el("review-counts").append(row);
    }
  } else {
    for (const id of ["review-revision", "review-base", "review-digest"]) setText(id, "");
  }
}

function dropReview() {
  review = null;
  transfer?.clearCandidate();
  el("confirm").checked = false;
}

function clearTransfer(keepLink = false) {
  closeInteractive();
  if (!keepLink) {
    takeReturnView();
    if (bookmark(location.hash)) setFragment("");
  }
  transfer?.reset();
  reading = undefined;
  showReadingPage();
  preview = null;
  review = null;
  el("project-file").value = "";
  el("confirm").checked = false;
}

async function action(work) {
  if (busy) return;
  busy = true;
  render();
  try {
    await work();
  } catch (error) {
    // Do not display server payloads, token objects or incidental case data.
    if (error instanceof HostedError && error.status === 401) {
      await auth?.clearSession();
      catalog = null;
      clearTransfer();
      el("project-key").value = "";
    }
    preview = transfer?.snapshot() || null;
    status(
      error instanceof HostedError
        ? error.message
        : "The operation could not be verified. Reload the central revision before retrying.",
    );
  } finally {
    busy = false;
    render();
  }
}

el("sign-in").addEventListener("click", () =>
  action(async () => {
    status("Opening identity provider…");
    saveReturnView();
    await auth.signIn();
    if (auth.isAuthenticated()) {
      takeReturnView();
      await afterLogin();
    }
  }),
);
el("sign-out").addEventListener("click", () =>
  action(async () => {
    clearTransfer();
    catalog = null;
    el("project-key").value = "";
    status("Signing out…");
    render();
    try {
      localStorage.removeItem(RESUME_STORAGE);
    } catch {
      /* Storage unavailable. */
    }
    await auth.signOut();
    status("Signed out.");
  }),
);
el("project-key").addEventListener("input", () => {
  clearTransfer(!preview);
  status("Load the selected project.");
  render();
});
el("project-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const key = el("project-key").value;
  action(async () => {
    clearTransfer(true);
    await openProject(key);
  });
});
el("saved-project-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const key = el("saved-project").value;
  if (!catalog?.projects.some(({ projectKey }) => projectKey === key)) return;
  action(async () => {
    const local = history.state?.lumHostedResumeHash === location.hash;
    clearTransfer(!local);
    await openProject(key, { remember: true });
  });
});
el("download").addEventListener("click", () =>
  action(async () => {
    const snapshot = transfer.snapshot();
    if (!snapshot) return;
    // Download the exact document, not the database revision wrapper.
    const blob = new Blob([JSON.stringify(snapshot.document, null, 2) + "\n"], {
      type: "application/vnd.lum.project+json",
    });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = snapshot.projectKey + ".r" + snapshot.revision + ".lum.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    status("Project download requested. Open it explicitly in your trusted local Lūm workspace.");
  }),
);
el("project-file").addEventListener("change", () => {
  dropReview();
  render();
});
el("stage").addEventListener("click", () =>
  action(async () => {
    dropReview();
    const file = el("project-file").files?.[0];
    if (!file || file.size > MAX_BYTES)
      throw new HostedError("Select a .lum.json file within the 32 MiB limit.");
    review = await transfer.stage(await file.text());
    status("Review the exact candidate and target revision. No data has been uploaded.");
  }),
);
el("confirm").addEventListener("change", render);
el("commit").addEventListener("click", () =>
  action(async () => {
    if (!review || !el("confirm").checked) return;
    status("Submitting the reviewed candidate for server validation…");
    try {
      preview = await transfer.commit();
      setFragment("");
      await openReading();
      status("Central revision saved and digest verified.");
    } catch (error) {
      clearTransfer();
      throw error;
    } finally {
      dropReview();
      el("project-file").value = "";
    }
  }),
);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void recheckActive();
});
globalThis.addEventListener("online", () => {
  if (!document.hidden) void recheckActive();
});

globalThis.addEventListener("pagehide", () => {
  clearTransfer(true);
  catalog = null;
  el("saved-project").replaceChildren();
  el("project-key").value = "";
  render();
});
globalThis.addEventListener("pageshow", (event) => {
  if (event.persisted) globalThis.location.reload();
});

async function initialize() {
  try {
    if (!globalThis.isSecureContext)
      throw new HostedError("A trusted HTTPS connection is required.");
    const response = await fetch("./config.json", {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new HostedError("Hosted workspace is not configured on this origin.");
    const config = parseConfig(await response.json(), globalThis.location.href);
    auth = createAuthSession({ config, KeycloakClass: Keycloak });
    interactive = config.interactive === true;
    const incoming = bookmark(location.hash)
      ? {
          hash: location.hash,
          resume: history.state?.lumHostedResumeHash === location.hash,
        }
      : null;
    saveReturnView({ keepPending: true });
    const signedIn = await auth.initialize();
    const pending = incoming || takeReturnView();
    if (incoming) takeReturnView();
    if (pending) setFragment(pending.hash, pending.resume);
    transfer = createTransferSession({ config, getAccessToken: () => auth.getAccessToken() });
    el("manage-account").href = config.issuer + "/account/";
    if (config.workspacePath) {
      el("open-workspace").href = config.workspacePath;
      el("open-workspace").hidden = false;
    }
    if (signedIn) await action(afterLogin);
    else status("Sign in to access your private project.");
  } catch {
    auth = undefined;
    transfer = undefined;
    status(
      "Hosted workspace is unavailable. Verify the trusted HTTPS deployment and identity-provider settings.",
    );
  }
  render();
}

await initialize();
