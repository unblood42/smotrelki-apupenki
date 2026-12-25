// shared.js
// Общие данные и функции для главной страницы и страницы колеса

// ---------- DEBUG ----------
// Переключи на false, чтобы отключить логи в продакшене.
// Ошибки (console.error) продолжают работать всегда.
const DEBUG = true;

function log(...args) {
  if (DEBUG) console.log(...args);
}

function warn(...args) {
  if (DEBUG) console.warn(...args);
}

// ---------- Глобальные переменные состояния ----------
let allFilms = [];
let filteredFilms = [];
let currentSortType = "year";
let sortDirection = "asc";
let defaultSortDirection = "asc";
let activeGenres = [];
let showOnlyFavorites = false;
let searchQuery = "";
let yearFrom = "";
let yearTo = "";
let durationFilter = null; // объект { min, max } в минутах, или null
let excludedFilmIds = new Set(); // set id фильмов, которые не участвуют в колесе

// Для избранного используем window.userFavorites, который обновляется из auth.js

// ---------- Загрузка фильмов ----------
// Читает из Firebase. Если Firebase пусто — bootstrap из films.json.
// Результат кешируется на время сессии.
let _filmsLoadPromise = null;

async function loadAllFilmsFromFirebase() {
  if (_filmsLoadPromise) return _filmsLoadPromise;

  _filmsLoadPromise = (async () => {
    try {
      const snapshot = await firebase.database().ref("films").once("value");
      const data = snapshot.val();
      if (data && Object.keys(data).length > 0) {
        log(`✅ Загружено ${Object.keys(data).length} фильмов из Firebase`);
        return Object.keys(data)
          .map((key) => ({ id: Number(key), ...data[key] }))
          .sort((a, b) => a.id - b.id);
      }
      warn("⚠️ Firebase films пусто, используем films.json как bootstrap");
    } catch (e) {
      console.error("Ошибка чтения films из Firebase:", e);
    }

    const resp = await fetch("films.json");
    if (!resp.ok) throw new Error("Не удалось загрузить films.json");
    const films = await resp.json();
    log(`📁 Загружено ${films.length} фильмов из films.json`);
    return films;
  })();

  return _filmsLoadPromise;
}

// ---------- Конфигурация TMDB ----------
// Все запросы идут через собственный Cloudflare Worker-прокси.
// Ключ API хранится в переменных воркера и на фронт не попадает.
const TMDB_API_URL = "https://tmdb-proxy.agreeniaev17.workers.dev";
const TMDB_IMAGE_BASE_URL = `${TMDB_API_URL}/img/w500`;

// Ключи localStorage (используются только когда пользователь не авторизован)
const TMDB_CACHE_KEY = "tmdb_cache";
const TMDB_GENRES_CACHE_KEY = "tmdb_genres";
const FAVORITES_STORAGE_KEY = "filmFavorites";
let filterStateKey = "filmFilterState";
const EXCLUDED_STORAGE_KEY = "excludedFilmIds"; // для колеса

// ---------- Функция для запроса через прокси с повторными попытками ----------
async function fetchWithProxy(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (resp.ok) return await resp.json();
      if (resp.status >= 400 && resp.status < 500) {
        warn(`TMDB ответил ${resp.status} для ${url}`);
        return null;
      }
    } catch (e) {
      warn(`Попытка ${attempt + 1}/${retries + 1} не удалась:`, e.message);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error("TMDB недоступен после ретраев");
}

// ---------- Сохранение состояния фильтров (всегда в localStorage) ----------
function saveFilterState() {
  const state = {
    sortType: currentSortType,
    sortDirection: sortDirection,
    activeGenres: activeGenres,
    showOnlyFavorites: showOnlyFavorites,
    searchQuery: searchQuery,
    yearFrom: yearFrom,
    yearTo: yearTo,
  };
  localStorage.setItem(filterStateKey, JSON.stringify(state));
}

function loadFilterState() {
  const saved = localStorage.getItem(filterStateKey);
  if (saved) {
    try {
      const state = JSON.parse(saved);
      currentSortType = state.sortType || currentSortType;
      sortDirection = state.sortDirection || "asc";
      activeGenres = state.activeGenres || [];
      showOnlyFavorites = state.showOnlyFavorites || false;
      searchQuery = state.searchQuery || "";
      yearFrom = state.yearFrom || "";
      yearTo = state.yearTo || "";
    } catch (e) {
      warn("Не удалось загрузить состояние фильтров", e);
    }
  }
}

// ---------- Избранное (с учётом Firebase) ----------
function getFavorites() {
  if (window.currentUser) {
    return window.userFavorites || [];
  } else {
    const stored = localStorage.getItem(FAVORITES_STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  }
}

function saveFavorites(favorites) {
  if (window.currentUser) {
    saveFavoritesToFirebase(favorites); // функция из auth.js
  } else {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
  }
}

function toggleFavorite(filmId) {
  let favorites = getFavorites();
  if (favorites.includes(filmId)) {
    favorites = favorites.filter((id) => id !== filmId);
  } else {
    favorites.push(filmId);
  }
  saveFavorites(favorites);
  // Не вызываем applySortAndFilter, т.к. это будет делать вызывающий код
}

// ---------- Исключённые (для колеса) ----------
function getExcluded() {
  if (window.currentUser) {
    return window.userExcluded || new Set();
  } else {
    const stored = localStorage.getItem(EXCLUDED_STORAGE_KEY);
    return stored ? new Set(JSON.parse(stored)) : new Set();
  }
}

function saveExcluded(excludedSet) {
  const arr = Array.from(excludedSet);
  if (window.currentUser) {
    saveExcludedToFirebase(arr); // функция из auth.js
  } else {
    localStorage.setItem(EXCLUDED_STORAGE_KEY, JSON.stringify(arr));
  }
}

// ---------- Универсальный поиск по фильму ----------
// Ищет в title, originalTitle, director (case-insensitive).
// Возвращает true, если запрос пустой ИЛИ найдено совпадение.
const CLOUDINARY_CLOUD_NAME = "fuwoznkt";
const CLOUDINARY_UPLOAD_PRESET = "marathon_covers";

function collectionImageUrl(value) {
  if (typeof value !== "string") return "";
  const prefix = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/`;
  return value.startsWith(prefix) ? value : "";
}

function collectionShowsOnHome(collection) {
  return collection.showOnHome ?? (Number.isInteger(collection.homePosition) && collection.homePosition > 0);
}

function collectionYearRange(films) {
  const years = films.map((film) => Number(film.year)).filter((year) => Number.isInteger(year) && year > 0);
  if (!years.length) return "";
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? String(first) : `${first}–${last}`;
}

function renderSkeletons(container, count = 12) {
  if (!container) return;
  const skeletonHtml = Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card">
        <div class="skeleton-poster"></div>
        <div class="skeleton-info">
          <div class="skeleton-line skeleton-title"></div>
          <div class="skeleton-line skeleton-year"></div>
          <div class="skeleton-line skeleton-genres"></div>
          <div class="skeleton-line skeleton-meta"></div>
        </div>
      </div>
    `,
    )
    .join("");
  container.innerHTML = skeletonHtml;
}

