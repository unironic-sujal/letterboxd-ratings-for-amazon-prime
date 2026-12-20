/**
 * content.js — Letterboxd Ratings for Amazon Prime
 *
 * Finds Prime Video movie cards and puts a Letterboxd rating badge on each.
 *
 * What a card is comes from Prime Video itself, not from guessing at labels:
 *  • Row cards  (article[data-testid="card"]) carry data-card-title and
 *    data-card-entity-type ("Movie", "TV Show", …).
 *  • The page's hydration JSON (script#dv-web-page-hydration-data) lists every
 *    title with its type and release year, keyed by its /detail/{id} link.
 *    After in-app navigation the current page is fetched once to read it again.
 * Only movies get a badge. The background worker matches title + year on TMDB
 * and accepts a Letterboxd page only if it is that same film.
 *
 * Placement: inside the card's image box, bottom-left. That corner is free:
 * Prime puts its labels ("TOP ACTION", "NEW MOVIE") top-right and channel
 * logos bottom-right.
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

(() => {
  const KEY_ATTR = "kymKey"; // host.dataset.kymKey = detail id being shown
  let dead = false;

  // ── Settings ────────────────────────────────────────────────────────────

  let settings = {
    enabled:       true,
    showBadge:     true,
    showHoverCard: true,
    minRating:     0,
  };

  chrome.storage.local.get("kym_settings", (result) => {
    settings = { ...settings, ...(result?.kym_settings ?? {}) };
    applyAllSettings();
    scan();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (!changes["kym_settings"]) return;
    const wasEnabled = settings.enabled;
    settings = { ...settings, ...(changes["kym_settings"].newValue ?? {}) };
    applyAllSettings();
    if (settings.enabled && !wasEnabled) scan();
  });

  function badgeVisible(rating) {
    if (!settings.enabled || !settings.showBadge) return false;
    return !(settings.minRating > 0 && rating < settings.minRating);
  }

  function applyAllSettings() {
    document.querySelectorAll(".kym-badge").forEach((badge) => {
      badge.style.display = badgeVisible(parseFloat(badge.dataset.rating ?? "0")) ? "" : "none";
    });
    if (!settings.enabled || !settings.showHoverCard) removeHoverCard();
  }

  // ── Messaging ───────────────────────────────────────────────────────────

  async function msg(payload) {
    if (dead) return null;
    if (!chrome?.runtime?.id) { dead = true; return null; }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (err) {
      if (String(err?.message).includes("context invalidated")) dead = true;
      return null;
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────

  const fmtCount = (n) => {
    if (!n || isNaN(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const fmtR = (r) => Number(r).toFixed(2);
  const tierOf = (r) => (r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red");
  const esc  = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function starBar(rating) {
    let h = "";
    for (let i = 1; i <= 5; i++) {
      const f = Math.min(1, Math.max(0, rating - (i - 1)));
      const cls = f >= 0.75 ? "full" : f >= 0.25 ? "half" : "empty";
      h += `<span class="kym-star kym-star-${cls}">★</span>`;
    }
    return h;
  }

  /**
   * Prime titles often carry extras Letterboxd doesn't:
   * "Jailer (Hindi)", "Dune: Part Two (4K UHD)", "Salaar - Telugu".
   */
  const LANGS = "hindi|tamil|telugu|malayalam|kannada|bengali|marathi|punjabi|gujarati|english";
  // "(Hindi)", "[4K UHD]", "(Telugu Dubbed)", "(Director's Cut)"…
  const BRACKET_EXTRA = new RegExp(
    `\\s*[(\\[][^)\\]]*(?:\\b4k\\b|\\buhd\\b|\\bhd\\b|dubbed|subtitled|version|edition|\\bcut\\b|\\b(?:${LANGS})\\b)[^)\\]]*[)\\]]`,
    "gi"
  );
  // " - Telugu", " | Hindi Dubbed"
  const TRAILING_LANG = new RegExp(`\\s+[-–|]\\s*(?:${LANGS})(?:\\s+(?:dubbed|version))?\\s*$`, "i");

  function cleanTitle(t) {
    return (t ?? "")
      .replace(BRACKET_EXTRA, "")
      .replace(TRAILING_LANG, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // ── Prime Video data: detail id → { title, year, type } ─────────────────

  const meta = new Map();

  function detailIdOf(href) {
    return href?.match(/\/detail\/([A-Za-z0-9]+)/)?.[1] ?? null;
  }

  function ingestHydration(text) {
    let json;
    try { json = JSON.parse(text); } catch { return; }
    const stack = [json];
    let guard = 0;
    while (stack.length && guard++ < 500000) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      if (Array.isArray(o)) { for (const v of o) stack.push(v); continue; }

      const url = typeof o.link === "object" ? o.link?.url : null;
      const id = detailIdOf(url);
      if (id && (o.title || o.displayTitle)) {
        const prev = meta.get(id) ?? {};
        meta.set(id, {
          title: prev.title ?? o.title ?? o.displayTitle,
          year:  prev.year ?? (o.releaseYear ? String(o.releaseYear).slice(0, 4) : null),
          type:  prev.type ?? o.entityType ?? null,
        });
      }
      for (const k in o) {
        const v = o[k];
        if (v && typeof v === "object") stack.push(v);
      }
    }
  }

  function readHydrationFromDom() {
    const el = document.getElementById("dv-web-page-hydration-data");
    if (el?.textContent) ingestHydration(el.textContent);
  }

  // After in-app navigation the hydration script in the DOM is stale: fetch
  // the current page once (same origin, small cost) and read it again.
  const fetchedPages = new Set([location.pathname + location.search]);
  let pageFetch = null;

  function refreshMetaForCurrentPage() {
    const page = location.pathname + location.search;
    if (fetchedPages.has(page)) return pageFetch ?? Promise.resolve();
    fetchedPages.add(page);
    pageFetch = fetch(location.href, { credentials: "include" })
      .then((r) => (r.ok ? r.text() : ""))
      .then((html) => {
        const m = html.match(/<script[^>]+id="dv-web-page-hydration-data"[^>]*>([\s\S]*?)<\/script>/);
        if (m) ingestHydration(m[1]);
      })
      .catch(() => {})
      .finally(() => { pageFetch = null; scheduleScan(); });
    return pageFetch;
  }

  readHydrationFromDom();

  // Per-title page: /detail/{id} → { title, year, type } of that title.
  // A film's year never changes, so the answer is stored for good.
  let detailActive = 0;
  const detailQueue = [];
  function detailLimited(fn) {
    return new Promise((resolve) => {
      detailQueue.push({ fn, resolve });
      const pump = () => {
        if (detailActive >= 2 || !detailQueue.length) return;
        detailActive++;
        const job = detailQueue.shift();
        job.fn().then(job.resolve, () => job.resolve(null)).finally(() => { detailActive--; pump(); });
      };
      pump();
    });
  }

  async function detailMeta(id, href) {
    const key = `pvmeta:${id}`;
    try {
      const stored = (await chrome.storage.local.get(key))[key];
      if (stored) { meta.set(id, stored); return stored; }
    } catch { /* extension reloaded */ }

    const found = await detailLimited(async () => {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin) return null;
      const res = await fetch(url.origin + url.pathname, { credentials: "include" });
      if (!res.ok) return null;
      const html = await res.text();
      const m = html.match(/<script[^>]+id="dv-web-page-hydration-data"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) return null;
      return headerDetailOf(JSON.parse(m[1]));
    });
    if (!found?.year) return null;

    meta.set(id, found);
    chrome.storage.local.set({ [key]: found }).catch(() => {});
    return found;
  }

  /** The detail page's own title: …headerDetail → { <gti>: { title, releaseYear, entityType } } */
  function headerDetailOf(json) {
    const stack = [json];
    let guard = 0;
    while (stack.length && guard++ < 200000) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      const hd = o.headerDetail;
      if (hd && typeof hd === "object") {
        const d = hd.releaseYear ? hd : Object.values(hd).find((v) => v?.releaseYear);
        if (d) {
          return {
            title: d.title ?? null,
            year:  String(d.releaseYear).slice(0, 4),
            type:  d.entityType ?? null,
          };
        }
      }
      for (const k in o) if (o[k] && typeof o[k] === "object") stack.push(o[k]);
    }
    return null;
  }

  // ── Card discovery ──────────────────────────────────────────────────────

  /**
   * → { host, anchor, id, title, type } for a Prime card element, or null.
   * host = the element the badge goes into (the image box).
   */
  function describeCard(card) {
    const anchor = card.querySelector('a[href*="/detail/"]');
    const id = detailIdOf(anchor?.getAttribute("href"));
    if (!id) return null;

    let host, title, type;
    if (card.dataset.testid === "card") {
      host  = card.querySelector('[data-testid="packshot"]') ?? card;
      title = card.dataset.cardTitle;
      type  = card.dataset.cardEntityType;
    } else {
      host  = card;
      title = anchor.getAttribute("aria-label") || card.querySelector("img[alt]")?.alt;
    }

    const m = meta.get(id);
    return {
      host,
      anchor,
      id,
      title: cleanTitle(m?.title || title),
      year:  m?.year ?? null,
      type:  type || m?.type || null,
    };
  }

  const isMovie = (type) => /^movie$/i.test(type ?? "");

  function scan() {
    if (!settings.enabled || dead) return;

    // Make sure in-app navigations get their page data
    refreshMetaForCurrentPage();

    const cards = document.querySelectorAll(
      'article[data-testid="card"], article[data-testid="super-carousel-card"]'
    );
    for (const card of cards) {
      const info = describeCard(card);
      if (!info) continue;
      const { host, id } = info;
      const current = host.dataset[KEY_ATTR];

      if (current === id && host.dataset.kymState === "failed") {
        if (!retryDue(id)) continue;
      } else if (current === id) {
        // Already handled; put the badge back if Prime re-rendered the card
        if (host.dataset.kymState === "done" && !host.querySelector(":scope > .kym-badge")) {
          ratingById.get(id)?.then((data) => {
            if (host.dataset[KEY_ATTR] === id) renderBadge(host, data);
          });
        }
        continue;
      }

      // New card, or a card Prime re-used for another title
      clearHost(host);
      host.dataset[KEY_ATTR] = id;
      host.dataset.kymState = "pending";
      io.observe(host);
    }
  }

  function clearHost(host) {
    io.unobserve(host);
    host.querySelector(":scope > .kym-badge")?.remove();
    delete host.dataset[KEY_ATTR];
    delete host.dataset.kymState;
  }

  // ── Rating lookup ───────────────────────────────────────────────────────

  const ratingById = new Map(); // detail id → Promise<data|null|undefined>
  const failedAt = new Map();
  const RETRY_AFTER_MS = 60_000;

  function retryDue(id) {
    const t = failedAt.get(id);
    if (t === undefined) return true;
    if (Date.now() - t < RETRY_AFTER_MS) return false;
    failedAt.delete(id);
    ratingById.delete(id);
    return true;
  }

  // Resolves to the rating data, null (nothing to show), or undefined
  // (transient failure, retried later)
  function getRating(info) {
    if (!ratingById.has(info.id)) {
      const p = lookupRating(info).catch(() => undefined);
      ratingById.set(info.id, p);
      p.then((data) => { if (data === undefined) failedAt.set(info.id, Date.now()); });
    }
    return ratingById.get(info.id);
  }

  async function lookupRating(info) {
    if (info.type && !isMovie(info.type)) return null; // TV shows, live events

    // Type or year unknown (e.g. a card loaded after the page): get page data
    if (!info.type || !info.year) {
      await refreshMetaForCurrentPage();
      let m = meta.get(info.id);
      // Rows loaded while scrolling aren't in the page data: ask the title's
      // own Prime Video page (once per film, remembered)
      if (!m?.year) m = (await detailMeta(info.id, info.anchor.getAttribute("href"))) ?? m;
      if (m) {
        info.type ??= m.type;
        info.year ??= m.year;
        if (m.title) info.title = cleanTitle(m.title);
      }
    }
    if (!isMovie(info.type)) return null; // TV shows, live events, unknown
    if (!info.title) return null;

    const cacheKey = `t:${info.title.toLowerCase()}|${info.year ?? ""}`;
    const cached = await msg({ type: "GET_CACHED", cacheKey });
    if (cached?.hit) return cached.data;
    if (dead) return undefined;

    const res = await msg({ type: "GET_RATING", cacheKey, title: info.title, year: info.year });
    if (!res?.success) return undefined;
    return res.data;
  }

  async function processHost(host) {
    const card = host.closest('article[data-testid="card"], article[data-testid="super-carousel-card"]');
    const info = card && describeCard(card);
    if (!info || host.dataset[KEY_ATTR] !== info.id) return;

    host.dataset.kymState = "loading";
    const data = await getRating(info);
    if (host.dataset[KEY_ATTR] !== info.id) return; // card changed meanwhile

    if (data === undefined) {
      host.dataset.kymState = "failed";
      setTimeout(scheduleScan, RETRY_AFTER_MS + 1000);
      return;
    }
    host.dataset.kymState = "done";
    renderBadge(host, data);
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      if (settings.enabled) processHost(e.target);
      else { delete e.target.dataset[KEY_ATTR]; delete e.target.dataset.kymState; }
    }
  }, { rootMargin: "300px 600px" });

  // ── Badge + hover card ──────────────────────────────────────────────────

  function renderBadge(host, data) {
    host.querySelector(":scope > .kym-badge")?.remove();
    if (!data || data.rating == null || isNaN(data.rating)) return;

    if (getComputedStyle(host).position === "static") host.style.position = "relative";

    const badge = document.createElement("div");
    badge.className = `kym-badge kym-badge-${tierOf(data.rating)}`;
    badge.textContent = fmtR(data.rating);
    badge.dataset.rating = String(data.rating);
    badge.title = "Letterboxd rating: open on Letterboxd";
    badge.setAttribute("role", "link");
    if (!badgeVisible(data.rating)) badge.style.display = "none";

    // The badge sits on top of Prime's card link: keep clicks for ourselves
    badge.addEventListener("pointerdown", (e) => e.stopPropagation());
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (data.url) window.open(data.url, "_blank", "noopener,noreferrer");
    });

    badge.addEventListener("mouseenter", () => showHoverCard(badge, data));
    badge.addEventListener("mouseleave", scheduleHoverCardRemoval);

    host.appendChild(badge);
    clearCornerIcons(host, badge);
  }

  /**
   * Prime shows a small "store" bag bottom-left on titles that need buying,
   * renting or a channel. Sit next to it rather than on top of it.
   */
  function clearCornerIcons(host, badge) {
    const hr = host.getBoundingClientRect();
    if (!hr.width) return;
    const rtl = getComputedStyle(host).direction === "rtl";
    let edge = 0;
    for (const svg of host.querySelectorAll("svg")) {
      if (badge.contains(svg)) continue;
      const r = svg.getBoundingClientRect();
      if (!r.width || r.width > 40 || r.height > 40 || hr.bottom - r.bottom > 30) continue;
      const fromStart = rtl ? hr.right - r.left : r.right - hr.left;
      if (fromStart > 0 && fromStart < 48) edge = Math.max(edge, fromStart);
    }
    if (edge) badge.style.insetInlineStart = `${Math.round(edge + 5)}px`;
  }

  let hoverCard = null;
  let hoverTimer = null;

  function removeHoverCard() {
    clearTimeout(hoverTimer);
    hoverCard?.remove();
    hoverCard = null;
  }

  function scheduleHoverCardRemoval() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (hoverCard && !hoverCard.matches(":hover")) removeHoverCard();
    }, 200);
  }

  function showHoverCard(badge, data) {
    if (!settings.enabled || !settings.showHoverCard) return;
    removeHoverCard();

    const count = fmtCount(data.ratingCount);
    const tier  = tierOf(data.rating);

    const hc = document.createElement("div");
    hc.className = "kym-hover-card";
    hc.innerHTML = `
      <a class="kym-hc-inner" href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">
        <div class="kym-hc-header">
          <span class="kym-hc-title">${esc(data.title ?? "")}</span>
          ${data.year ? `<span class="kym-hc-year">${esc(data.year)}</span>` : ""}
        </div>
        <div class="kym-hc-stats-row">
          <div class="kym-hc-stars">${starBar(data.rating)}</div>
          <span class="kym-hc-score kym-text-${tier}">${fmtR(data.rating)}</span>
          ${count ? `<span class="kym-hc-count">${count} ratings</span>` : ""}
        </div>
        <div class="kym-hc-footer">View on Letterboxd ↗</div>
      </a>`;
    document.body.appendChild(hc);
    hoverCard = hc;

    // Above the badge, or below it when there's no room
    const b = badge.getBoundingClientRect();
    const r = hc.getBoundingClientRect();
    const gap = 8;
    let top = b.top - r.height - gap;
    if (top < gap) top = b.bottom + gap;
    let left = Math.min(Math.max(gap, b.left), window.innerWidth - r.width - gap);
    hc.style.top  = `${top}px`;
    hc.style.left = `${left}px`;
    requestAnimationFrame(() => hc.classList.add("kym-hover-card-visible"));

    hc.addEventListener("mouseleave", scheduleHoverCardRemoval);
  }

  // Page scroll only: Prime's carousels scroll internally when a card expands on hover
  window.addEventListener("scroll", removeHoverCard, { passive: true });

  // ── Observe the SPA ─────────────────────────────────────────────────────

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 250);
  }

  new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "attributes") { scheduleScan(); return; }
      for (const n of m.addedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
      for (const n of m.removedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "data-card-title"], // cards re-used for another title
  });

  scan();
})();
