const DB_NAME = "film-sandbox-assets";
const STORE_NAME = "assets";
const DB_VERSION = 1;

function openAssetDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Asset database could not be opened"));
    request.onblocked = () =>
      reject(new Error("Asset database upgrade is blocked by another tab"));
  });
}

export async function getAssetRecords() {
  const db = await openAssetDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () =>
        reject(request.error || new Error("Saved assets could not be read"));
    });
  } finally {
    db.close();
  }
}

export async function putAssetRecord(record) {
  const db = await openAssetDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(record);
      transaction.oncomplete = () => resolve(record);
      transaction.onerror = () =>
        reject(transaction.error || new Error("Asset could not be saved"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Asset save was aborted"));
    });
  } finally {
    db.close();
  }
}

export async function deleteAssetRecord(id) {
  const db = await openAssetDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () =>
        reject(transaction.error || new Error("Asset could not be removed"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Asset removal was aborted"));
    });
  } finally {
    db.close();
  }
}