function formatCollectionFilmCount(membership) {
  const count = Object.keys(membership || {}).length;
  const word = { one: "фильм", few: "фильма", many: "фильмов", other: "фильма" };
  return `${count} ${word[new Intl.PluralRules("ru").select(count)]}`;
}

function orderCollectionFilms(films, membership = {}) {
  const position = (id) => Number.isInteger(membership[id]) ? membership[id] : Infinity;
  return films.filter((film) => Object.hasOwn(membership, film.id)).sort((a, b) =>
    (position(a.id) - position(b.id)) ||
    ((Number(b.year) || 0) - (Number(a.year) || 0)) ||
    a.id - b.id,
  );
}

function matchesSearch(film, query) {
  if (!query) return true;
  const q = String(query).toLowerCase().trim();
  if (!q) return true;

  const fields = [film.title, film.originalTitle, film.director];
  return fields.some((f) => f && String(f).toLowerCase().includes(q));
}

function applyFilters() {
  let filtered = allFilms;

  if (searchQuery.trim() !== "") {
    filtered = filtered.filter((film) => matchesSearch(film, searchQuery));
  }

  if (yearFrom !== "") {
    const from = parseInt(yearFrom, 10);
    if (!isNaN(from)) filtered = filtered.filter((film) => film.year >= from);
  }
  if (yearTo !== "") {
    const to = parseInt(yearTo, 10);
    if (!isNaN(to)) filtered = filtered.filter((film) => film.year <= to);
  }

  if (durationFilter) {
    const { min, max } = durationFilter;
    filtered = filtered.filter((film) => {
      const dur = film.durationMinutes;
      if (!dur) return false;
      return dur >= min && dur <= max;
    });
  }

  if (activeGenres.length > 0) {
    filtered = filtered.filter((film) =>
      film.genres?.some((genre) => activeGenres.includes(genre)),
    );
  }

  if (showOnlyFavorites) {
    const favorites = getFavorites();
    filtered = filtered.filter((film) => favorites.includes(film.id));
  }

  return filtered;
}

function sortFilms(films) {
  const sorted = [...films];
  if (currentSortType === "default") {
    sorted.sort((a, b) => {
      const yearDifference = (Number(a.year) || 0) - (Number(b.year) || 0);
      return (defaultSortDirection === "desc" ? -yearDifference : yearDifference) || a.id - b.id;
    });
  } else if (currentSortType === "year") {
    sorted.sort((a, b) =>
      sortDirection === "asc" ? a.year - b.year : b.year - a.year,
    );
  } else if (currentSortType === "title") {
    sorted.sort((a, b) => {
      const comparison = a.title.localeCompare(b.title, "ru");
      return sortDirection === "asc" ? comparison : -comparison;
    });
  } else if (currentSortType === "genre") {
    sorted.sort((a, b) => {
      const genreA = a.genres[0] || "";
      const genreB = b.genres[0] || "";
      const comparison = genreA.localeCompare(genreB, "ru");
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }
  return sorted;
}

function updateFilteredFilms(renderCallback) {
  filteredFilms = applyFilters();
  filteredFilms = sortFilms(filteredFilms);
  if (renderCallback) renderCallback();
}

// ---------- Работа с TMDB ----------
async function getGenres() {
  const cached = localStorage.getItem(TMDB_GENRES_CACHE_KEY);
  if (cached) {
    const { genres, timestamp } = JSON.parse(cached);
    if (Date.now() - timestamp < 7 * 24 * 60 * 60 * 1000) {
      return genres;
    }
  }
  try {
    const resp = await fetch(`${TMDB_API_URL}/genre/movie/list?language=ru-RU`);
    if (!resp.ok) throw new Error("Ошибка загрузки жанров");
    const data = await resp.json();
    const genresMap = {};
    data.genres.forEach((g) => (genresMap[g.id] = g.name));
    localStorage.setItem(
      TMDB_GENRES_CACHE_KEY,
      JSON.stringify({ genres: genresMap, timestamp: Date.now() }),
    );
    return genresMap;
  } catch (error) {
    console.error("Ошибка получения жанров:", error);
    return {};
  }
}

async function getMovieDataFromTMDB(film) {
  const title = film.title;
  const year = film.year;
  const originalTitle = film.original_title || title;

  const cache = JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) || "{}");
  const cacheKey = `${title}_${year}`;
  const storeMovie = (data) => {
    try {
      const latestCache = JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) || "{}");
      latestCache[cacheKey] = { data, timestamp: Date.now() };
      localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(latestCache));
    } catch (error) {
      warn("Не удалось обновить кеш TMDB:", error.message);
    }
    return data;
  };

  if (
    cache[cacheKey]?.data && Object.hasOwn(cache[cacheKey].data, "releaseDate") &&
    (!film.tmdbId || Number(film.tmdbId) === Number(cache[cacheKey].data.tmdbId)) &&
    Date.now() - cache[cacheKey].timestamp < 7 * 24 * 60 * 60 * 1000
  ) {
    log(`✅ Из кеша: ${title}`);
    const cachedData = { ...cache[cacheKey].data };
    if (cachedData.poster) {
      cachedData.poster = normalizePosterUrl(cachedData.poster);
    }
    return cachedData;
  }

  try {
    if (film.tmdbId) {
      const details = await getMovieDetailsFromTMDB(film.tmdbId);
      if (details) return storeMovie(details);
    }

    log(`🔍 Ищем: ${title} (${year})`);

    // Поиск фильма
    const searchUrl = `${TMDB_API_URL}/search/movie?query=${encodeURIComponent(originalTitle)}&year=${year}&language=ru-RU`;
    const searchData = await fetchWithProxy(searchUrl);

    if (!searchData.results || searchData.results.length === 0) {
      warn(`❌ Не найдено фильмов по запросу "${title}"`);
      return null;
    }

    let movie = searchData.results[0];
    if (year) {
      const exactYearMatch = searchData.results.find(
        (m) => m.release_date && m.release_date.startsWith(String(year)),
      );
      if (exactYearMatch) {
        movie = exactYearMatch;
        log(`✅ Найден фильм с точным годом ${year}: ${movie.title}`);
      }
    }

    // Получение деталей
    const detailUrl = `${TMDB_API_URL}/movie/${movie.id}?language=ru-RU&append_to_response=credits`;
    const detailData = await fetchWithProxy(detailUrl);

    let director = "";
    if (detailData.credits && detailData.credits.crew) {
      const directorObj = detailData.credits.crew.find(
        (person) => person.job === "Director",
      );
      director = directorObj ? directorObj.name : "";
    }

    const genresMap = await getGenres();
    const genreNames = movie.genre_ids
      .map((id) => genresMap[id] || "")
      .filter((g) => g);

    const result = {
      tmdbId: movie.id,
      title: movie.title || "",
      originalTitle: movie.original_title || "",
      poster: movie.poster_path
        ? `${TMDB_IMAGE_BASE_URL}${movie.poster_path}`
        : "",
      genres: genreNames,
      rating: movie.vote_average ? movie.vote_average.toFixed(1) : "",
      description: movie.overview || "",
      year: movie.release_date ? movie.release_date.split("-")[0] : year,
      releaseDate: detailData.release_date || movie.release_date || "",
      director: director,
      duration: detailData.runtime
        ? `${Math.floor(detailData.runtime / 60)} ч ${detailData.runtime % 60} мин`
        : "",
      durationMinutes: detailData.runtime || null,
    };

    return storeMovie(result);
  } catch (error) {
    console.error(`🔥 Ошибка для "${title}":`, error);
    return null;
  }
}

