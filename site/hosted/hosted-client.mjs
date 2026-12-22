const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
const PROJECT_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const HEX_DIGEST = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();

export class HostedError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "HostedError";
    this.status = status;
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function secureUrl(value) {
  if (typeof value !== "string") throw new HostedError("Invalid hosted configuration.");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new HostedError("Hosted workspace requires an exact HTTPS URL.");
  }
  return url;
}

/** Deployment-owned, non-secret configuration; no config fields come from URL parameters. */
export function parseConfig(raw, pageUrl) {
  if (!isRecord(raw)) throw new HostedError("Invalid hosted configuration.");
  const app = secureUrl(raw.appOrigin);
  const issuer = secureUrl(raw.issuer);
  const page = new URL(pageUrl);
  const redirectUri = app.origin + "/hosted/";
  if (
    raw.appOrigin !== app.origin ||
    page.origin !== app.origin ||
    page.pathname !== "/hosted/" ||
    issuer.pathname !== "/realms/lum" ||
    raw.issuer !== issuer.origin + issuer.pathname
  ) {
    throw new HostedError(
      "Issuer, app origin or callback does not match the hosted configuration.",
    );
  }
  let workspacePath = null;
  if (raw.workspacePath != null) {
    if (
      typeof raw.workspacePath !== "string" ||
      !/^\/[A-Za-z0-9._/-]*\/$/.test(raw.workspacePath) ||
      raw.workspacePath.includes("//") ||
      raw.workspacePath.split("/").includes("..")
    ) {
      throw new HostedError("Workspace path must be a same-origin local directory.");
    }
    const workspace = secureUrl(new URL(raw.workspacePath, app.origin).href);
    if (workspace.origin !== app.origin || workspace.pathname === "/hosted/") {
      throw new HostedError("Workspace path must be a separate same-origin directory.");
    }
    workspacePath = workspace.pathname;
  }
  return Object.freeze({
    appOrigin: app.origin,
    issuer: raw.issuer,
    authUrl: issuer.origin,
    redirectUri,
    workspacePath,
    ...(raw.interactive === true ? { interactive: true } : {}),
  });
}

/** Official Keycloak client owns state, nonce, PKCE verifier and token refresh. */
export function createAuthSession({ config, KeycloakClass }) {
  const identity = new KeycloakClass({ url: config.authUrl, realm: "lum", clientId: "lum-web" });
  return Object.freeze({
    async initialize() {
      return identity.init({
        onLoad: "check-sso",
        flow: "standard",
        pkceMethod: "S256",
        useNonce: true,
        responseMode: "fragment",
        checkLoginIframe: false,
        redirectUri: config.redirectUri,
      });
    },
    isAuthenticated: () => identity.authenticated === true,
    async signIn() {
      await identity.login({ redirectUri: config.redirectUri });
    },
    async getAccessToken() {
      if (!identity.authenticated) throw new HostedError("Please sign in first.", 401);
      try {
        await identity.updateToken(30);
      } catch {
        await identity.clearToken();
        throw new HostedError("Session expired. Please sign in again.", 401);
      }
      if (!identity.authenticated || !identity.token)
        throw new HostedError("Please sign in again.", 401);
      return identity.token;
    },
    async signOut() {
      try {
        // POST prevents an ID-token hint from appearing in the navigation URL.
        await identity.logout({ redirectUri: config.redirectUri, logoutMethod: "POST" });
      } finally {
        await identity.clearToken();
      }
    },
    async clearSession() {
      await identity.clearToken();
    },
  });
}

// Encode object keys in lexicographic order without relying on JS's integer-key ordering.
function canonicalJson(value, depth = 0) {
  if (depth > 64) throw new HostedError("Project document is too deep.");
  if (typeof value === "number" && !Number.isFinite(value))
    throw new HostedError("Project contains a nonfinite number.");
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return "[" + value.map((item) => canonicalJson(item, depth + 1)).join(",") + "]";
  return (
    "{" +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key], depth + 1))
      .join(",") +
    "}"
  );
}

