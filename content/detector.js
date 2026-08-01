/**
 * detector.js — Amazon Prime Video title card detector
 *
 * Watches the Prime Video DOM for movie/show title cards and extracts
 * title + year. Uses MutationObserver to handle dynamically loaded content.
 *
 * Prime Video uses several different page layouts:
 *   - Home / Browse rows  → horizontal carousels of cards
 *   - Search results      → grid of cards
 *   - Detail page         → hero title
 *   - Category pages      → grid cards
 *
 * We target multiple stable selectors and deduplicate.
 */

// ── Stable selectors for Prime Video title cards ──────────────────────────
//
// These rely on data-* attributes and ARIA labels which Amazon keeps
// more stable than their obfuscated CSS class names.
//
const CARD_SELECTORS = [
  // Modern Prime Video card structure (2024+)
  '[data-testid="title-card"]',
  '[data-testid="card-image-container"]',
  // Older/fallback selectors
  '.dv-node-dp-title',
  '[class*="TitleCard"]',
  '[class*="titleCard"]',
  '[class*="title-card"]',
  // Row items
  '[class*="RowItem"]',
  '[class*="GridItem"]',
];

// Selector for the title text within a card
const TITLE_SELECTORS = [
  '[data-testid="title-card-title"]',
  '[data-testid="card-title"]',
  '[data-automation-id="title"]',
  '.dv-node-dp-title',
  '[class*="Title"]',
  '[class*="title"]',
  'h2',
  'h3',
];

// Selector for year metadata within a card
const YEAR_SELECTORS = [
  '[data-testid="release-year"]',
  '[data-testid="year"]',
  '[class*="Year"]',
  '[class*="year"]',
  '[class*="ReleaseYear"]',
  '.release-year',
  'span[class*="meta"]',
];

/**
 * Tries to extract a title string from a card element.
 * @param {Element} card
 * @returns {string|null}
 */
export function extractTitle(card) {
  // Try aria-label on the card itself (often contains full title)
  const ariaLabel = card.getAttribute("aria-label");
  if (ariaLabel && ariaLabel.length > 1 && ariaLabel.length < 200) {
    // aria-label might be "Play Inception" → strip verb prefix
    const cleaned = ariaLabel.replace(/^(play|watch|more info|details?)\s+/i, "").trim();
    if (cleaned.length > 0) return cleaned;
  }

  // Try child elements with known title selectors
  for (const sel of TITLE_SELECTORS) {
    const el = card.querySelector(sel);
    if (el) {
      const text = el.textContent?.trim();
      if (text && text.length > 0 && text.length < 200) return text;
    }
  }

  // Try title attribute
  const titleAttr = card.getAttribute("title");
  if (titleAttr && titleAttr.length > 0) return titleAttr.trim();

  return null;
}

/**
 * Tries to extract a 4-digit year from a card element.
 * @param {Element} card
 * @returns {string|null}
 */
export function extractYear(card) {
  for (const sel of YEAR_SELECTORS) {
    const el = card.querySelector(sel);
    if (el) {
      const match = el.textContent?.match(/\b(19|20)\d{2}\b/);
      if (match) return match[0];
    }
  }

  // Try the card's own text for a year pattern
  const cardText = card.textContent ?? "";
  const yearMatch = cardText.match(/\b(19\d{2}|20[0-2]\d)\b/);
  if (yearMatch) return yearMatch[0];

  return null;
}

/**
 * Finds all processable title card elements currently in the DOM.
 * @returns {Element[]}
 */
export function findTitleCards() {
  const cards = new Set();
  for (const sel of CARD_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => cards.add(el));
  }
  return [...cards];
}

/**
 * Watches the DOM for new title cards being added (lazy loading, navigation).
 * Calls `onNewCards(cards[])` whenever new cards appear.
 * @param {function} onNewCards
 * @returns {MutationObserver}
 */
export function watchForNewCards(onNewCards) {
  let debounceTimer = null;

  const observer = new MutationObserver(() => {
    // Debounce: Prime Video often adds many nodes at once; wait for burst to end
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const cards = findTitleCards();
      if (cards.length > 0) onNewCards(cards);
    }, 300);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  return observer;
}
