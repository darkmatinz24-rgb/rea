const DB = "film-sandbox-takes",
  STORE = "takes";
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () =>
      r.result.createObjectStore(STORE, { keyPath: "id" });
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
