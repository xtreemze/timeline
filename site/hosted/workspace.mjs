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
let frame;
let channel;
let monitor;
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
          setFragment("#/interactive/1/" + snapshot.digest + "/" + hash.slice(9));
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
  monitor = setInterval(async () => {
    try {
      if ((await transfer.defaultKey()) !== snapshot.projectKey) throw new Error("Access changed");
    } catch (error) {
      if (frame !== active) return;
      clearTransfer();
      el("project-key").value = "";
      if (error instanceof HostedError && error.status === 401) await auth.clearSession();
      render();
      status(
        auth.isAuthenticated()
          ? "Project access could not be verified. Check your access before retrying."
          : "Session expired. Sign in again.",
      );
    }
  }, 60000);
}
async function afterLogin() {
  if (!interactive || isReadingLink(location.hash)) {
    status("Signed in. Enter a project key.");
    return;
  }
  status("Checking project access…");
  const target = interactivePattern.exec(location.hash);
  preview = await transfer.loadDefault();
  if (target && target[1] !== preview.digest) {
    clearTransfer();
    status("This link does not match the authorized revision. Request a current link.");
    return;
  }
  el("project-key").value = preview.projectKey;
  startInteractive(preview, target?.[2]);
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
function saveReturnView() {
  try {
    if (bookmark(location.hash)) sessionStorage.setItem(returnKey, location.hash);
    else sessionStorage.removeItem(returnKey);
  } catch {
    // Storage may be disabled. Sign-in remains available without view restoration.
  }
}

function takeReturnView() {
  try {
    const hash = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    return bookmark(hash) ? hash : "";
  } catch {
    return "";
  }
}

function setFragment(hash) {
  history.replaceState(history.state, "", location.pathname + hash);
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
    el("project-key").value = "";
    status("Signing out…");
    render();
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
  action(async () => {
    clearTransfer(true);
    status("Verifying central snapshot…");
    preview = await transfer.load(el("project-key").value);
    const matched = await openReading();
    status(
      matched
        ? "Central revision loaded. Read the preview or download the full project."
        : "This link does not match the loaded revision. Showing the first section.",
    );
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
globalThis.addEventListener("pagehide", () => {
  clearTransfer(true);
  el("project-key").value = "";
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
    const incoming = bookmark(location.hash) ? location.hash : "";
    const signedIn = await auth.initialize();
    const pending = takeReturnView();
    if (incoming || (signedIn && pending)) setFragment(incoming || pending);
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
