/**
 * letterboxd.js — Fetch and parse Letterboxd film rating
 *
 * Strategy:
 * 1. Convert title to slug (e.g. "The Dark Knight" → "the-dark-knight")
 * 2. Fetch letterboxd.com/film/{slug}/ from the background service worker
 *    (extension fetches bypass Cloudflare — treated as real browser requests)
 * 3. Parse JSON-LD <script type="application/ld+json"> in the <head>
 *    → aggregateRating.ratingValue, aggregateRating.ratingCount
 * 4. If slug returns 404, retry with slug + "-" + year
 */

/**
 * Converts a movie title into a Letterboxd URL slug.
 * @param {string} title
 * @returns {string}
 */
export function titleToSlug(title) {
  return title
    .toLowerCase()
    .normalize("NFD")                          // decompose accented chars
    .replace(/[\u0300-\u036f]/g, "")           // strip accent marks
    .replace(/[''`]/g, "")                     // strip apostrophes
    .replace(/[^a-z0-9\s-]/g, "")             // strip remaining special chars
    .trim()
    .replace(/\s+/g, "-");                     // spaces → hyphens
}

/**
 * Fetches and parses Letterboxd rating for a film.
 * @param {string} title
 * @param {string|number} [year]
 * @returns {Promise<{rating: number, ratingCount: number, year: string, slug: string, url: string} | null>}
 */
async function getTmdbInfo(title, year) {
  try {
    const res = await fetch(`https://api.themoviedb.org/3/search/multi?api_key=15d2ea6d0dc1d476efbca3eba2b9bbfb&query=${encodeURIComponent(title)}`);
    if (res.status === 429) {
      console.warn(`[KYM] TMDB Rate Limit Exceeded for "${title}"`);
      return { isTv: true, tmdbId: null }; // Conservatively abort to prevent wrong ratings
    }
    const data = await res.json();
    if (data.results && data.results.length > 0) {
      // Find all exact title matches
      let exactMatches = data.results.filter(m => (m.title || m.name)?.toLowerCase() === title.toLowerCase());
      
      // Sort exact matches by vote_count descending. This is much more stable than TMDB's default 'popularity'
      // which fluctuates daily. This ensures we prioritize well-known movies over obscure collisions.
      exactMatches.sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
      
      // If a year was provided by Prime Video, strictly filter the exact matches by that year (±1 tolerance)
      if (year && exactMatches.length > 1) {
        const targetYear = parseInt(year);
        const yearMatches = exactMatches.filter(m => {
          const mYearStr = m.release_date || m.first_air_date || "";
          if (!mYearStr) return false;
          const mYear = parseInt(mYearStr.substring(0, 4));
          return Math.abs(mYear - targetYear) <= 1;
        });
        if (yearMatches.length > 0) {
          exactMatches = yearMatches;
        }
      }
      
      let bestMatch;
      if (exactMatches.length > 0) {
        const topTv = exactMatches.find(m => m.media_type === "tv");
        const topMovie = exactMatches.find(m => m.media_type === "movie");
        
        if (topTv && topMovie) {
          // If the movie has a decent number of votes, it's a real, famous movie (e.g. 21 Jump Street, The Lincoln Lawyer).
          // Since Letterboxd is for movies, we prioritize it over the TV show.
          if (topMovie.vote_count > 300) {
            bestMatch = topMovie;
          } 
          // If the movie is obscure and the TV show is popular, assume it's the TV show
          else if (topTv.popularity > topMovie.popularity * 5 || topTv.vote_count > topMovie.vote_count * 5) {
            bestMatch = topTv;
          } 
          // Default to movie
          else {
            bestMatch = topMovie;
          }
        } else {
          bestMatch = exactMatches[0];
        }
      } else {
        // No exact match. Just use the most popular result.
        bestMatch = data.results[0];
      }
      
      const isTv = bestMatch.media_type === "tv";
      return { isTv, tmdbId: bestMatch.id };
    }
  } catch (err) {
    console.warn("[KYM] TMDB lookup failed:", err.message);
  }
  return { isTv: false, tmdbId: null };
}

export async function fetchLetterboxdRating(title, year = null) {
  const baseSlug = titleToSlug(title);

  // Always check TMDB. If we get a TMDB ID, we can fetch the EXACT Letterboxd page instantly.
  const tmdbInfo = await getTmdbInfo(title, year);
  
  if (tmdbInfo.isTv) {
    console.log(`[KYM] Ignored "${title}" (TMDB identified as TV show)`);
    return null;
  }

  // ── 1. The Bulletproof Way: Fetch by TMDB ID ──────────────────────
  if (tmdbInfo.tmdbId) {
    try {
      console.log(`[KYM] Fetching "${title}" via TMDB ID ${tmdbInfo.tmdbId}`);
      // Letterboxd will natively 302 redirect this URL to the exact film page!
      const result = await fetchAndParse(`https://letterboxd.com/tmdb/${tmdbInfo.tmdbId}`, null);
      if (result) return result;
    } catch {
      console.warn(`[KYM] TMDB ID lookup failed for "${title}"`);
    }
  }

  // ── 2. Fallback: Try the bare slug ─────────────────────────────────
  try {
    const result = await fetchAndParse(`https://letterboxd.com/film/${baseSlug}/`, baseSlug);
    if (result) return result;
  } catch {
    // Ignore and proceed to search
  }

  // ── 3. Final Fallback: Native Search ───────────────────────────────
  console.log(`[KYM] Fallbacks failed for "${title}". Trying search.`);
  return await searchLetterboxd(title);
}

/**
 * Searches Letterboxd for a film title and returns the top result.
 * Letterboxd's search prioritizes the most popular/relevant film.
 * @param {string} title
 * @returns {Promise<object|null>}
 */
async function searchLetterboxd(title) {
  const query = encodeURIComponent(title);
  const searchUrl = `https://letterboxd.com/search/films/${query}/`;

  const response = await fetch(searchUrl, {
    method: "GET",
    headers: {
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.5",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    },
    credentials: "omit",
  });

  if (!response.ok) {
    console.warn(`[KYM] Search returned HTTP ${response.status}`);
    return null;
  }
  const html = await response.text();

  // Extract film slugs from search results — multiple patterns to handle
  // different Letterboxd HTML structures
  const patterns = [
    // Search result list items: <a href="/film/gladiator/"> inside result containers
    /class=["'][^"']*film-detail[^"']*["'][\s\S]*?href="\/film\/([^/"]+)\//,
    // Alternative: data-film-slug attribute
    /data-film-slug=["']([^"']+)["']/,
    // Generic film link (last resort, skipping common non-result paths)
    /href="\/film\/([a-z0-9][a-z0-9-]+[a-z0-9])\//,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1]) {
      const slug = match[1];
      console.log(`[KYM] Search extracted slug: "${slug}" for "${title}"`);
      const filmUrl = `https://letterboxd.com/film/${slug}/`;
      return await fetchAndParse(filmUrl, slug);
    }
  }

  console.warn(`[KYM] Search found no results for "${title}"`);
  return null;
}

/**
 * Fetches a Letterboxd film page and extracts rating data.
 * @param {string} url
 * @param {string} slug
 * @returns {Promise<object|null>}
 */
async function fetchAndParse(url, slugFallback) {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.5",
      "Cache-Control": "no-cache",
    },
    credentials: "omit",
    redirect: "follow"
  });

  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error(`HTTP ${response.status}`);
  }

  // The final URL after any redirects (e.g., from TMDB ID to the actual film page)
  const finalUrl = response.url;
  
  // Extract slug from final URL if we used TMDB redirect (https://letterboxd.com/film/the-slug/)
  let finalSlug = slugFallback;
  const match = finalUrl.match(/\/film\/([^/]+)\/?/);
  if (match) {
    finalSlug = match[1];
  }

  const html = await response.text();
  return parseLetterboxdHTML(html, finalSlug, finalUrl);
}

