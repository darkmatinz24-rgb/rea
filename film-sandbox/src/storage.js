const DB = "film-sandbox-takes",
  STORE = "takes",
  DRAFTS = "timeline-drafts";
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE))
        r.result.createObjectStore(STORE, { keyPath: "id" });
      if (!r.result.objectStoreNames.contains(DRAFTS))
        r.result.createObjectStore(DRAFTS, { keyPath: "id" });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function saveTake(blob, duration) {
  const db = await openDB(),
    id = crypto.randomUUID(),
    take = { id, blob, duration, createdAt: Date.now() };
  return new Promise((res, rej) => {
    const r = db.transaction(STORE, "readwrite").objectStore(STORE).add(take);
    r.onsuccess = () => res(take);
    r.onerror = () => rej(r.error);
  });
}
export async function listTakes() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE).objectStore(STORE).getAll();
    r.onsuccess = () => res(r.result.sort((a, b) => b.createdAt - a.createdAt));
    r.onerror = () => rej(r.error);
  });
}
export async function deleteTake(id) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
    r.onsuccess = res;
    r.onerror = () => rej(r.error);
  });
}

export async function saveTimelineDraft(draft) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DRAFTS, "readwrite");
    tx.objectStore(DRAFTS).put(draft);
    tx.oncomplete = () => { db.close(); resolve(draft); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("Timeline draft could not be saved")); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("Timeline draft save was aborted")); };
  });
}
export async function getTimelineDraft(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction(DRAFTS, "readonly").objectStore(DRAFTS).get(id);
    request.onsuccess = () => { db.close(); resolve(request.result || null); };
    request.onerror = () => { db.close(); reject(request.error || new Error("Timeline draft could not be read")); };
  });
}
