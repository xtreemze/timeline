/**
 * Lūm opens projects for reading. Editing tools appear only once the reader
 * turns editing on, and that choice persists on this device.
 */
const EDITING_KEY = "lum:editing";

export interface ReadingModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readingModeEnabled(storage: ReadingModeStorage | null | undefined): boolean {
  try {
    return storage?.getItem(EDITING_KEY) !== "on";
  } catch {
    return true;
  }
}

export function setEditingEnabled(storage: ReadingModeStorage | null | undefined, enabled: boolean): void {
  try {
    storage?.setItem(EDITING_KEY, enabled ? "on" : "off");
  } catch {
    // Storage can be unavailable (private mode); the in-memory choice still applies.
  }
}
