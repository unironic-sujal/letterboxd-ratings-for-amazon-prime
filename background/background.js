/**
 * background.js — Service Worker (Chrome MV3)
 *
 * Handles all outbound network requests. Content scripts cannot
 * fetch cross-origin URLs directly; they message this worker instead.
 *
 * Message protocol:
 *   Request:  { type: "GET_RATING", title: string, year: string|null }
 *   Response: { success: true, data: RatingResult } | { success: false, error: string }
 */

import { fetchLetterboxdRating } from "./letterboxd.js";
import { getCached, setCached } from "./cache.js";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "GET_RATING") return false;

  handleGetRating(message.title, message.year)
    .then((data) => sendResponse({ success: true, data }))
    .catch((err) => sendResponse({ success: false, error: err.message }));

  // Return true to keep the message channel open for async response
  return true;
});

/**
 * Fetches Letterboxd rating, with caching.
 * @param {string} title
 * @param {string|null} year
 * @returns {Promise<object|null>}
 */
async function handleGetRating(title, year) {
  if (!title || title.trim().length < 1) return null;

  const cacheKey = `lb:v20:${title.toLowerCase().trim()}:${year ?? ""}`;

  // Check cache first
  const cached = await getCached(cacheKey);
  if (cached !== null) {
    console.log(`[KYM] Cache hit: "${title}"`);
    return cached;
  }

  console.log(`[KYM] Fetching Letterboxd for: "${title}"`);
  const result = await fetchLetterboxdRating(title, year);

  // Cache even null results to avoid hammering for titles not on Letterboxd
  await setCached(cacheKey, result);

  return result;
}
