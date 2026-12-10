// script.js

let container;
let collectionEmptyMessage = "";
let isCollectionPage;
let catalogFilmsReady = false;
const CATALOG_TARGET_PAGE_SIZE = 24;
const CATALOG_ENRICHMENT_BATCH_SIZE = 4;
let catalogPageCount = 1;
let catalogPageSize = CATALOG_TARGET_PAGE_SIZE;
let catalogMoreButton;
let catalogEnrichmentTargets = [];
let catalogEnrichmentRunning = false;
const catalogEnrichmentStarted = new Set();
const filmCollections = new Map();
const catalogCollections = [];
let catalogRatingSummaries = new Map();
const catalogScoreFormat = new Intl.NumberFormat("ru", { maximumFractionDigits: 1 });

document.addEventListener("DOMContentLoaded", function () {
  container = document.getElementById("films-container");
  if (!container) {
    console.error('Ошибка: не найден элемент с id="films-container"');
    return;
  }
  setupCatalogQuickSearch();
  setupBackToTop();
  setupCatalogPagination();
  isCollectionPage = document.body.hasAttribute("data-collection-page");
  document.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches(".catalog-collection-logo")) return;
    image.parentElement?.classList.remove("catalog-collection-logo-only");
    image.remove();
  }, true);
  observeSignedInQuery(firebase.database().ref("filmRatings"), {
    onSession: () => updateCatalogRatings(),
    onValue: (snapshot) => updateCatalogRatings(snapshot.val()),
    onError(error) {
      console.error("Не удалось загрузить средние оценки каталога:", error);
      updateCatalogRatings();
    },
  });

  // Сразу рисуем скелетоны — пока грузим данные
  renderSkeletons(container, 12);
  if (!isCollectionPage) loadCatalogCollectionLabels();

  loadCatalogFilms()
    .then(async (films) => {
      if (!films) return;
      allFilms = films;
      allFilms.forEach((film, index) => {
        if (film.id === undefined) film.id = index;
      });

      // Сразу рендерим по films.json — не ждём TMDB.
      filteredFilms = [...allFilms];

      // Оповещаем марафоны, что базовые фильмы загружены
      if (typeof window.onFilmsLoaded === "function") {
        window.onFilmsLoaded();
      }

      populateGenreList();
      defaultSortDirection = "desc";
      currentSortType = "default";
      loadFilterState();

      syncGenreCheckboxes();
      const searchInput = document.getElementById("search-input");
      if (searchInput) searchInput.value = searchQuery;

      const yearFromInput = document.getElementById("year-from");
      const yearToInput = document.getElementById("year-to");
      if (yearFromInput) yearFromInput.value = yearFrom;
      if (yearToInput) yearToInput.value = yearTo;

      // Синхронизируем визуальное состояние кнопки «Только избранное»
      const favoritesBtnInit = document.getElementById("favorites-filter");
      if (favoritesBtnInit) {
        favoritesBtnInit.setAttribute("aria-pressed", String(showOnlyFavorites));
      }

      catalogFilmsReady = true;
      refreshCatalog();
    })
    .catch((error) => {
      console.error("Не удалось загрузить фильмы:", error);
      container.innerHTML =
        '<p class="catalog-status catalog-error" role="status">Не удалось загрузить каталог. Попробуйте позже.</p>';
    });

  // ---------- Обработчики событий ----------

  const sortSelect = document.getElementById("catalog-sort");
  sortSelect?.addEventListener("change", () => {
    const [type, direction = "asc"] = sortSelect.value.split(":");
    currentSortType = type;
    sortDirection = direction;
    saveFilterState();
    resetCatalogPage();
  });

  const yearFromInput = document.getElementById("year-from");
  const yearToInput = document.getElementById("year-to");
  const applyYearBtn = document.getElementById("apply-year-filter");

  if (applyYearBtn) {
    applyYearBtn.addEventListener("click", () => {
      yearFrom = yearFromInput ? yearFromInput.value : "";
      yearTo = yearToInput ? yearToInput.value : "";
      saveFilterState();
      resetCatalogPage();
    });
  }

  [yearFromInput, yearToInput].forEach((input) => {
    if (input) {
      input.addEventListener("keypress", (e) => {
        if (e.key === "Enter" && applyYearBtn) {
          applyYearBtn.click();
        }
      });
    }
  });

  setupCatalogFiltersPopover();
  document.querySelector(".catalog-genre").addEventListener("change", resetCatalogPage);

  const genreSearch = document.querySelector(".genre-search");
  if (genreSearch) {
    genreSearch.addEventListener("input", (e) => {
      filterGenreList(e.target.value);
    });
  }

  const genreClear = document.querySelector(".genre-clear");
  if (genreClear) {
    genreClear.addEventListener("click", () => {
      clearGenreFilter();
      resetCatalogPage();
    });
  }

  const favoritesBtn = document.getElementById("favorites-filter");
  if (favoritesBtn) {
    favoritesBtn.addEventListener("click", () => {
      showOnlyFavorites = !showOnlyFavorites;
      favoritesBtn.setAttribute("aria-pressed", String(showOnlyFavorites));
      saveFilterState();
      resetCatalogPage();
    });
  }

  const searchInput = document.getElementById("search-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      saveFilterState();
      resetCatalogPage();
    });
  }

  const searchClear = document.getElementById("search-clear");
  if (searchClear) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      searchQuery = "";
      saveFilterState();
      resetCatalogPage();
    });
  }

  const resetBtn = document.getElementById("reset-filters");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      searchQuery = "";
      if (searchInput) searchInput.value = "";

      yearFrom = "";
      yearTo = "";
      if (yearFromInput) yearFromInput.value = "";
      if (yearToInput) yearToInput.value = "";

      activeGenres = [];
      syncGenreCheckboxes();

      showOnlyFavorites = false;
      if (favoritesBtn) favoritesBtn.setAttribute("aria-pressed", "false");

      currentSortType = "default";
      sortDirection = "asc";

      saveFilterState();
      resetCatalogPage();
      searchInput?.focus({ preventScroll: true });
    });
  }
});