// ---------- Поиск списка фильмов в TMDB (для админки) ----------
// Возвращает массив кандидатов без деталей (только базовые поля из search).
async function searchMoviesInTMDB(query, year) {
  const params = new URLSearchParams({
    query: query,
    language: "ru-RU",
  });
  if (year) params.set("year", year);

  const url = `${TMDB_API_URL}/search/movie?${params.toString()}`;
  try {
    const data = await fetchWithProxy(url);
    if (!data || !data.results) return [];
    return data.results;
  } catch (e) {
    warn("searchMoviesInTMDB error:", e.message);
    return [];
  }
}

const tmdbPosterRequests = new Map();

function getMoviePostersFromTMDB(tmdbId) {
  const id = Number(tmdbId);
  if (!Number.isSafeInteger(id) || id < 1) return Promise.resolve([]);
  if (!tmdbPosterRequests.has(id)) {
    const request = fetchWithProxy(`${TMDB_API_URL}/movie/${id}?append_to_response=images`)
      .then((data) => {
        if (!Array.isArray(data?.images?.posters)) throw new Error("TMDB не вернул постеры");
        const posters = new Map();
        for (const image of data.images.posters) {
          const path = image?.file_path;
          if (typeof path !== "string" || !/^\/[a-z\d_-]+\.(?:jpg|jpeg|png|webp)$/i.test(path)) continue;
          posters.set(path, {
            path,
            url: `${TMDB_IMAGE_BASE_URL}${path}`,
            thumbnailUrl: `${TMDB_IMAGE_BASE_URL.replace(/\/w500$/, "/w185")}${path}`,
            language: image.iso_639_1 || null,
          });
        }
        return [...posters.values()];
      })
      .catch((error) => {
        tmdbPosterRequests.delete(id);
        throw error;
      });
    tmdbPosterRequests.set(id, request);
  }
  return tmdbPosterRequests.get(id);
}

function resolveFilmPoster(film, automaticPoster) {
  return (film.tmdbPosterPath && film.poster) || automaticPoster || film.poster;
}

// ---------- Детали фильма по TMDB id ----------
// Возвращает обогащённый объект с tmdbId, готовый для сохранения в Firebase.
async function getMovieDetailsFromTMDB(tmdbId) {
  const url = `${TMDB_API_URL}/movie/${tmdbId}?language=ru-RU&append_to_response=credits`;
  try {
    const detail = await fetchWithProxy(url);
    if (!detail) return null;

    let director = "";
    if (detail.credits && detail.credits.crew) {
      const directorObj = detail.credits.crew.find((p) => p.job === "Director");
      director = directorObj ? directorObj.name : "";
    }

    const genreNames = (detail.genres || []).map((g) => g.name);

    return {
      tmdbId: detail.id,
      title: detail.title || "",
      originalTitle: detail.original_title || "",
      poster: detail.poster_path
        ? `${TMDB_IMAGE_BASE_URL}${detail.poster_path}`
        : "",
      genres: genreNames,
      rating: detail.vote_average ? detail.vote_average.toFixed(1) : "",
      description: detail.overview || "",
      year: detail.release_date
        ? parseInt(detail.release_date.split("-")[0], 10)
        : null,
      releaseDate: detail.release_date || "",
      director: director,
      duration: detail.runtime
        ? `${Math.floor(detail.runtime / 60)} ч ${detail.runtime % 60} мин`
        : "",
      durationMinutes: detail.runtime || null,
    };
  } catch (e) {
    warn("getMovieDetailsFromTMDB error:", e.message);
    return null;
  }
}

