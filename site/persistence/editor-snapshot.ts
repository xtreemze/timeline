/** The v2 editor document contains fields outside the v3 repository schema.
 * Keep the original bytes as a comparison token, without changing file identity.
 * This catches intervening writes but localStorage has no atomic compare-and-set.
 */
export function editorSnapshot<T>(storage: () => Storage, key: string, legacyKey: string) {
  let baseline: string | null = null;
  let restored = false;
  let warning = "";

  return {
    get warning() {
      return warning;
    },
    read(normalize: (input: unknown) => T): T | null {
      try {
        const store = storage();
        baseline = store.getItem(key);
        const source = baseline ?? store.getItem(legacyKey);
        const document = source === null ? null : normalize(JSON.parse(source));
        restored = true;
        if (baseline === null && document !== null) this.save(document);
        return document;
      } catch (error) {
        console.warn("Timeline state could not be restored:", error);
        warning = "Could not restore local data. Saving is paused. Export edits before reloading.";
        return null;
      }
    },
    save(document: T): boolean {
      if (!restored) return false;
      try {
        const store = storage();
        const next = JSON.stringify(document);
        if (store.getItem(key) !== baseline) {
          warning =
            "Unsaved changes. Another tab changed local data. Export edits before reloading.";
          return false;
        }
        store.setItem(key, next);
        baseline = next;
        warning = "";
        return true;
      } catch (error) {
        console.warn("Timeline state could not be saved:", error);
        warning = "Unsaved changes. Browser storage failed. Export edits before leaving.";
        return false;
      }
    },
  };
}