function setupCatalogFiltersPopover() {
  const trigger = document.getElementById("catalog-filters-toggle");
  const popover = document.getElementById("catalog-facets");
  const gutter = 8;

  function positionPopover() {
    const anchor = trigger.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const below = viewportHeight - anchor.bottom - 2 * gutter;
    const above = anchor.top - 2 * gutter;
    const showAbove = below < 220 && above > below;
    popover.style.setProperty("--facets-height", `${Math.max(0, showAbove ? above : below)}px`);
    popover.style.top = showAbove ? "auto" : `${Math.max(gutter, anchor.bottom + gutter)}px`;
    popover.style.bottom = showAbove ? `${viewportHeight - anchor.top + gutter}px` : "auto";
    const viewportWidth = document.documentElement.clientWidth;
    popover.style.setProperty("--facets-viewport", `${viewportWidth}px`);
    popover.style.setProperty("--facets-right", `${viewportWidth - anchor.right}px`);
  }

  function repositionIfOpen() {
    if (!popover.matches(":popover-open")) return;
    const anchor = trigger.getBoundingClientRect();
    if (anchor.bottom <= 0 || anchor.top >= window.innerHeight) {
      popover.hidePopover();
      return;
    }
    positionPopover();
  }

  popover.addEventListener("beforetoggle", (event) => {
    const opening = event.newState === "open";
    trigger.setAttribute("aria-expanded", String(opening));
    if (opening) positionPopover();
  });
  window.addEventListener("resize", repositionIfOpen);
  window.addEventListener("scroll", repositionIfOpen, { passive: true, capture: true });
}

async function loadCatalogFilms() {
  if (!isCollectionPage) return loadAllFilmsFromFirebase();

  const id = new URLSearchParams(location.search).get("id");
  filterStateKey = `collectionFilterState:${id || ""}`;
  const db = firebase.database();
  const snapshot = id && /^[A-Za-z0-9_-]+$/.test(id)
    ? await db.ref(`collections/${id}`).once("value")
    : null;
  if (!snapshot?.exists()) {
    container.innerHTML = '<p class="catalog-status" role="status">Коллекция не найдена.</p>';
    return null;
  }

  const collection = snapshot.val();
  const heading = document.getElementById("catalog-title");
  heading.textContent = collection.name;
  const iconUrl = collectionImageUrl(collection.iconUrl);
  if (iconUrl) heading.insertAdjacentHTML("afterbegin", renderCollectionIcon(iconUrl));
  document.title = `${collection.name} · Смотрелки-апупенки`;
  const description = document.getElementById("collection-description");
  description.textContent = collection.description || "";
  description.hidden = !description.textContent;
  const membership = collection.films || {};
  const hasMembers = Object.keys(membership).length > 0;
  collectionEmptyMessage = hasMembers
    ? "Фильмы этой коллекции больше недоступны."
    : "В коллекцию пока не добавили фильмы.";
  if (!hasMembers) return [];
  const films = await db.ref("films").once("value");
  const members = [];
  films.forEach((film) => {
    if (Object.hasOwn(membership, film.key)) members.push({ id: Number(film.key), ...film.val() });
  });
  if (collection.type === "franchise") {
    const range = collectionYearRange(members);
    if (range) {
      const years = document.createElement("span");
      years.className = "collection-years";
      years.textContent = ` (${range})`;
      heading.append(years);
    }
  }
  return orderCollectionFilms(members, membership);
}