// ---------- Прогрессивное обогащение фильмов из TMDB ----------
// Рендерит сразу из films.json, а TMDB-данные подливает в фоне.
// onUpdate вызывается батчами (дебаунс 200 мс), чтобы не рендерить 69 раз подряд.
async function enrichFilmsProgressively(films, onUpdate) {
  const enriched = [...films];
  let scheduled = false;

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      if (onUpdate) onUpdate([...enriched]);
    }, 200);
  }

  await Promise.all(
    films.map(async (film, index) => {
      try {
        const tmdbData = await getMovieDataFromTMDB(film);
        if (!tmdbData) return;
        enriched[index] = {
          ...film,
          releaseDate: film.releaseDate ||
            ((!film.tmdbId || Number(film.tmdbId) === Number(tmdbData.tmdbId)) ? tmdbData.releaseDate : ""),
          poster: resolveFilmPoster(film, tmdbData.poster),
          genres:
            film.genres && film.genres.length > 0
              ? film.genres
              : tmdbData.genres && tmdbData.genres.length
                ? tmdbData.genres
                : film.genres,
          rating: tmdbData.rating || film.rating,
          description: tmdbData.description || film.description || "",
          director: film.director || tmdbData.director || "",
          duration: tmdbData.duration || film.duration || "—",
          durationMinutes: tmdbData.durationMinutes || null,
        };
        scheduleUpdate();
      } catch (e) {
        warn(`Не удалось обогатить "${film.title}":`, e.message);
      }
    }),
  );

  // Финальный рендер гарантированно
  if (onUpdate) onUpdate([...enriched]);
  return enriched;
}

// ---------- Работа с жанрами (UI) ----------
function populateGenreList(items = allFilms) {
  const genreListContainer = document.querySelector(".genre-list");
  if (!genreListContainer) return;

  const allGenres = new Set();
  items.forEach((item) => {
    item.genres?.forEach((genre) => allGenres.add(genre));
  });
  const sortedGenres = Array.from(allGenres).sort((a, b) =>
    a.localeCompare(b, "ru"),
  );

  genreListContainer.innerHTML = "";
  sortedGenres.forEach((genre) => {
    const genreItem = document.createElement("div");
    genreItem.className = "genre-item";
    genreItem.dataset.genre = genre;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = genre;
    checkbox.id = `genre-${slugify(genre)}`;
    checkbox.addEventListener("change", () => updateActiveGenres());

    const label = document.createElement("label");
    label.htmlFor = checkbox.id;
    label.textContent = genre;

    genreItem.appendChild(checkbox);
    genreItem.appendChild(label);
    genreListContainer.appendChild(genreItem);
  });
}

function filterGenreList(query) {
  const items = document.querySelectorAll(".genre-item");
  const lowerQuery = query.toLowerCase();
  items.forEach((item) => {
    const genre = item.dataset.genre.toLowerCase();
    item.style.display = genre.includes(lowerQuery) ? "flex" : "none";
  });
}

function updateActiveGenres() {
  activeGenres = [];
  document.querySelectorAll(".genre-item input:checked").forEach((cb) => {
    activeGenres.push(cb.value);
  });
  saveFilterState();
  // Рендер будет вызван снаружи
}

function clearGenreFilter() {
  document
    .querySelectorAll(".genre-item input")
    .forEach((cb) => (cb.checked = false));
  activeGenres = [];
  saveFilterState();
}

function syncGenreCheckboxes() {
  document.querySelectorAll(".genre-item input").forEach((cb) => {
    cb.checked = activeGenres.includes(cb.value);
  });
}

// ---------- Вспомогательные функции ----------

// Заменяет старый домен картинок TMDB на наш воркер.
// Нужна для миграции кеша, сохранённого до перехода на прокси.
function normalizePosterUrl(url) {
  if (!url) return url;
  return url.replace(
    /^https:\/\/image\.tmdb\.org\/t\/p\/(w\d+|original)/,
    (_, size) => `${TMDB_API_URL}/img/${size}`,
  );
}

