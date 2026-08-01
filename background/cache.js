/**
 * cache.js — chrome.storage.local TTL wrapper
 * Stores Letterboxd results for 7 days to avoid re-fetching.
 */

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export async function getCached(key) {
  return new Promise((resolve) => {
    chrome.storage.local.get(key, (result) => {
      const entry = result[key];
      if (!entry) return resolve(null);
      if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
        chrome.storage.local.remove(key);
        return resolve(null);
      }
      resolve(entry.data);
    });
  });
}

export async function setCached(key, data) {
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { [key]: { data, timestamp: Date.now() } },
      resolve
    );
  });
}