export async function documentDigest(document) {
  const bytes = encoder.encode(canonicalJson(document));
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function checkProjectKey(key) {
  if (typeof key !== "string" || !PROJECT_KEY.test(key))
    throw new HostedError("Invalid project key.");
}

function checkDocument(document, key) {
  if (!isRecord(document) || document.projectKey !== key || !isRecord(document.project)) {
    throw new HostedError("Document project key does not match the selected project key.");
  }
}

async function parseResponse(response) {
  if (!response.ok) {
    if (response.status === 401) throw new HostedError("Session expired. Sign in again.", 401);
    if (response.status === 403)
      throw new HostedError("This operation is not permitted for your project grant.", 403);
    if (response.status === 404) throw new HostedError("Project not found or not available.", 404);
    if (response.status === 409)
      throw new HostedError(
        "Revision conflict. Load the current central revision and review again.",
        409,
      );
    if (response.status === 422)
      throw new HostedError("The server rejected the project validation.", 422);
    throw new HostedError(
      "The hosted API rejected the request. Load the project again.",
      response.status,
    );
  }
  if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") || "")) {
    throw new HostedError("Unexpected hosted response format.");
  }
  if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES || !response.body) {
    throw new HostedError("Hosted response exceeds the transfer limit or is empty.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES)
        throw new HostedError("Hosted response exceeds the transfer limit.");
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function checkRevision(raw, key) {
  if (
    !isRecord(raw) ||
    raw.projectKey !== key ||
    !Number.isSafeInteger(raw.revision) ||
    raw.revision < 1 ||
    typeof raw.savedAt !== "string" ||
    !Number.isFinite(Date.parse(raw.savedAt)) ||
    !(typeof raw.digest === "string" && HEX_DIGEST.test(raw.digest))
  ) {
    throw new HostedError("Malformed central snapshot or revision.");
  }
}

async function verifySnapshot(raw, key) {
  checkRevision(raw, key);
  checkDocument(raw.document, key);
  if ((await documentDigest(raw.document)) !== raw.digest)
    throw new HostedError("Central snapshot digest does not match the document.");
  return raw;
}

function summary(document) {
  return Object.fromEntries(
    [
      "entities",
      "relationships",
      "occurrences",
      "trajectories",
      "places",
      "sources",
      "stories",
      "categories",
    ].map((key) => [key, Array.isArray(document.project[key]) ? document.project[key].length : 0]),
  );
}

/** Only an explicitly loaded central revision and explicitly staged file can be committed. */
export function createTransferSession({ config, getAccessToken, fetchImpl = globalThis.fetch }) {
  let current = null;
  let staged = null;
  let generation = 0;
  let busy = false;

  function reset() {
    generation++;
    current = null;
    staged = null;
  }

  function projectPath(key, resource) {
    checkProjectKey(key);
    return "/v1/projects/" + encodeURIComponent(key) + "/" + resource;
  }

  async function request(path, method, body, noContent = false) {
    const token = await getAccessToken();
    if (typeof token !== "string" || !token || /\s/.test(token))
      throw new HostedError("Sign in again.", 401);
    const response = await fetchImpl(config.appOrigin + path, {
      method,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
      signal: AbortSignal.timeout(60000),
    });
    if (noContent && response.ok) {
      if (response.status !== 204) throw new HostedError("Unexpected hosted response format.");
      return;
    }
    return parseResponse(response);
  }

  function run(action) {
    if (busy) throw new HostedError("A transfer is already in progress.");
    busy = true;
    return action().finally(() => {
      busy = false;
    });
  }

  function assertGeneration(expected) {
    if (expected !== generation) throw new HostedError("Transfer was cancelled.");
  }

  return Object.freeze({
    async listProjects() {
      const result = await request("/v1/projects", "GET");
      if (!isRecord(result) || !Array.isArray(result.projects) || result.projects.length > 1000)
        throw new HostedError("Malformed project catalog.");
      const projects = result.projects.map((entry) => {
        if (
          !isRecord(entry) ||
          typeof entry.projectKey !== "string" ||
          !PROJECT_KEY.test(entry.projectKey)
        )
          throw new HostedError("Malformed project catalog.");
        return { projectKey: entry.projectKey };
      });
      const keys = new Set(projects.map(({ projectKey }) => projectKey));
      if (
        keys.size !== projects.length ||
        (result.lastProjectKey !== null && !keys.has(result.lastProjectKey))
      )
        throw new HostedError("Malformed project catalog.");
      return { projects, lastProjectKey: result.lastProjectKey };
    },
    async rememberProject(key) {
      checkProjectKey(key);
      await request("/v1/projects/last-opened", "PUT", JSON.stringify({ projectKey: key }), true);
    },
    async revision(key) {
      const raw = await request(projectPath(key, "revision"), "GET");
      checkRevision(raw, key);
      const { projectKey, revision, digest, savedAt } = raw;
      return { projectKey, revision, digest, savedAt };
    },
    async defaultKey() {
      const result = await request("/v1/default-project", "GET");
      checkProjectKey(result?.projectKey);
      return result.projectKey;
    },
    async loadDefault() {
      const epoch = generation;
      const key = await this.defaultKey();
      assertGeneration(epoch);
      return this.load(key);
    },
    async load(key) {
      return run(async () => {
        reset();
        checkProjectKey(key);
        const epoch = generation;
        const result = await verifySnapshot(
          await request(projectPath(key, "snapshot"), "GET"),
          key,
        );
        assertGeneration(epoch);
        current = result;
        return structuredClone(result);
      });
    },
    snapshot() {
      return current ? structuredClone(current) : null;
    },
    async stage(jsonText) {
      return run(async () => {
        staged = null;
        if (!current) throw new HostedError("Load a central revision first.");
        if (
          typeof jsonText !== "string" ||
          encoder.encode(jsonText).byteLength > MAX_REQUEST_BYTES
        ) {
          throw new HostedError("Project file exceeds the transfer limit.");
        }
        const epoch = generation;
        let document;
        try {
          document = JSON.parse(jsonText);
        } catch {
          throw new HostedError("Choose a valid .lum.json project file.");
        }
        checkDocument(document, current.projectKey);
        const digest = await documentDigest(document);
        assertGeneration(epoch);
        if (digest === current.digest)
          throw new HostedError("The selected document is identical to the central snapshot.");
        const review = Object.freeze({
          projectKey: current.projectKey,
          expectedRevision: current.revision,
          previousDigest: current.digest,
          digest,
          previous: summary(current.document),
          candidate: summary(document),
        });
        staged = { document, review };
        return structuredClone(review);
      });
    },
    async commit() {
      return run(async () => {
        if (!current || !staged)
          throw new HostedError("Stage and review a candidate before committing.");
        const epoch = generation;
        const { document, review } = staged;
        staged = null;
        try {
          const body = JSON.stringify({ expectedRevision: review.expectedRevision, document });
          if (encoder.encode(body).byteLength > MAX_REQUEST_BYTES)
            throw new HostedError("Project transfer exceeds the request limit.");
          const saved = await verifySnapshot(
            await request(projectPath(review.projectKey, "snapshot"), "PUT", body),
            review.projectKey,
          );
          if (saved.revision !== review.expectedRevision + 1 || saved.digest !== review.digest) {
            throw new HostedError("Unexpected write acknowledgement. Reload the central project.");
          }
          assertGeneration(epoch);
          current = saved;
          return structuredClone(saved);
        } catch (error) {
          // A lost response might conceal a successful commit. Never retry automatically.
          reset();
          throw error;
        }
      });
    },
    reset,
    clearCandidate() {
      if (busy) {
        reset();
        return;
      }
      staged = null;
    },
  });
}

// This fragment is a view request, never a project selector or access grant.
const READING_LINK = /^#read\/(0|[1-9]\d{0,7})\/(0|[1-9]\d{0,7})\/[a-f0-9]{64}$/;

export function isReadingLink(hash) {
  return typeof hash === "string" && READING_LINK.test(hash);
}

/** In-memory reading projection. Only display metadata is projected. Never follow URLs or open attachments. */
export function createReadingView(project, digest) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const index = (items) => new Map(list(items).map((item) => [item?.id, item]));
  const text = (value, limit, fallback = "") =>
    typeof value !== "string" || !value
      ? fallback
      : value.length > limit
        ? value.slice(0, limit) + "…"
        : value;
  const rank = (story) => {
    const guide = story?.attributes?.guide;
    return guide?.walkthrough && Number.isFinite(guide.order) ? guide.order : Infinity;
  };
  const stories = list(project.stories).toSorted((a, b) => rank(a) - rank(b));
  const clock = (point) => {
    const value = text(point?.value, 80);
    const certainty = text(point?.certainty, 40);
    return value && certainty ? value + " (" + certainty + ")" : value;
  };
  const entries = list(project.occurrences);
  const byId = index(entries);
  const sources = index(project.sources);
  const size = 5;
  async function fragment(section, page) {
    if (!HEX_DIGEST.test(digest) || section < 0 || section > stories.length) return null;
    const story = stories[section];
    const records = section === stories.length ? entries : list(story?.occurrenceIds);
    if (page < 0 || page >= Math.max(1, Math.ceil(records.length / size))) return null;
    const proof = await documentDigest(["reading-v1", digest, story?.id ?? null, section, page]);
    return "#read/" + section + "/" + page + "/" + proof;
  }
  return {
    fragment,
    async resolve(hash) {
      if (!isReadingLink(hash)) return null;
      const [, rawSection, rawPage] = READING_LINK.exec(hash);
      const section = Number(rawSection);
      const page = Number(rawPage);
      return (await fragment(section, page)) === hash ? { section, page } : null;
    },
    sections: stories.length + 1,
    page(section, offset) {
      const all = section === stories.length;
      const story = stories[section];
      const records = all ? entries : list(story?.occurrenceIds);
      return {
        title: all ? "All entries" : text(story?.title, 240, "Untitled story"),
        description: text(story?.description, 1200),
        pages: Math.max(1, Math.ceil(records.length / size)),
        start: offset * size + 1,
        entries: records.slice(offset * size, (offset + 1) * size).map((record) => {
          const entry = all ? record : byId.get(record);
          const ids = list(entry?.sourceIds);
          const time = [clock(entry?.time?.start), clock(entry?.time?.end)]
            .filter(Boolean)
            .join(" to ");
          const basis = list(entry?.attributes?.basis)
            .map((b) => text(b, 64))
            .filter(Boolean)
            .join(", ");
          return {
            context: [text(entry?.id, 120), time, basis && "Basis: " + text(basis, 240)]
              .filter(Boolean)
              .join(" · "),
            title: text(entry?.title, 400, "Unresolved entry"),
            sources: ids
              .slice(0, 3)
              .map((id) => text(sources.get(id)?.title, 180, "Unresolved source")),
            remaining: Math.max(0, ids.length - 3),
          };
        }),
      };
    },
  };
}
