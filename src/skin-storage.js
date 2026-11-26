function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mania-replay", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("skins");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function skinStorage(mode, run) {
  const database = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("skins", mode);
      const key = new URL(".", document.baseURI).pathname;
      const request = run(transaction.objectStore("skins"), key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error);
    });
  } finally {
    database.close();
  }
}

export function readSkinPreference() {
  return skinStorage("readonly", (store, key) => store.get(key));
}

export function writeSkinPreference(preference) {
  return skinStorage("readwrite", (store, key) => store.put(preference, key));
}
