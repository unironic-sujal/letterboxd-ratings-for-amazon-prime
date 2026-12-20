# 🎬 Letterboxd Ratings for Amazon Prime

> See Letterboxd ratings instantly while browsing Amazon Prime Video — no tab switching, no searching.

![Extension badge showing Letterboxd rating on a Prime Video card](icons/icon128.png)

---

## What it does

When you're scrolling through Prime Video, **Letterboxd Ratings for Amazon Prime** fetches the Letterboxd rating for every movie card on screen and shows it as a color-coded badge in the card's bottom-left corner. TV shows are skipped. Click a badge to open the film on Letterboxd.

Hover the badge for a detail card:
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
3. Copy `manifest.firefox.json` over `manifest.json` (Firefox 121+, Manifest V3), then select it

---

## How matching works

There is **no public Letterboxd API**, and Letterboxd blocks automated requests to its `/tmdb/`, `/imdb/` and `/search/` pages. Film pages (`letterboxd.com/film/{slug}/`) are served, so the extension:

1. Reads what each card is from Prime Video itself: the card's `data-card-entity-type` (Movie / TV Show) and the page's hydration data (title + release year)
2. Finds the film on TMDB by exact title and year (`api.tmdb.org`, falling back to `api.themoviedb.org`, which some ISPs such as Jio block)
3. Tries the Letterboxd slugs that film would have (`title`, `title-year`, original title, year ±1) and accepts a page **only if its TMDB id is the same film**
4. Caches the result (1 / 7 / 30 days, your choice; misses are re-checked after a day)

Same-name films (*The Boy* 2015 vs 2016, *Jailer* 2023 Tamil vs Malayalam) get the right rating, or no badge, never a wrong one.

---

## Privacy

- **No personal data is collected or sent** — the extension only requests public pages: Letterboxd film pages, TMDB movie search (title + year), and the current Prime Video page
- Ratings are cached locally in `chrome.storage.local`
- No analytics, no tracking

---

## Project structure

```
letterboxd-ratings-for-amazon-prime/
├── manifest.json               # Chrome / Edge (MV3)
├── manifest.firefox.json       # Firefox (MV3, 121+)
├── background/
│   ├── background.js           # Service worker — handles all Letterboxd fetches
│   ├── letterboxd.js           # TMDB-verified Letterboxd lookup + page parser
│   └── cache.js                # TTL cache (user-chosen; misses 1 day)
├── content/
│   └── content.js              # Card detection, Prime data, badge + hover card
├── ui/
│   └── styles.css              # Badge + hover card styles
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
- [x] Smart caching (1 / 7 / 30 days)
- [x] "Minimum rating" filter (hide low-rated badges)
- [ ] Netflix support
- [ ] Disney+ support
- [ ] Firefox polished build

---

## License

MIT — free to use, modify, and share.