async function loadCatalogCollectionLabels() {
  try {
    const snapshot = await firebase.database().ref("collections").once("value");
    snapshot.forEach((entry) => {
      const record = entry.val();
      const { name, type, iconUrl, coverUrl, description, films, standaloneFilms } = record;
      const collection = { id: entry.key, name, type, iconUrl: collectionImageUrl(iconUrl) };
      catalogCollections.push({
        ...collection, coverUrl: collectionImageUrl(coverUrl), description, films, standaloneFilms,
        showOnHome: collectionShowsOnHome(record),
      });
      for (const id of Object.keys(films || {})) {
        if (!filmCollections.has(id)) filmCollections.set(id, []);
        filmCollections.get(id).push(collection);
      }
    });
    if (catalogFilmsReady) refreshCatalog();
  } catch (error) {
    console.warn("Не удалось загрузить коллекции каталога:", error);
  }
}

function refreshCatalog() {
  updateCatalogControls();
  filteredFilms = applyFilters();
  renderFilmCards();
}

function resetCatalogPage() {
  catalogPageCount = 1;
  refreshCatalog();
}

function setupCatalogPagination() {
  function updatePageSize() {
    // Используем фактическое число треков CSS Grid, включая auto-fill.
    const columns = getComputedStyle(container).gridTemplateColumns.trim().split(/\s+/).length;
    const pageSize = Math.ceil(CATALOG_TARGET_PAGE_SIZE / columns) * columns;
    if (catalogPageSize === pageSize) return;
    catalogPageSize = pageSize;
    if (catalogFilmsReady) renderFilmCards();
  }

  updatePageSize();
  new ResizeObserver(updatePageSize).observe(container);
  catalogMoreButton = document.createElement("button");
  catalogMoreButton.type = "button";
  catalogMoreButton.className = "theme-button theme-button--glass catalog-more";
  catalogMoreButton.setAttribute("aria-controls", container.id);
  catalogMoreButton.hidden = true;
  container.after(catalogMoreButton);
  catalogMoreButton.addEventListener("click", () => {
    const firstNewCard = container.childElementCount;
    catalogPageCount++;
    renderFilmCards(firstNewCard);
    container.children[firstNewCard]?.querySelector("a")?.focus({ preventScroll: true });
  });

  container.addEventListener("click", (event) => {
    const button = event.target.closest(".favorite-btn");
    if (!button) return;
    event.preventDefault();
    toggleFavorite(Number(button.dataset.filmId));
    refreshCatalog();
  });
}

async function enrichCatalogCards(cards) {
  const targets = cards.flatMap(({ film, members }) =>
    film ? [film] : members.slice(0, 3),
  );
  if (!isCollectionPage && (currentSortType === "default" || currentSortType === "year")) {
    const visibleYears = new Set(cards.map(({ year }) => Number(year)).filter(Boolean));
    for (const film of allFilms) {
      if (visibleYears.has(Number(film.year)) && !catalogReleaseDate(film)) targets.push(film);
    }
  }
  // Поиск и жанры по-прежнему учитывают записи с неполными метаданными.
  if (searchQuery.trim() || activeGenres.length) {
    for (const film of allFilms) {
      if ((searchQuery.trim() && !film.director) || (activeGenres.length && !film.genres?.length)) {
        targets.push(film);
      }
    }
  }
  catalogEnrichmentTargets = [...new Map(targets.map((film) => [film.id, film])).values()];
  if (catalogEnrichmentRunning) return;
  catalogEnrichmentRunning = true;
  let metadataChanged = false;

  try {
    while (true) {
      const batch = catalogEnrichmentTargets
        .filter((film) => !catalogEnrichmentStarted.has(film.id))
        .slice(0, CATALOG_ENRICHMENT_BATCH_SIZE);
      if (!batch.length) break;
      for (const film of batch) catalogEnrichmentStarted.add(film.id);
      const enriched = await enrichFilmsProgressively(batch);
      const changes = new Map(enriched.filter((film, index) => film !== batch[index])
        .map((film) => [film.id, film]));
      if (!changes.size) continue;
      allFilms = allFilms.map((film) => changes.get(film.id) || film);
      metadataChanged = true;
      refreshCatalog();
    }
  } catch (error) {
    console.warn("Не удалось обновить метаданные каталога:", error);
  } finally {
    catalogEnrichmentRunning = false;
    if (metadataChanged) window.dispatchEvent(new CustomEvent("films-enriched"));
  }
}

