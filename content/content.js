/**
 * content.js — Know Your Movie (Letterboxd on Prime Video)
 *
 * Injects Letterboxd rating badges directly onto Prime Video cards.
 * Badges are injected INTO the <a> card element itself.
 * The ancestor chain is walked to force overflow:visible on clipping parents.
 */

// ── Global guard: suppress "Extension context invalidated" errors ──────────
window.addEventListener("unhandledrejection", (event) => {
  const msg = event.reason?.message ?? String(event.reason ?? "");
  if (
    msg.includes("Extension context invalidated") ||
    msg.includes("Could not establish connection") ||
    msg.includes("receiving end does not exist")
  ) {
    event.preventDefault();
  }
}, { capture: true });

(async () => {
  const PROCESSED = "data-kym-done";
  const inFlight  = new Map();
  let dead = false; // extension context invalidated

  // ── Safe messaging ──────────────────────────────────────────────────────────

  async function msg(payload) {
    if (dead) return null;
    if (!chrome?.runtime?.id) { dead = true; return null; }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch {
      dead = true;
      return null;
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────────

  const fmt = n => {
    if (!n || isNaN(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const fmtR = r => Number(r).toFixed(1);
  const esc  = s => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;")
                     .replace(/>/g,"&gt;").replace(/"/g,"&quot;");

  function starBar(rating) {
    let h = '<span class="kym-stars">';
    for (let i = 1; i <= 5; i++) {
      const f = Math.min(1, Math.max(0, rating - (i - 1)));
      h += `<span class="kym-star kym-star-${f >= 0.75 ? "full" : f >= 0.25 ? "half" : "empty"}">★</span>`;
    }
    return h + "</span>";
  }

  // ── Title extraction ────────────────────────────────────────────────────────

  // Common Prime Video UI labels that appear on <a href="/detail/..."> elements
  // (e.g. the Play button in the hover detail popup). These must NOT be treated
  // as movie titles, or they'll match random films on Letterboxd.
  const TITLE_BLOCKLIST = new Set([
    "play", "resume", "watch now", "watch", "watch movie", "watch film",
    "watch show", "trailer", "watch trailer", "play trailer",
    "more details", "details", "more info", "info", "see more",
    "add to watchlist", "remove from watchlist", "watchlist",
    "subscribe", "rent", "buy", "download", "share",
    "prime", "prime video", "included with prime",
    // Residuals left after prefix-stripping (e.g. "Watch now" → "now")
    "now", "here", "this", "on", "movie", "film", "show",
    "video", "episode", "season", "series",
  ]);

  function extractTitle(anchor) {
    // 1. aria-label (most reliable — set by Amazon on all card types)
    const aria = anchor.getAttribute("aria-label");
    if (aria) {
      // Reject entire UI phrases before stripping
      if (TITLE_BLOCKLIST.has(aria.trim().toLowerCase())) return null;

      const c = aria
        .replace(/^(play|watch|more info(?: about)?|details?(?:\s+for)?|see more about|add to|remove from)\s+/i, "")
        .replace(/\s*(\(\d{4}\)|season\s+\d+|episode\s+\d+|s\d+e\d+)$/i, "")
        .replace(/(?:\s*\([^)]*(?:4k|uhd|hd|rated|cut|edition|version)[^)]*\))+/gi, "")
        .trim();
      if (c.length > 1 && c.length < 200 && !TITLE_BLOCKLIST.has(c.toLowerCase())) return c;
    }
    // 2. img alt (portrait poster cards)
    const img = anchor.querySelector("img[alt]");
    if (img?.alt && img.alt.length > 1 && img.alt.length < 200) {
      const alt = img.alt.trim();
      if (!TITLE_BLOCKLIST.has(alt.toLowerCase())) return alt;
    }

    // 3. title attribute
    const tAttr = anchor.getAttribute("title") || anchor.firstElementChild?.getAttribute("title");
    if (tAttr && tAttr.length > 1 && tAttr.length < 200) {
      const t = tAttr.trim();
      if (!TITLE_BLOCKLIST.has(t.toLowerCase())) return t;
    }

    // 4. Heading inside card
    for (const sel of ["h1","h2","h3","h4"]) {
      const txt = anchor.querySelector(sel)?.textContent?.trim();
      if (txt && txt.length > 1 && txt.length < 200 && !TITLE_BLOCKLIST.has(txt.toLowerCase())) return txt;
    }

    // 5. textContent of the anchor itself (last resort)
    const t = anchor.textContent?.trim();
    if (t && t.length > 1 && t.length < 120 && !t.includes("\n") && !TITLE_BLOCKLIST.has(t.toLowerCase())) return t;

    return null;
  }

  function extractYear(anchor) {
    let m = (anchor.textContent ?? "").match(/\b(19\d{2}|20[012]\d)\b/);
    if (m) return m[0];

    let el = anchor.parentElement;
    for (let i = 0; i < 4 && el; i++) {
      if (el.textContent && el.textContent.length < 2000) {
        m = el.textContent.match(/\b(19\d{2}|20[012]\d)\b/);
        if (m) return m[0];
      }
      el = el.parentElement;
    }
    return null;
  }

  function isTvShow(anchor) {
    const tvRegex = /\b(\d+\s+seasons?|season\s+\d+|s\d+\s*e\d+|episode\s+\d+|new series|tv shows?|original series|top 10 in tv|top 10 tv)\b/i;
    
    // Check aria-label of the card
    if (tvRegex.test(anchor.getAttribute("aria-label") || "")) return true;
    
    // Check surrounding text up to 5 levels (catches expanded cards & hero banners)
    let el = anchor.parentElement;
    for (let i = 0; i < 5 && el; i++) {
      if (el.textContent && el.textContent.length < 500) {
        if (tvRegex.test(el.textContent)) return true;
      }
      el = el.parentElement;
    }

    // Search for the nearest carousel header (usually an h2 or similar heading)
    let container = anchor.closest('section, [role="region"], .tst-carousel, .tst-collection');
    if (container) {
      const heading = container.querySelector('h1, h2, h3, h4, [role="heading"]');
      if (heading && tvRegex.test(heading.textContent)) return true;
      if (tvRegex.test(container.getAttribute('aria-label') || "")) return true;
    }
    
    // As a last resort, check up to 8 ancestor nodes for any element with an aria-label containing TV keywords
    let p = anchor.parentElement;
    for(let i=0; i<8 && p; i++) {
        if (tvRegex.test(p.getAttribute('aria-label') || "")) return true;
        p = p.parentElement;
    }

    return false;
  }

  // ── Card detection ──────────────────────────────────────────────────────────

  function findCards() {
    return [...document.querySelectorAll('a[href*="/detail/"]')].filter(a => {
      if (a.hasAttribute(PROCESSED)) return false;
      const r = a.getBoundingClientRect();
      
      // Basic visibility check
      if (r.width < 40 || r.height < 40) return false;
      
      const aspectRatio = r.width / r.height;
      
      // 1. Filter out title logos and Play buttons:
      // They are usually very wide and short (aspect ratio > 2.4)
      if (aspectRatio > 2.4) return false;
      
      // 2. Filter out extremely small nested anchors (logos):
      // Even the smallest desktop portrait cards are > 100px tall.
      if (r.height < 80) return false;

      return true;
    });
  }

  // ── Force overflow:visible up the ancestor chain ────────────────────────────
  // Prime Video uses overflow:hidden on card containers which clips our badges.
  // We only walk 2 levels (card + parent) to avoid breaking page-level layout.

  function forceAncestorOverflow(el) {
    let node = el;
    for (let i = 0; i < 5 && node && node !== document.body; i++) {
      const cs = window.getComputedStyle(node);
      // Skip page-level containers — breaking their overflow destroys layout
      const rect = node.getBoundingClientRect();
      if (rect.width > window.innerWidth * 0.85) break;

      if (cs.overflow !== "visible") {
        node.style.setProperty("overflow", "visible", "important");
      }
      node = node.parentElement;
    }
  }

  // ── Badge injection (directly into card) ────────────────────────────────────

  function injectBadge(anchor, data) {
    anchor.querySelector(".kym-badge")?.remove();

    // Ensure anchor is a positioning context
    const pos = window.getComputedStyle(anchor).position;
    if (pos === "static") anchor.style.position = "relative";

    // Walk ancestors and force overflow visible
    forceAncestorOverflow(anchor);

    const badge = document.createElement("div");
    // Color tier: green (4+), orange (3-4), amber (2-3), red (<2)
    const r = data.rating;
    const tier = r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red";
    badge.className = `kym-badge kym-badge-${tier}`;
    badge.textContent = fmtR(data.rating);
    anchor.appendChild(badge);
  }

  function injectHoverCard(anchor, title, data) {
    const count = fmt(data.ratingCount);
    const year  = data.year ?? "";
    
    // Determine color tier for the score text in the tooltip
    const r = data.rating;
    const tier = r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red";

    const html = `
      <a class="kym-hc-inner" href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">
        <div class="kym-hc-header">
          <span class="kym-hc-title">${esc(title)}</span>
          ${year ? `<span class="kym-hc-year">${esc(year)}</span>` : ""}
        </div>
        <div class="kym-hc-stats-row">
          <div class="kym-hc-stars">${starBar(data.rating)}</div>
          <span class="kym-hc-score kym-text-${tier}">${fmtR(data.rating)}</span>
          <span class="kym-hc-count">${count} ratings</span>
        </div>
        <div class="kym-hc-footer">
          Letterboxd ↗
        </div>
      </a>
    `;

    // Store hover card data on the badge for JS-based show/hide
    const badge = anchor.querySelector(".kym-badge");
    if (!badge) return;

    badge._kymHoverHTML = html;
    badge._kymAnchor = anchor;

    // Make badge hoverable (it starts with pointer-events:none in CSS)
    badge.style.pointerEvents = "auto";
    badge.style.cursor = "pointer";

    // Show hover card when hovering the BADGE only (not the whole card)
    // This lets Prime Video's native tile expansion work uninterrupted
    badge.addEventListener("mouseenter", () => {
      // Remove any existing hover card
      document.querySelector(".kym-hover-card")?.remove();

      const hc = document.createElement("div");
      hc.className = "kym-hover-card kym-hover-card-visible";
      hc.innerHTML = badge._kymHoverHTML;
      document.body.appendChild(hc);

      // Position above the badge
      const rect = badge.getBoundingClientRect();
      hc.style.position = "fixed";
      hc.style.left = rect.left + "px";
      hc.style.bottom = (window.innerHeight - rect.top + 8) + "px";
      hc.style.zIndex = "2147483647";

      // Keep hover card alive when mouse moves onto it
      hc.addEventListener("mouseenter", () => { hc._hovering = true; });
      hc.addEventListener("mouseleave", () => {
        hc._hovering = false;
        setTimeout(() => { if (!hc._hovering) hc.remove(); }, 150);
      });
    });

    badge.addEventListener("mouseleave", () => {
      setTimeout(() => {
        const hc = document.querySelector(".kym-hover-card");
        if (hc && !hc._hovering) hc.remove();
      }, 250);
    });
  }

  // ── Processing pipeline ─────────────────────────────────────────────────────

  async function processCard(anchor) {
    if (anchor.hasAttribute(PROCESSED)) return;
    anchor.setAttribute(PROCESSED, "true");

    const title = extractTitle(anchor);
    if (!title) { anchor.setAttribute(PROCESSED, "no-title"); return; }
    
    if (isTvShow(anchor)) {
      console.log(`[KYM] Skipped TV show: "${title}"`);
      return;
    }

    const year = extractYear(anchor);

    const key = title.toLowerCase().trim();

    // Dedup: if already fetching this title, wait for that promise
    if (inFlight.has(key)) {
      try {
        const data = await inFlight.get(key);
        if (data) { injectBadge(anchor, data); injectHoverCard(anchor, title, data); }
      } catch {/* ignore */}
      return;
    }

    const promise = msg({ type: "GET_RATING", title, year })
      .then(res => res?.success ? res.data : null)
      .catch(() => null);

    inFlight.set(key, promise);
    const data = await promise;
    setTimeout(() => inFlight.delete(key), 30_000);

    if (data) {
      injectBadge(anchor, data);
      injectHoverCard(anchor, title, data);
    }
  }

  // ── Observers ───────────────────────────────────────────────────────────────

  const intObs = new IntersectionObserver(entries => {
    entries
      .filter(e => e.isIntersecting)
      .map(e => e.target)
      .filter(el => !el.hasAttribute(PROCESSED))
      .forEach(el => processCard(el));
  }, { rootMargin: "200px 0px", threshold: 0.1 });

  function scan() {
    const cards = findCards();
    cards.forEach(c => {
      const r = c.getBoundingClientRect();
      if (r.top < window.innerHeight + 200 && r.bottom > -200) {
        processCard(c);
      } else {
        intObs.observe(c);
      }
    });
  }

  // MutationObserver for dynamically added rows
  let muTimer = null;
  new MutationObserver(() => {
    clearTimeout(muTimer);
    muTimer = setTimeout(scan, 400);
  }).observe(document.body, { childList: true, subtree: true });

  // Scroll fallback
  let scrollTimer = null;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(scan, 300);
  }, { passive: true });

  // Initial scans
  setTimeout(scan, 1200);
  setTimeout(scan, 3000);

  console.log("[KYM] Know Your Movie loaded ✓");
})();
