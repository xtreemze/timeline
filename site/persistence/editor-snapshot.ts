import { ProjectRevisionConflictError } from "../../src/application/project-repository.ts";
import { indexedDbRevisions } from "./indexeddb-project-repository.ts";

// The editor owns a single working document, independent of hosted project revisions.
// Its v2 data (including evidence, reasoning and extensions) must survive intact.
const FORMAT = "lum.editor.v2";
interface EditorRecord {
  readonly format: typeof FORMAT;
  readonly projectKey: string;
  readonly savedAt: string;
  readonly revision: number;
  readonly project: Record<string, unknown>;
}

function decode(raw: string, key: string): EditorRecord {
  const value = JSON.parse(raw);
  if (
    value?.format !== FORMAT ||
    value.projectKey !== key ||
    typeof value.savedAt !== "string" ||
    !Number.isFinite(Date.parse(value.savedAt)) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    value.project?.version !== 2 ||
    !Array.isArray(value.project.items)
  ) {
    throw new Error("Invalid editor snapshot.");
  }
  return value;
}

const conflict = "Unsaved changes. Another tab changed local data. Export edits before reloading.";

export function editorSnapshot<T>(storage: () => Storage, key: string, legacyKey: string) {
  const repository = () =>
    indexedDbRevisions({ databaseName: "lum-editor" }, (raw) => decode(raw, key));
  let revision = 0;
  let restored = false;
  let warning = "";
  let queue = Promise.resolve();
  let pending = 0;
  let queuedTitle: { document: T; write: Promise<void> } | undefined;

  async function commit(project: T) {
    const next = JSON.stringify({
      format: FORMAT,
      projectKey: key,
      savedAt: new Date().toISOString(),
      revision: revision + 1,
      project,
    });
    revision = (await repository().commit(key, revision, next)).revision;
  }

  return {
    get warning() {
      return warning;
    },
    get saving() {
      return pending > 0;
    },
    async read(normalize: (input: unknown) => T): Promise<T | null> {
      try {
        const head = await repository().read(key);
        if (head) {
          const document = normalize(head.project);
          revision = head.revision;
          restored = true;
          return document;
        }
        if (await repository().read(key, true)) throw new Error("Missing editor head.");
        // Import once, leaving the original storage keys untouched for rollback.
        const store = storage();
        const source = store.getItem(key) ?? store.getItem(legacyKey);
        const legacy = source === null ? null : JSON.parse(source);
        if (
          source !== null &&
          (!legacy ||
            typeof legacy !== "object" ||
            Array.isArray(legacy) ||
            (legacy.version !== undefined && legacy.version !== 1 && legacy.version !== 2))
        ) {
          throw new Error("Unsupported editor document.");
        }
        const document = source === null ? null : normalize(legacy);
        if (document !== null) {
          try {
            await commit(document);
          } catch (error) {
            if (!(error instanceof ProjectRevisionConflictError)) {
              console.warn("Could not migrate the editor document:", error);
              warning =
                "Opened the original document. Saving is paused. Export edits before reloading.";
              return document;
            }
            // Another tab finished the migration while this one was opening.
            const winner = await repository().read(key);
            if (!winner) throw error;
            const current = normalize(winner.project);
            revision = winner.revision;
            restored = true;
            return current;
          }
        }
        restored = true;
        return document;
      } catch (error) {
        console.warn("Timeline state could not be restored:", error);
        warning = "Could not restore local data. Saving is paused. Export edits before reloading.";
        try {
          const checkpoint = await repository().read(key, true);
          if (checkpoint) {
            const document = normalize(checkpoint.project);
            warning =
              "Opened the previous checkpoint. Saving is paused. Export this copy to recover it.";
            return document;
          }
        } catch (recoveryError) {
          console.warn("Checkpoint unavailable:", recoveryError);
        }
        return null;
      }
    },
    async save(document: T, titleInput = false): Promise<boolean> {
      if (!restored) return false;
      pending++;
      try {
        // Capture at invocation. A queued write must never pick up later mutations.
        if (titleInput && queuedTitle) {
          queuedTitle.document = structuredClone(document);
          await queuedTitle.write;
        } else {
          // A separate command always ends a title batch, preserving intermediate checkpoints.
          const entry = { document: structuredClone(document), write: queue };
          queuedTitle = titleInput ? entry : undefined;
          entry.write = queue.then(async () => {
            if (queuedTitle === entry) queuedTitle = undefined;
            if (
              revision === 0 &&
              (storage().getItem(key) !== null || storage().getItem(legacyKey) !== null)
            ) {
              throw new ProjectRevisionConflictError(key, 0, 1);
            }
            await commit(entry.document);
          });
          queue = entry.write.catch(() => undefined);
          await entry.write;
        }
        warning = "";
        return true;
      } catch (error) {
        console.warn("Timeline state could not be saved:", error);
        warning =
          error instanceof ProjectRevisionConflictError
            ? conflict
            : "Unsaved changes. Browser storage failed. Export edits before leaving.";
        return false;
      } finally {
        pending--;
      }
    },
  };
}
