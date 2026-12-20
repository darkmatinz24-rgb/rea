const DB_NAME = "film-sandbox-audio";
const STORE_NAME = "audio";
const DB_VERSION = 1;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME))
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Audio storage unavailable"));
    request.onblocked = () => reject(new Error("Audio storage upgrade is blocked by another tab"));
  });
}

export async function listAudioAssets() {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("Audio assets could not be read"));
    });
  } finally { db.close(); }
}

export async function saveAudioAsset(asset) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(asset);
      tx.oncomplete = () => resolve(asset);
      tx.onerror = () => reject(tx.error || new Error("Audio asset could not be saved"));
      tx.onabort = () => reject(tx.error || new Error("Audio asset save was aborted"));
    });
  } finally { db.close(); }
}

export async function removeAudioAsset(id) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("Audio asset could not be removed"));
    });
  } finally { db.close(); }
}
