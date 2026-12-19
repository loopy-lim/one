import type { CredentialVault } from "./security";

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("one-security", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function deviceKey(create: boolean) {
  const candidate = create
    ? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ])
    : undefined;
  const db = await database();
  try {
    return await new Promise<CryptoKey>((resolve, reject) => {
      const transaction = db.transaction("keys", create ? "readwrite" : "readonly");
      const store = transaction.objectStore("keys");
      const request = store.get("v1");
      request.onsuccess = () => {
        if (!request.result && candidate) store.add(candidate, "v1");
      };
      transaction.onabort = () => reject(transaction.error);
      transaction.oncomplete = () => {
        const key = request.result ?? candidate;
        if (key) resolve(key);
        else reject(new Error("저장된 인증을 열 수 없습니다."));
      };
    });
  } finally {
    db.close();
  }
}

export function webVault(key = deviceKey): CredentialVault {
  const encoder = new TextEncoder();
  return {
    async getClientId(key) {
      return localStorage.getItem("one.oauth." + key);
    },
    async putClientId(key, value) {
      localStorage.setItem("one.oauth." + key, value);
    },
    async seal(scope, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encoder.encode(scope) },
        await key(true),
        encoder.encode(value),
      );
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(data)));
    },
    async open(scope, sealed) {
      const bytes = Uint8Array.from(atob(sealed), (char) => char.charCodeAt(0));
      const data = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(scope) },
        await key(false),
        bytes.slice(12),
      );
      return new TextDecoder().decode(data);
    },
  };
}