function escapeHtml(unsafe) {
  if (!unsafe) return "";
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function filmHttpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function filmRecordingUrl(value) {
  const url = filmHttpsUrl(value);
  return url?.hostname === "t.me" &&
    /^\/(?:c\/\d+|(?:s\/)?[a-z\d_]+)\/\d+\/?$/i.test(url.pathname)
    ? url.href : "";
}

function filmEmbedInfo(value) {
  const url = filmHttpsUrl(value);
  if (!url || url.port) return null;

  if (["vk.ru", "vk.com", "vkvideo.ru", "www.vk.ru", "www.vk.com", "www.vkvideo.ru"].includes(url.hostname) &&
      url.pathname === "/video_ext.php") {
    const oid = url.searchParams.get("oid");
    const id = url.searchParams.get("id");
    const hash = url.searchParams.get("hash");
    if (!/^-?\d+$/.test(oid || "") || !/^\d+$/.test(id || "") ||
        (hash && !/^[a-z\d_-]+$/i.test(hash))) return null;
    const query = new URLSearchParams({ oid, id });
    if (hash !== null) query.set("hash", hash);
    return {
      href: `https://vkvideo.ru/video${oid}_${id}`,
      embedUrl: `${url.origin}/video_ext.php?${query}`,
    };
  }

  const rutubeId = url.pathname.match(/^\/play\/embed\/([a-f\d]{31,32})\/?$/i)?.[1];
  if (["rutube.ru", "www.rutube.ru"].includes(url.hostname) && rutubeId) {
    return {
      href: `https://rutube.ru/video/${rutubeId}/`,
      embedUrl: `https://rutube.ru/play/embed/${rutubeId}`,
    };
  }
  return null;
}

function parseAdminFilmSource(line) {
  if (!line.startsWith("<")) return filmSourceInfo(line);
  const template = document.createElement("template");
  template.innerHTML = line;
  const frame = template.content.firstChild;
  if (template.content.childNodes.length !== 1 || frame?.nodeName !== "IFRAME") return null;
  const embed = filmEmbedInfo(frame.getAttribute("src"));
  return embed ? filmSourceInfo(embed.embedUrl) : null;
}

function filmSourceInfo(value) {
  const embed = filmEmbedInfo(typeof value === "string" ? value : value?.embedUrl);
  const url = filmHttpsUrl(embed?.href || (typeof value === "string" ? value : value?.url));
  if (!url) return null;
  const domainMatches = (domain) =>
    url.hostname === domain || url.hostname.endsWith(`.${domain}`);
  const platform = [
    { domain: "kinopoisk.ru", name: "Кинопоиск", icon: "К", className: "kinopoisk" },
    { domain: "vkvideo.ru", name: "VK Видео", icon: "VK", className: "vk" },
    { domain: "rutube.ru", name: "RUTUBE", icon: "R", className: "rutube" },
  ].find((site) => domainMatches(site.domain));
  const vkVideo = (domainMatches("vk.com") || domainMatches("vk.ru")) &&
    /^\/(?:video|clip)/i.test(url.pathname);
  return {
    ...(platform || (vkVideo
      ? { name: "VK Видео", icon: "VK", className: "vk" }
      : { name: url.hostname, icon: "↗", className: "other" })),
    href: url.href,
    embedUrl: embed?.embedUrl || "",
  };
}

function slugify(text) {
  return text.toLowerCase().replace(/[^a-zа-яё0-9]/gi, "-");
}

function createCropEditor(image, preview, { width, height, fillColor, onReady }) {
  function updatePreview() {
    const canvas = image.cropper?.getCroppedCanvas({ width, height, fillColor });
    if (canvas) preview.replaceChildren(canvas);
  }

  return new window.Cropper(image, {
    aspectRatio: width / height,
    viewMode: 1,
    dragMode: "move",
    toggleDragModeOnDblclick: false,
    minContainerWidth: 0,
    minContainerHeight: 0,
    crop: updatePreview,
    ready() {
      updatePreview();
      onReady();
    },
  });
}

function getUserDisplayInfo(uid, profile) {
  const name = profile?.nickname || (uid ? `Зритель ${String(uid).slice(0, 6)}` : "Аноним");
  return { name, shortName: profile?.handle ? `@${profile.handle}` : name, initials: profile?.nickname ? getInitialsFromName(name) : "?" };
}

function profileIdentity(uid) {
  return uid ? `data-profile-uid="${escapeHtml(uid)}"` : "";
}

function profileLink(uid) {
  return `profile.html?user=${encodeURIComponent(uid)}`;
}

function normalizeProfileHandle(value) {
  const handle = typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "";
  return /^[a-z0-9_]{3,20}$/.test(handle) ? handle : "";
}

function profileHandleLink(handle) {
  return `profile.html?nick=${encodeURIComponent(handle)}`;
}

function filmEntryLink(filmId, { entryId, uid } = {}) {
  const url = `film.html?id=${encodeURIComponent(filmId)}`;
  const anchor = entryId ? `film-comment-${entryId}` : uid ? `film-rating-${uid}` : "";
  return anchor ? `${url}#${encodeURIComponent(anchor)}` : url;
}

function renderProfileAvatar(element, uid, profile) {
  if (!element) return;
  const avatar = profile?.avatar;
  if (typeof avatar === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
    const image = document.createElement("img");
    image.className = "profile-avatar-image";
    image.alt = "";
    image.src = avatar;
    element.replaceChildren(image);
  } else {
    element.textContent = uid ? getUserDisplayInfo(uid, profile).initials : "";
  }
}

function fillProfileIdentity(element, profile) {
  const uid = element.dataset.profileUid;
  const { name, shortName } = getUserDisplayInfo(uid, profile);
  const nameElement = element.matches("[data-profile-name]") ? element : element.querySelector("[data-profile-name]");
  const avatar = element.matches("[data-profile-avatar]") ? element : element.querySelector("[data-profile-avatar]");
  if (nameElement) nameElement.textContent = nameElement.hasAttribute("data-profile-short") ? shortName : name;
  if (avatar?.hasAttribute("title")) {
    const label = avatar.hasAttribute("data-profile-short") ? shortName : name;
    avatar.title = label;
    if (avatar.matches("a")) avatar.setAttribute("aria-label", label);
  }
  renderProfileAvatar(avatar, uid, profile);
}

function getInitialsFromName(name) {
  if (!name) return "?";
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

// ---------- Рендер шапки ----------
function renderThemeGlyph(theme) {
  const shapes = {
    system: '<circle cx="10.5" cy="12.5" r="6.5"/><path d="M13.5 6.7a6.5 6.5 0 0 1-7.9 10.1 7 7 0 0 0 7.9-10.1Z" fill="currentColor" stroke="none"/><path d="M19 3.5v4m-2-2h4"/>',
    light: '<circle cx="12" cy="12" r="4.3"/><path d="M12 2.5v2m0 15v2M2.5 12h2m15 0h2M5.3 5.3l1.4 1.4m10.6 10.6 1.4 1.4m0-13.4-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
    dark: '<path d="M15.9 4.2a7.8 7.8 0 1 0 3.9 12.6 7.3 7.3 0 0 1-3.9-12.6Z"/><path d="M19.5 6.5v4m-2-2h4"/>',
  };
  const viewBoxes = { system: "0.5 -0.75 24 24", light: "0 0 24 24", dark: "1.79 -0.27 24 24" };
  return `<svg class="theme-glyph" data-theme-glyph="${theme}" viewBox="${viewBoxes[theme]}" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true" focusable="false">${shapes[theme]}</svg>`;
}

function renderHeader() {
  const header = document.getElementById("main-header");
  if (!header) return;

  const path = window.location.pathname;
  const currentPage = path.split("/").pop() || "index.html";

  const navItems = [
    { href: "index.html", label: "Главная" },
    { href: "feed.html", label: "Лента" },
    { href: "wheel.html", label: "Колесо" },
    { href: "marathons.html", label: "Марафоны" },
  ];

  const navHtml = navItems
    .map((item) => {
      const isActive =
        currentPage === item.href ||
        (item.href === "marathons.html" && currentPage === "marathon.html");
      return `<a href="${item.href}" ${isActive ? 'class="active" aria-current="page"' : ""}><span>${item.label}</span></a>`;
    })
    .join("");

  const themed = document.documentElement.classList.contains("site-theme");
  const activeTheme = document.documentElement.dataset.theme || "system";

  header.innerHTML = `
    <div class="header-inner">
      <a href="index.html" class="header-logo"><span class="header-popcorn" aria-hidden="true">🍿</span><span>Апупенные смотрелки</span></a>

      <nav class="header-nav" id="header-nav">
        ${navHtml}
      </nav>

      <div class="header-account">
        <details class="header-profile-menu" hidden>
          <summary class="header-profile" aria-controls="header-profile-panel">
            <span class="header-avatar" aria-hidden="true"></span>
            <span id="user-email"></span>
            <span class="header-profile-chevron" aria-hidden="true"></span>
          </summary>
          <div class="header-profile-panel" id="header-profile-panel">
            <div class="header-profile-identity">
              <span class="header-avatar" aria-hidden="true"></span>
              <div><strong id="header-profile-name"></strong><small id="header-profile-handle" hidden></small></div>
            </div>
            <a href="profile.html"><i class="fas fa-user" aria-hidden="true"></i> Мой профиль</a>
            <a href="profile.html#favorites"><i class="fas fa-heart" aria-hidden="true"></i> Избранное</a>
            <a href="profile.html#ratings"><i class="fas fa-star" aria-hidden="true"></i> Оценки</a>
            <a href="profile.html#reviews"><i class="fas fa-comment" aria-hidden="true"></i> Отзывы</a>
            <a href="profile-settings.html"><i class="fas fa-cog" aria-hidden="true"></i> Настройки</a>
            <button type="button" id="header-sign-out"><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Выйти из профиля</button>
          </div>
        </details>
        <button id="auth-button" class="filter-btn">Войти</button>
        ${themed ? `
          <details class="header-settings">
            <summary class="header-settings-toggle" aria-label="Тема оформления" title="Тема оформления"
              aria-controls="header-theme-options">
              ${["system", "light", "dark"].map(renderThemeGlyph).join("")}
            </summary>
            <div class="header-settings-panel" id="header-theme-options" role="group" aria-label="Тема оформления">
              ${[["system", "Системная"], ["light", "Светлая"], ["dark", "Тёмная"]]
                .map(([value, label]) => `<button type="button" data-theme-choice="${value}"
                  aria-pressed="${value === activeTheme}">${renderThemeGlyph(value)}<span>${label}</span></button>`).join("")}
            </div>
          </details>
        ` : ""}
      </div>

      <button type="button" class="header-burger" id="header-burger" aria-label="Меню"
        aria-controls="header-nav" aria-expanded="false">
        <i class="fas fa-bars"></i>
      </button>
    </div>
  `;

  const settings = header.querySelector(".header-settings");
  if (settings) {
    const settingsToggle = settings.querySelector("summary");
    settings.addEventListener("click", (event) => {
      if (!event.target.closest("[data-theme-choice]")) return;
      settings.open = false;
      settingsToggle.focus();
    });
    document.addEventListener("click", (event) => {
      if (settings.open && !settings.contains(event.target)) settings.open = false;
    });
    settings.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !settings.open || event.defaultPrevented) return;
      event.preventDefault();
      settings.open = false;
      settingsToggle.focus();
    });
  }

  const burger = document.getElementById("header-burger");
  const accountMenu = header.querySelector(".header-profile-menu");
  document.addEventListener("click", (event) => {
    if (accountMenu.open && (!accountMenu.contains(event.target) || event.target.closest("#header-profile-panel a"))) {
      accountMenu.open = false;
    }
  });
  accountMenu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !accountMenu.open || event.defaultPrevented) return;
    event.preventDefault();
    accountMenu.open = false;
    accountMenu.querySelector("summary").focus();
  });
  const nav = document.getElementById("header-nav");
  if (burger && nav) {
    burger.addEventListener("click", () => {
      const expanded = nav.classList.toggle("open");
      burger.classList.toggle("open", expanded);
      burger.setAttribute("aria-expanded", String(expanded));
    });
  }
}

