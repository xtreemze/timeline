/** Independent read of the durable editor slot, executed inside the browser. */
export async function editorRecord(store = "latest") {
  return new Promise<string | null>((resolve, reject) => {
    const open = indexedDB.open("lum-editor");
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction(store).objectStore(store).get("timeline:v2");
      read.onsuccess = () => resolve(read.result ?? null);
      read.onerror = () => reject(read.error);
      db.close();
    };
  });
}