function setupBackToTop() {
  const button = document.getElementById("catalog-back-top");
  if (!button) return;

  function updateVisibility() {
    button.hidden = window.scrollY < 420;
  }

  button.addEventListener("click", () => {
    document.querySelector(".header-logo")?.focus({ preventScroll: true });
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  });
  window.addEventListener("scroll", updateVisibility, { passive: true });
  updateVisibility();
}

function setupCatalogQuickSearch() {
  const header = document.getElementById("main-header");
  const slot = document.getElementById("catalog-search-slot");
  const panel = document.getElementById("catalog-filter-panel");
  const dock = document.getElementById("catalog-search-dock");
  const trigger = document.getElementById("catalog-quick-search");
  const search = document.getElementById("search-input");
  const facets = document.getElementById("catalog-facets");

  function closeSearch(restoreFocus = false) {
    if (panel.parentElement !== dock) return;
    if (facets.matches(":popover-open")) facets.hidePopover();
    slot.appendChild(panel);
    slot.style.removeProperty("min-height");
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      (trigger.hidden ? search : trigger).focus({ preventScroll: true });
    }
  }

  function updateTrigger() {
    trigger.hidden = slot.getBoundingClientRect().bottom > header.getBoundingClientRect().bottom;
    if (trigger.hidden) closeSearch(panel.contains(document.activeElement));
  }

  trigger.addEventListener("click", () => {
    if (panel.parentElement === dock) {
      closeSearch(true);
      return;
    }
    slot.style.minHeight = `${slot.offsetHeight}px`;
    dock.appendChild(panel);
    trigger.setAttribute("aria-expanded", "true");
    search.focus({ preventScroll: true });
  });

  document.addEventListener("pointerdown", (event) => {
    if (!panel.contains(event.target) && !trigger.contains(event.target)) closeSearch();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && !facets.matches(":popover-open")) {
      closeSearch(true);
    }
  });
  window.addEventListener("scroll", updateTrigger, { passive: true });
  window.addEventListener("resize", updateTrigger);
  const layoutObserver = new ResizeObserver(updateTrigger);
  layoutObserver.observe(header);
  layoutObserver.observe(slot);
  const recentReviews = document.getElementById("recent-reviews");
  if (recentReviews) layoutObserver.observe(recentReviews);
  updateTrigger();
}

// ---------- Рендер карточек ----------
function renderFilmCards(appendFrom = 0) {
  if (!appendFrom) container.innerHTML = "";
  const cards = getCatalogCards();
  const visibleCards = cards.slice(0, catalogPageCount * catalogPageSize);
  const remaining = cards.length - visibleCards.length;
  catalogMoreButton.hidden = remaining === 0;
  catalogMoreButton.textContent = `Показать ещё (${Math.min(remaining, catalogPageSize)})`;
  if (catalogFilmsReady) enrichCatalogCards(visibleCards);
  if (!cards.length) {
    container.innerHTML = '<p class="catalog-status" role="status">Фильмы не найдены.</p>';
    if (allFilms.length === 0 && collectionEmptyMessage) {
      container.firstElementChild.textContent = collectionEmptyMessage;
    }
    return;
  }
  const favorites = getFavorites();

  for (const { film, collection, members } of visibleCards.slice(appendFrom)) {
    const cardHtml = collection
      ? createCatalogCollectionCard(collection, members)
      : createFilmCard(film, favorites.includes(film.id));
    container.insertAdjacentHTML("beforeend", cardHtml);
  }
}

function catalogReleaseDate(film) {
  const date = film.releaseDate;
  return typeof date === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) &&
    Number(date.slice(0, 4)) === Number(film.year) ? date : "";
}