// ---------- Флоат-кнопка плейлиста (левый нижний угол) ----------
function renderMusicFab() {
  if (document.getElementById("music-fab")) return;

  const path = window.location.pathname;
  const currentPage = path.split("/").pop() || "index.html";
  const hideOn = ["music.html", "admin.html"];
  if (hideOn.includes(currentPage)) return;

  const fab = document.createElement("a");
  fab.href = "music.html";
  fab.id = "music-fab";
  fab.className = "music-fab";
  fab.title = "Плейлист";
  fab.setAttribute("aria-label", "Открыть плейлист");
  fab.innerHTML = '<i class="fas fa-music" aria-hidden="true"></i>';
  document.body.appendChild(fab);
}

// ---------- Инициализация шапки и fab ----------
document.addEventListener("DOMContentLoaded", () => {
  renderHeader();
  renderMusicFab();
});

document.addEventListener("dragstart", (event) => {
  if (event.target instanceof Element && event.target.closest("a[href]")) {
    event.preventDefault();
  }
});

// ---------- МАРАФОНЫ ----------

// Создать марафон
async function createMarathon(
  name,
  description,
  isEditableByAll,
  canAnyoneMarkWatched,
  coverUrl,
) {
  if (!firebase.auth().currentUser) throw new Error("Необходимо войти");
  const user = firebase.auth().currentUser;
  const uid = user.uid;
  const ref = firebase.database().ref("marathons").push();
  await ref.set({
    name: name.trim(),
    description: description ? description.trim() : "",
    coverUrl: coverUrl ? coverUrl.trim() : "",
    createdBy: uid,
    createdAt: Date.now(),
    isEditableByAll: !!isEditableByAll,
    canAnyoneMarkWatched: !!canAnyoneMarkWatched,
    films: {},
    members: {
      [uid]: user.email || "",
    },
  });
  return ref.key;
}

// Получить один марафон по id
async function getMarathon(id) {
  const snapshot = await firebase
    .database()
    .ref(`marathons/${id}`)
    .once("value");
  return snapshot.val();
}

function canEditMarathonFilms(marathon, user) {
  return !!user && !!marathon &&
    (marathon.createdBy === user.uid || marathon.isEditableByAll === true);
}

