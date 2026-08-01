# 🎬 Letterboxd Ratings for Amazon Prime

> See Letterboxd ratings instantly while browsing Amazon Prime Video — no tab switching, no searching.

![Extension badge showing Letterboxd rating on a Prime Video card](icons/icon128.png)

---

## What it does

When you're scrolling through Prime Video, **Letterboxd Ratings for Amazon Prime** silently fetches the Letterboxd rating for every movie card on screen and overlays it directly on the poster — before you even hover.

On hover, you get a full panel:
- ★ Letterboxd weighted average rating (e.g. **4.26**)  
- Number of ratings (e.g. **1.4M**)  
- Release year  
- Direct link to the Letterboxd film page  

---

## Installation (Chrome / Edge)

1. Download or clone this repo
2. Open `chrome://extensions` (or `edge://extensions`)
3. Enable **Developer Mode** (top right toggle)
4. Click **Load unpacked**
5. Select the `letterboxd-ratings-for-amazon-prime` folder
6. Browse Prime Video — ratings appear automatically ✓

## Installation (Firefox)

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select `manifest.firefox.json`

> **Note:** For a permanent Firefox install, copy `manifest.firefox.json` → `manifest.json` before loading

---

## How Letterboxd data is fetched

There is **no public Letterboxd API**. This extension uses the browser's native fetch context (from the background service worker), which:
- Sends a real browser request to `letterboxd.com/film/{slug}/`
- Bypasses Cloudflare (extension requests are indistinguishable from regular browser visits)
- Parses the `aggregateRating` from the page's JSON-LD structured data
- Caches results for **7 days** to avoid re-fetching

No keys, no accounts, no proxies needed.

---

## Slug disambiguation

Some films share titles (e.g. *Scarface* 1932 vs 1983). The extension tries:
1. `letterboxd.com/film/scarface/`
2. `letterboxd.com/film/scarface-1983/` (if year is detected)

---

## Privacy

- **No data is sent to any server** — all fetches go directly from your browser to Letterboxd
- Ratings are cached locally in `chrome.storage.local`
- No analytics, no tracking

---

## Project structure

```
letterboxd-ratings-for-amazon-prime/
├── manifest.json               # Chrome / Edge (MV3)
├── manifest.firefox.json       # Firefox (MV2)
├── background/
│   ├── background.js           # Service worker — handles all Letterboxd fetches
│   ├── letterboxd.js           # Fetch + JSON-LD parser (3-strategy fallback)
│   └── cache.js                # 7-day TTL cache
├── content/
│   ├── content.js              # Coordinator: detect → fetch → inject
│   └── detector.js             # (reference) Prime Video DOM selectors
├── ui/
│   └── styles.css              # Dark glassmorphism badge + hover card
├── popup/
│   ├── popup.html / .css / .js # Extension settings popup
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Roadmap

- [x] Amazon Prime Video support
- [x] Letterboxd badge + hover card
- [x] 7-day smart caching
- [ ] Netflix support
- [ ] Disney+ support
- [ ] "Minimum rating" filter (hide low-rated content)
- [ ] Firefox polished build

---

## License

MIT — free to use, modify, and share.