/**
 * Parses the Letterboxd HTML to extract rating info.
 * Primary:   JSON-LD aggregateRating block in <head>
 * Fallback:  <meta> twitter:data2 tag
 * @param {string} html
 * @param {string} slug
 * @param {string} url
 * @returns {object|null}
 */
function parseLetterboxdHTML(html, slug, url) {
  // ── Strategy 1: JSON-LD structured data (most reliable) ──────────────────
  const jsonLdMatches = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );

  for (const match of jsonLdMatches) {
    try {
      let jsonStr = match[1].trim();
      // Letterboxd sometimes wraps JSON-LD in CDATA tags which breaks JSON.parse()
      if (jsonStr.startsWith('/* <![CDATA[ */')) {
        jsonStr = jsonStr.substring('/* <![CDATA[ */'.length);
      }
      if (jsonStr.endsWith('/* ]]> */')) {
        jsonStr = jsonStr.substring(0, jsonStr.length - '/* ]]> */'.length);
      }
      
      const json = JSON.parse(jsonStr.trim());
      const entries = Array.isArray(json) ? json : [json];

      for (const entry of entries) {
        if (entry.aggregateRating) {
          const rating = parseFloat(entry.aggregateRating.ratingValue);
          const ratingCount = parseInt(entry.aggregateRating.ratingCount, 10);
          const year = extractYear(html);

          if (!isNaN(rating)) {
            return {
              rating: Math.round(rating * 100) / 100,  // e.g. 4.26
              ratingCount: isNaN(ratingCount) ? null : ratingCount,
              year,
              slug,
              url,
            };
          }
        }
      }
    } catch {
      // Malformed JSON-LD, try next match
    }
  }

  // ── Strategy 2: Twitter meta tag fallback ────────────────────────────────
  // <meta name="twitter:data2" content="4.26 out of 5">
  const metaMatch = html.match(
    /<meta[^>]+name=["']twitter:data2["'][^>]+content=["']([\d.]+)\s+out\s+of\s+\d["']/i
  );
  if (metaMatch) {
    const rating = parseFloat(metaMatch[1]);
    const year = extractYear(html);
    if (!isNaN(rating)) {
      return { rating, ratingCount: null, year, slug, url };
    }
  }

  // ── Strategy 3: data-average-rating attribute ────────────────────────────
  const dataAttrMatch = html.match(/data-average-rating=["']([\d.]+)["']/i);
  if (dataAttrMatch) {
    const rating = parseFloat(dataAttrMatch[1]);
    const year = extractYear(html);
    if (!isNaN(rating)) {
      return { rating, ratingCount: null, year, slug, url };
    }
  }

  return null; // Could not parse rating
}

/**
 * Extracts release year from Letterboxd HTML.
 * @param {string} html
 * @returns {string|null}
 */
function extractYear(html) {
  // <div class="releaseyear"><a href="...">2010</a></div>
  const yearMatch = html.match(/class=["']releaseyear["'][^>]*>[\s\S]*?(\d{4})/i);
  if (yearMatch) return yearMatch[1];

  // Fallback: og:title often includes year e.g. "Inception (2010)"
  const ogMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["'][^"']*\((\d{4})\)["']/i);
  if (ogMatch) return ogMatch[1];

  return null;
}