function getMarathonWatchProgress(films, uid) {
  const entries = Object.values(films || {}).filter(Boolean);
  const total = entries.length;
  const watched = uid ? entries.filter((film) => film?.watchedBy?.[uid] === true).length : 0;
  return { watched, total, percent: total ? Math.round((watched / total) * 100) : 0 };
}

function getMarathonFilmIds(films = {}) {
  const sortValue = (value) => Number.isSafeInteger(value) && value >= 0
    ? value
    : Infinity;
  return Object.keys(films).sort((a, b) => {
    const first = films[a];
    const second = films[b];
    return (sortValue(first.order) - sortValue(second.order)) ||
      (sortValue(first.addedAt) - sortValue(second.addedAt)) ||
      a.localeCompare(b, "en", { numeric: true });
  });
}

async function saveMarathonFilmOrder(marathonId, expectedRevision, filmIds) {
  const updates = { filmsRevision: expectedRevision + 1 };
  filmIds.forEach((id, order) => {
    updates[`films/${id}/order`] = order;
  });
  await firebase.database().ref(`marathons/${marathonId}`).update(updates);
}

// Добавить фильм в марафон
async function addFilmToMarathon(marathonId, filmId) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Необходимо войти");
  const marathon = await getMarathon(marathonId);
  if (!marathon) throw new Error("Марафон не найден");
  const canEdit = canEditMarathonFilms(marathon, user);
  if (!canEdit) throw new Error("Нет прав на добавление фильмов");

  const films = marathon.films || {};
  if (films[filmId]) throw new Error("Фильм уже в марафоне");

  const orderedIds = getMarathonFilmIds(films);
  orderedIds.push(String(filmId));
  const updates = {
    filmsRevision: (marathon.filmsRevision || 0) + 1,
    [`films/${filmId}`]: {
      addedBy: user.uid,
      addedAt: Date.now(),
      order: orderedIds.length - 1,
    },
  };
  orderedIds.slice(0, -1).forEach((id, order) => {
    if (films[id].order !== order) updates[`films/${id}/order`] = order;
  });
  await firebase.database().ref(`marathons/${marathonId}`).update(updates);

  // Денормализация: тот, кто добавил, становится участником
  if (!marathon.members || !marathon.members[user.uid]) {
    try {
      await firebase
        .database()
        .ref(`marathons/${marathonId}/members/${user.uid}`)
        .set(user.email || "");
    } catch (e) {
      warn("Не удалось добавить участника:", e.message);
    }
  }
}

// Удалить фильм из марафона
async function removeFilmFromMarathon(marathonId, filmId) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Необходимо войти");
  const marathon = await getMarathon(marathonId);
  if (!marathon) throw new Error("Марафон не найден");
  const canEdit = canEditMarathonFilms(marathon, user);
  if (!canEdit) throw new Error("Нет прав на удаление фильмов");
  await firebase
    .database()
    .ref(`marathons/${marathonId}`)
    .update({
      filmsRevision: (marathon.filmsRevision || 0) + 1,
      [`films/${filmId}`]: null,
    });
}

// Автоматическая отметка не перезаписывает ручной выбор на другом устройстве.
function saveWithFilmWatch(uid, filmId, source, updates) {
  return firebase.database().ref().update({
    ...updates,
    [`users/${uid}/watched/film/${filmId}/automatic`]: { source, at: { ".sv": "timestamp" } },
  });
}

// Переключить отметку просмотра (добавить/удалить текущего пользователя)
async function toggleWatched(marathonId, filmId) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Необходимо войти");
  const marathon = await getMarathon(marathonId);
  if (!marathon) throw new Error("Марафон не найден");
  const canMark =
    marathon.createdBy === user.uid || marathon.canAnyoneMarkWatched;
  if (!canMark) throw new Error("Нет прав на отметку просмотра");

  const path = `marathons/${marathonId}/films/${filmId}/watchedBy/${user.uid}`;
  const ref = firebase.database().ref(path);
  const snapshot = await ref.once("value");
  const isWatched = snapshot.val() === true;
  if (isWatched) {
    await ref.remove();
  } else {
    await saveWithFilmWatch(user.uid, filmId, "marathon", { [path]: true });
  }

  // Денормализация: тот, кто отметил, становится участником
  if (!marathon.members || !marathon.members[user.uid]) {
    try {
      await firebase
        .database()
        .ref(`marathons/${marathonId}/members/${user.uid}`)
        .set(user.email || "");
    } catch (e) {
      warn("Не удалось добавить участника:", e.message);
    }
  }
}

// Обновить название и описание марафона (только создатель)
async function updateMarathonMeta(marathonId, meta) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Необходимо войти");
  const marathon = await getMarathon(marathonId);
  if (!marathon) throw new Error("Марафон не найден");
  if (marathon.createdBy !== user.uid) {
    throw new Error("Только создатель может редактировать марафон");
  }

  const updates = {};
  if (typeof meta.name === "string") updates.name = meta.name.trim();
  if (typeof meta.description === "string") {
    updates.description = meta.description.trim();
  }
  if (typeof meta.coverUrl === "string") {
    updates.coverUrl = meta.coverUrl.trim();
  }
  if (Object.keys(updates).length === 0) return;

  await firebase.database().ref(`marathons/${marathonId}`).update(updates);
}

// Удалить марафон (только создатель)
async function deleteMarathon(marathonId) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Необходимо войти");
  const marathon = await getMarathon(marathonId);
  if (!marathon) throw new Error("Марафон не найден");
  if (marathon.createdBy !== user.uid)
    throw new Error("Только создатель может удалить марафон");
  await firebase.database().ref(`marathons/${marathonId}`).remove();
}

// ---------- Универсальный расчёт итоговой оценки ----------
// Используется в film.js, filmRatings и в renderRatingBreakdown
function computeRatingTotal(s1, s2, s3, s4, s5, m) {
  const avgBase = (s1 + s2 + s3 + s4 + s5) / 5;
  const diff = m - avgBase;
  let additionalWeight = 0;
  if (diff >= 0) {
    const part1 = (diff * (-0.2 * Math.pow(diff, 2) + 50)) / 100;
    const part2 = (0.5 * Math.pow(m, 2) + 50) / 100;
    additionalWeight = part1 * part2;
  } else {
    const part1 = (diff * (-0.2 * Math.pow(diff, 2) + 50)) / 100;
    const part2 = (-0.5 * Math.pow(m, 2) + 100) / 100;
    additionalWeight = part1 * part2;
  }
  return Math.round((avgBase + additionalWeight) * 10) / 10;
}