function compareCatalogFilmDates(a, b, direction) {
  const dateA = catalogReleaseDate(a);
  const dateB = catalogReleaseDate(b);
  return direction * ((Number(a.year) || 0) - (Number(b.year) || 0)) ||
    Number(Boolean(dateB)) - Number(Boolean(dateA)) ||
    direction * dateA.localeCompare(dateB) ||
    a.title.localeCompare(b.title, "ru") ||
    a.id - b.id;
}

function getCatalogCards() {
  const filmCard = (film) => ({ id: film.id, year: film.year, title: film.title, film });
  if (isCollectionPage) return filteredFilms.map(filmCard);
  const direction = currentSortType !== "default" && sortDirection === "asc" ? 1 : -1;
  const sortCatalogFilms = (films) => currentSortType === "title"
    ? sortFilms(films)
    : films.sort((a, b) => compareCatalogFilmDates(a, b, direction));
  if (activeGenres.length || yearFrom || yearTo || showOnlyFavorites || durationFilter) {
    return sortCatalogFilms([...filteredFilms]).map(filmCard);
  }

  const query = searchQuery.trim();
  const collections = catalogCollections.filter((collection) => query
    ? collection.type === "franchise" && matchesSearch({ title: collection.name }, query)
    : (currentSortType === "default" || currentSortType === "year") && collection.showOnHome);
  if (!collections.length) return sortCatalogFilms([...filteredFilms]).map(filmCard);

  const hidden = new Set();
  const visible = new Set();
  const filmsById = new Map(allFilms.map((film) => [String(film.id), film]));
  const collectionsByAnchor = new Map();
  const emptyCollections = [];
  const slots = new Map(filteredFilms.map((film) => [film.id, film]));
  const matchingIds = new Set(slots.keys());
  for (const collection of collections) {
    const members = getCollectionCardMembers(collection, filmsById);
    if (!query) {
      for (const [id, standalone] of Object.entries(collection.standaloneFilms || {})) {
        if (!Object.hasOwn(collection.films || {}, id)) continue;
        if (standalone) visible.add(id);
        else hidden.add(id);
      }
    }
    const anchor = direction === 1 ? members.at(-1) : members[0];
    const card = { id: anchor?.id, year: anchor?.year, title: collection.name, collection, members };
    if (!anchor) {
      emptyCollections.push(card);
      continue;
    }
    if (!collectionsByAnchor.has(anchor.id)) collectionsByAnchor.set(anchor.id, []);
    collectionsByAnchor.get(anchor.id).push(card);
    slots.set(anchor.id, anchor);
  }

  const cards = sortCatalogFilms([...slots.values()]).flatMap((film) => {
    const id = String(film.id);
    const standalone = matchingIds.has(film.id) && (!hidden.has(id) || visible.has(id)) ? [filmCard(film)] : [];
    const attached = collectionsByAnchor.get(film.id) || [];
    return direction === 1 ? [...attached, ...standalone] : [...standalone, ...attached];
  });
  return [...cards, ...emptyCollections];
}

function createFilmCard(film, isFavorite) {
  const genresHtml = (film.genres || [])
    .map((genre) => `<span class="film-genre">${escapeHtml(genre)}</span>`)
    .join("");
  const durationText = film.duration ? escapeHtml(String(film.duration)) : "";
  const filmId = escapeHtml(String(film.id));
  const tmdbRating = Number(film.rating);
  const safeTitle = escapeHtml(film.title);
  const safeDirector = escapeHtml(film.director);
  const year = film.year;
  const heartIcon = isFavorite ? "fas fa-heart" : "far fa-heart";
  const favoriteActiveClass = isFavorite ? " active" : "";

  return `
    <article class="film-card catalog-film-card">
        <a href="film.html?id=${encodeURIComponent(film.id)}" class="catalog-film-link" draggable="false">
            <div class="film-poster">
                ${film.poster ? `<img src="${escapeHtml(film.poster)}" alt="" loading="lazy">` : '<div class="poster-placeholder"><i class="fas fa-film" aria-hidden="true"></i></div>'}
            </div>
            <div class="film-info">
                <div class="film-header">
                    <h3 class="film-title">${safeTitle}</h3>
                    <div class="catalog-film-details">
                      <span>${escapeHtml(String(year || "Год неизвестен"))}</span>
                      ${durationText ? `<span><i class="far fa-clock" aria-hidden="true"></i> ${durationText}</span>` : ""}
                    </div>
                </div>
                <div class="film-director">${safeDirector}</div>
                <div class="film-genres">${genresHtml}</div>
            </div>
        </a>
        <div class="catalog-film-footer">
          <div class="catalog-film-scores" data-catalog-rating-id="${filmId}">
            ${renderCatalogUserScore(film.id)}
            ${Number.isFinite(tmdbRating) && tmdbRating > 0
              ? renderCatalogScore(tmdbRating, "Оценка с TMDB", "tmdb")
              : ""}
          </div>
          ${renderFilmCollectionLabels(film.id)}
          <button type="button" class="favorite-btn${favoriteActiveClass}" data-film-id="${film.id}"
            aria-label="Избранное: ${safeTitle}" aria-pressed="${isFavorite}">
            <i class="${heartIcon}" aria-hidden="true"></i>
          </button>
        </div>
    </article>
    `;
}

