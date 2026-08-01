/**
 * popup.js — Extension popup logic
 * Manages settings persistence and cache stats display.
 */

const SETTINGS_KEY = "kym_settings";
const CACHE_STATS_KEY = "kym_stats";

const DEFAULT_SETTINGS = {
  enabled: true,
  showBadge: true,
  showHoverCard: true,
};

// ── DOM refs ──────────────────────────────────────────────────────────────
const statusDot      = document.getElementById("status-dot");
const statusText     = document.getElementById("status-text");
const statCached     = document.getElementById("stat-cached");
const statToday      = document.getElementById("stat-today");
const toggleEnabled  = document.getElementById("toggle-enabled");
const toggleBadge    = document.getElementById("toggle-badge");
const toggleHover    = document.getElementById("toggle-hover");
const clearBtn       = document.getElementById("clear-cache-btn");

// ── Load settings ─────────────────────────────────────────────────────────
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(SETTINGS_KEY, (result) => {
      resolve({ ...DEFAULT_SETTINGS, ...(result[SETTINGS_KEY] ?? {}) });
    });
  });
}

async function saveSettings(settings) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [SETTINGS_KEY]: settings }, resolve);
  });
}

// ── Cache stats ───────────────────────────────────────────────────────────
async function loadCacheStats() {
  return new Promise((resolve) => {
    chrome.storage.local.get(null, (items) => {
      // Count entries that are Letterboxd cache entries (key starts with "lb:")
      const keys = Object.keys(items).filter((k) => k.startsWith("lb:"));
      const cached = keys.length;

      // Count entries fetched today
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayTs = todayStart.getTime();

      let today = 0;
      for (const key of keys) {
        const entry = items[key];
        if (entry?.timestamp && entry.timestamp >= todayTs) today++;
      }

      resolve({ cached, today });
    });
  });
}

// ── Status detection ──────────────────────────────────────────────────────
async function detectStatus() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return "unknown";

    const url = tab.url ?? "";
    const isPrime =
      url.includes("primevideo.com") ||
      url.includes("amazon.com/gp/video") ||
      url.includes("amazon.in/gp/video");

    return isPrime ? "active" : "inactive";
  } catch {
    return "unknown";
  }
}

// ── Render ────────────────────────────────────────────────────────────────
function renderStatus(state) {
  statusDot.className = `status-dot ${state}`;
  const messages = {
    active:   "Active on Prime Video",
    inactive: "Open Prime Video to use",
    unknown:  "Ready",
  };
  statusText.textContent = messages[state] ?? "Ready";
}

function renderSettings(settings) {
  toggleEnabled.checked = settings.enabled;
  toggleBadge.checked   = settings.showBadge;
  toggleHover.checked   = settings.showHoverCard;
}

function renderStats({ cached, today }) {
  statCached.textContent = cached;
  statToday.textContent  = today;
}

// ── Event handlers ────────────────────────────────────────────────────────
async function onToggleChange() {
  const settings = {
    enabled:       toggleEnabled.checked,
    showBadge:     toggleBadge.checked,
    showHoverCard: toggleHover.checked,
  };
  await saveSettings(settings);
}

toggleEnabled.addEventListener("change", onToggleChange);
toggleBadge.addEventListener("change", onToggleChange);
toggleHover.addEventListener("change", onToggleChange);

clearBtn.addEventListener("click", async () => {
  // Remove all Letterboxd cache entries
  const items = await new Promise((res) => chrome.storage.local.get(null, res));
  const keysToRemove = Object.keys(items).filter((k) => k.startsWith("lb:"));
  await new Promise((res) => chrome.storage.local.remove(keysToRemove, res));

  clearBtn.textContent = "Cache cleared ✓";
  clearBtn.classList.add("cleared");

  setTimeout(() => {
    clearBtn.textContent = "Clear cache";
    clearBtn.classList.remove("cleared");
    renderStats({ cached: 0, today: 0 });
  }, 2000);
});

// ── Init ──────────────────────────────────────────────────────────────────
async function init() {
  const [settings, stats, status] = await Promise.all([
    loadSettings(),
    loadCacheStats(),
    detectStatus(),
  ]);

  renderSettings(settings);
  renderStats(stats);
  renderStatus(status);
}

init();