// ---------- Агрегация и рендер блока «Оценки друзей» ----------
function aggregateFilmRatings(ratingsObj) {
  const items = Object.keys(ratingsObj || {}).map((uid) => ({
    uid,
    ...ratingsObj[uid],
  }));
  if (items.length === 0) {
    return { count: 0, average: 0, breakdown: null, items: [] };
  }
  const sum = items.reduce((acc, it) => acc + (it.total || 0), 0);
  const average = Math.round((sum / items.length) * 10) / 10;

  const sumCriterion = (key) =>
    items.reduce((acc, it) => acc + (it[key] || 0), 0) / items.length;

  const breakdown = {
    s1: Math.round(sumCriterion("s1") * 10) / 10,
    s2: Math.round(sumCriterion("s2") * 10) / 10,
    s3: Math.round(sumCriterion("s3") * 10) / 10,
    s4: Math.round(sumCriterion("s4") * 10) / 10,
    s5: Math.round(sumCriterion("s5") * 10) / 10,
    m: Math.round(sumCriterion("m") * 10) / 10,
  };

  return { count: items.length, average, breakdown, items };
}

// ---------- Цвета для бейджей с оценками ----------
// Используется в film.js (итоговый бейдж, свёрнутая карточка) и comments.js (плашки)
function getScoreColor(score) {
  const colorPairs = [
    { max: 3, bg: "#ef4444", border: "#b91c1c", text: "#ffffff" },
    { max: 5, bg: "#f87171", border: "#b91c1c", text: "#ffffff" },
    { max: 7, bg: "#fde047", border: "#eab308", text: "#1e293b" },
    { max: 8.5, bg: "#86efac", border: "#22c55e", text: "#1e293b" },
    { max: 10, bg: "#22c55e", border: "#16a34a", text: "#ffffff" },
    { max: Infinity, bg: "#8b5cf6", border: "#6b21a8", text: "#ffffff" },
  ];
  return (
    colorPairs.find((p) => score < p.max) || colorPairs[colorPairs.length - 1]
  );
}

// ---------- Разбивка оценки по критериям (для записей без комментария) ----------
function formatRatingTooltip({ s1, s2, s3, s4, s5, m }) {
  return [
    `Сценарий: ${s1}`,
    `Режиссура: ${s2}`,
    `Визуал + музыка: ${s3}`,
    `Актёрский состав: ${s4}`,
    `Хорош в рамках жанра: ${s5}`,
    `Общее впечатление: ${m}`,
  ].join("\n");
}

function renderRatingBreakdown(snapshot) {
  if (!snapshot) return "";
  const pair = getScoreColor(snapshot.total);

  // Критерии: base (синие) — как .scale-base, subj (фиолетовый) — как .scale-subj
  const items = [
    { label: "Сценарий", value: snapshot.s1, type: "base" },
    { label: "Режиссура", value: snapshot.s2, type: "base" },
    { label: "Визуал + музыка", value: snapshot.s3, type: "base" },
    { label: "Актёрский состав", value: snapshot.s4, type: "base" },
    {
      label: "Хорош в рамках жанра и для своего времени?",
      value: snapshot.s5,
      type: "base",
    },
    { label: "Общее впечатление", value: snapshot.m, type: "subj" },
  ];

  const cellsHtml = items
    .map(
      (it) => `
        <div class="rating-breakdown-cell rating-breakdown-cell-${it.type}">
          <span class="rating-breakdown-label">${it.label}</span>
          <span class="rating-circle rating-breakdown-value">${it.value}</span>
        </div>
      `,
    )
    .join("");

  return `
    <div class="rating-breakdown">
      <div class="rating-breakdown-header">
        <span class="rating-circle rating-breakdown-total"
          style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
        >${snapshot.total}</span>
        <span class="rating-breakdown-title">оценка по критериям</span>
      </div>
      <div class="rating-breakdown-grid">
        ${cellsHtml}
      </div>
    </div>
  `;
}

function setupCardTrack(track, controls, cardSelector) {
  const previous = controls.querySelector('[data-card-step="-1"]');
  const next = controls.querySelector('[data-card-step="1"]');
  let drag = null;
  let suppressClick = false;

  function updateControls() {
    const remaining = track.scrollWidth - track.clientWidth;
    controls.hidden = !track.querySelector(cardSelector) || remaining <= 1;
    previous.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= remaining - 1;
  }

  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-card-step]");
    const card = track.querySelector(cardSelector);
    if (!button || !card) return;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    track.scrollBy({
      left: (card.offsetWidth + gap) * Number(button.dataset.cardStep),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  });
  track.addEventListener("scroll", updateControls, { passive: true });
  const resizeObserver = new ResizeObserver(updateControls);
  const contentObserver = new MutationObserver(updateControls);
  resizeObserver.observe(track);
  contentObserver.observe(track, { childList: true });
  updateControls();

  track.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (event.pointerType !== "mouse" || event.button !== 0 || controls.hidden) return;
    drag = { id: event.pointerId, x: event.clientX, left: track.scrollLeft };
  });
  track.addEventListener("dragstart", (event) => event.preventDefault());
  track.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId || !(event.buttons & 1)) return;
    const distance = event.clientX - drag.x;
    if (!suppressClick && Math.abs(distance) < 6) return;
    if (!suppressClick) {
      suppressClick = true;
      track.setPointerCapture(event.pointerId);
      track.classList.add("is-dragging");
    }
    track.scrollLeft = drag.left - distance;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"]) {
    track.addEventListener(type, (event) => {
      if (drag?.id !== event.pointerId) return;
      if (type === "pointerleave" && track.hasPointerCapture(event.pointerId)) return;
      drag = null;
      track.classList.remove("is-dragging");
    });
  }
  track.addEventListener("click", (event) => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  return () => {
    resizeObserver.disconnect();
    contentObserver.disconnect();
  };
}

const filmWatchEye = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>`;