function renderCollectionIcon(url) {
  return url ? `<img class="collection-icon catalog-collection-logo" src="${escapeHtml(url)}" alt="">` : "";
}

function renderFilmCollectionLabels(filmId) {
  const collections = filmCollections.get(String(filmId));
  if (!collections?.length) return "";
  const [first, ...others] = collections;
  const link = ({ id, name, type, iconUrl }) => {
    const safeName = escapeHtml(name);
    const logoOnly = type === "franchise" && iconUrl;
    return `<a class="film-genre${logoOnly ? " catalog-collection-logo-only" : ""}" href="collection.html?id=${encodeURIComponent(id)}"${logoOnly ? ` aria-label="${safeName}"` : ` title="${safeName}"`}>${renderCollectionIcon(iconUrl)}<span class="catalog-collection-name">${safeName}</span></a>`;
  };
  return `<div class="catalog-collection-labels">${link(first)}${others.length ? `
    <details>
      <summary class="film-genre" aria-label="Ещё коллекций: ${others.length}">+${others.length}</summary>
      <div class="catalog-collection-more">${others.map(link).join("")}</div>
    </details>` : ""}</div>`;
}

function updateCatalogRatings(filmRatings) {
  catalogRatingSummaries = new Map(
    Object.entries(filmRatings || {}).map(([filmId, ratings]) => {
      const { count, average } = aggregateFilmRatings(ratings);
      return [filmId, { count, average }];
    }),
  );

  container.querySelectorAll("[data-catalog-rating-id]").forEach((scores) => {
    scores.querySelector(".rating-circle--users")?.remove();
    scores.insertAdjacentHTML("afterbegin", renderCatalogUserScore(scores.dataset.catalogRatingId));
  });
}

function renderCatalogUserScore(filmId) {
  const summary = catalogRatingSummaries.get(String(filmId));
  return summary?.count
    ? renderCatalogScore(summary.average, `Средняя оценка пользователей сайта. Оценок: ${summary.count}`, "users")
    : "";
}

function renderCatalogScore(score, source, modifier, tooltip = source) {
  const value = catalogScoreFormat.format(score);
  const palette = modifier === "users" ? getScoreColor(score) : null;
  const colors = palette
    ? ` style="--rating-color: ${palette.bg}; --rating-border: ${palette.border}"`
    : "";
  return `<span class="rating-circle catalog-score rating-circle--${modifier}" role="img"
    title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(`${source}. ${value}`)}"${colors}>${value}</span>`;
}

function updateCatalogControls() {
  const sortSelect = document.getElementById("catalog-sort");
  if (sortSelect) {
    const value = currentSortType === "default" ? "default" : `${currentSortType}:${sortDirection}`;
    sortSelect.value = value;
    if (!sortSelect.value) sortSelect.value = "default";
  }

  const labels = [...activeGenres];
  if (yearFrom && yearTo) labels.push(`${yearFrom}–${yearTo}`);
  else if (yearFrom) labels.push(`От ${yearFrom} г.`);
  else if (yearTo) labels.push(`До ${yearTo} г.`);
  const count = labels.length;
  document.getElementById("catalog-filters-label").textContent =
    count ? `Фильтры (${count})` : "Фильтры";
  if (showOnlyFavorites) labels.push("Избранное");

  const list = document.getElementById("catalog-applied-list");
  list.replaceChildren(...labels.map((label) => {
    const item = document.createElement("li");
    item.textContent = label;
    return item;
  }));
  document.getElementById("catalog-applied").hidden =
    !labels.length && !searchQuery.trim() && !(sortSelect && currentSortType !== "default");
}
