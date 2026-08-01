/**
 * injector.js — Injects Letterboxd rating badge and hover card into Prime Video cards
 *
 * Badge: a small pill permanently visible on each card
 * Hover card: a detailed panel that appears on hover
 */

// Attribute we stamp on cards we've already processed, to avoid duplicates
const PROCESSED_ATTR = "data-kym-processed";
const BADGE_CLASS = "kym-badge";
const HOVER_CARD_CLASS = "kym-hover-card";

/**
 * Formats a large number for compact display (e.g. 1420000 → "1.4M")
 * @param {number|null} n
 * @returns {string}
 */
function formatCount(n) {
  if (n == null || isNaN(n)) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

/**
 * Formats a Letterboxd rating to 2 decimal places, padded (e.g. 4.1 → "4.10")
 * @param {number} rating
 * @returns {string}
 */
function formatRating(rating) {
  return rating.toFixed(2);
}

/**
 * Creates the star bar SVG for visual rating representation.
 * Letterboxd uses a 5-star scale. We render filled/half/empty stars.
 * @param {number} rating  0–5
 * @returns {string} SVG HTML string
 */
function starBar(rating) {
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    const fill = Math.min(1, Math.max(0, rating - (i - 1)));
    if (fill >= 0.75) {
      stars.push(`<span class="kym-star kym-star-full">★</span>`);
    } else if (fill >= 0.25) {
      stars.push(`<span class="kym-star kym-star-half">★</span>`);
    } else {
      stars.push(`<span class="kym-star kym-star-empty">★</span>`);
    }
  }
  return `<span class="kym-stars">${stars.join("")}</span>`;
}

/**
 * Injects a small badge onto a title card.
 * @param {Element} card
 * @param {object} data  { rating, ratingCount, year, slug, url }
 */
export function injectBadge(card, data) {
  // Remove existing badge if re-injecting with fresh data
  const existing = card.querySelector(`.${BADGE_CLASS}`);
  if (existing) existing.remove();

  const badge = document.createElement("div");
  badge.className = BADGE_CLASS;
  badge.setAttribute("data-kym-slug", data.slug ?? "");

  const countStr = data.ratingCount ? formatCount(data.ratingCount) : "";

  badge.innerHTML = `
    <span class="kym-badge-logo">🎬</span>
    <span class="kym-badge-rating">${formatRating(data.rating)}</span>
    ${countStr ? `<span class="kym-badge-count">${countStr}</span>` : ""}
  `;

  // Make the card a positioning context for the badge
  const cardStyle = window.getComputedStyle(card);
  if (cardStyle.position === "static") {
    card.style.position = "relative";
  }

  card.appendChild(badge);
}

/**
 * Injects a hover card panel onto a title card.
 * The hover card shows full rating details and a Letterboxd link.
 * @param {Element} card
 * @param {string} title
 * @param {object} data  { rating, ratingCount, year, slug, url }
 */
export function injectHoverCard(card, title, data) {
  // Remove existing hover card
  const existing = card.querySelector(`.${HOVER_CARD_CLASS}`);
  if (existing) existing.remove();

  const countStr = data.ratingCount ? formatCount(data.ratingCount) : null;
  const yearStr = data.year ?? "";

  const hoverCard = document.createElement("div");
  hoverCard.className = HOVER_CARD_CLASS;
  hoverCard.innerHTML = `
    <div class="kym-hc-header">
      <span class="kym-hc-title">${escapeHtml(title)}</span>
      ${yearStr ? `<span class="kym-hc-year">${escapeHtml(yearStr)}</span>` : ""}
    </div>
    <div class="kym-hc-divider"></div>
    <div class="kym-hc-rating-row">
      <div class="kym-hc-platform">
        <span class="kym-hc-platform-logo">🎬</span>
        <span class="kym-hc-platform-name">Letterboxd</span>
      </div>
      <div class="kym-hc-rating-info">
        ${starBar(data.rating)}
        <span class="kym-hc-rating-value">${formatRating(data.rating)}<span class="kym-hc-max">/5</span></span>
        ${countStr ? `<span class="kym-hc-count">${countStr} ratings</span>` : ""}
      </div>
    </div>
    <div class="kym-hc-divider"></div>
    <a class="kym-hc-link" href="${escapeHtml(data.url)}" target="_blank" rel="noopener noreferrer">
      View on Letterboxd ↗
    </a>
  `;

  card.appendChild(hoverCard);
}

/**
 * Marks a card as processed (regardless of whether rating was found).
 * @param {Element} card
 */
export function markProcessed(card) {
  card.setAttribute(PROCESSED_ATTR, "true");
}

/**
 * Returns true if this card has already been processed.
 * @param {Element} card
 * @returns {boolean}
 */
export function isProcessed(card) {
  return card.hasAttribute(PROCESSED_ATTR);
}

/**
 * Marks a card as loading (shows spinner badge).
 * @param {Element} card
 */
export function showLoadingBadge(card) {
  const existing = card.querySelector(`.${BADGE_CLASS}`);
  if (existing) return; // Don't re-add if already there

  const badge = document.createElement("div");
  badge.className = `${BADGE_CLASS} kym-badge-loading`;
  badge.innerHTML = `<span class="kym-badge-spinner"></span>`;

  const cardStyle = window.getComputedStyle(card);
  if (cardStyle.position === "static") {
    card.style.position = "relative";
  }

  card.appendChild(badge);
}

/**
 * Removes loading badge (if rating fetch failed).
 * @param {Element} card
 */
export function removeLoadingBadge(card) {
  const badge = card.querySelector(`.${BADGE_CLASS}.kym-badge-loading`);
  if (badge) badge.remove();
}

/**
 * Minimal HTML escaping for user-supplied content injected into innerHTML.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
