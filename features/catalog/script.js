// script.js

let container;
let collectionEmptyMessage = "";
let isCollectionPage;
const filmCollections = new Map();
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
  isCollectionPage = document.body.hasAttribute("data-collection-page");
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

      updateSortArrows();

      refreshCatalog();

      // Обогащаем в фоне, перерисовываем по мере готовности
      enrichFilmsProgressively(films, (updated) => {
        allFilms = updated;
        refreshCatalog();
      }).then((final) => {
        allFilms = final;
        window.dispatchEvent(new CustomEvent("films-enriched"));
      });
    })
    .catch((error) => {
      console.error("Не удалось загрузить фильмы:", error);
      container.innerHTML =
        '<p class="catalog-status catalog-error" role="status">Не удалось загрузить каталог. Попробуйте позже.</p>';
    });

  // ---------- Обработчики событий ----------

  const sortButtons = document.querySelectorAll(".catalog-sort button[data-sort]");
  sortButtons.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const newSort = e.currentTarget.dataset.sort;
      if (newSort === currentSortType && newSort !== "default") {
        sortDirection = sortDirection === "asc" ? "desc" : "asc";
      } else {
        currentSortType = newSort;
        sortDirection = "asc";
      }
      updateSortArrows();
      saveFilterState();
      refreshCatalog();
    });
  });

  const yearFromInput = document.getElementById("year-from");
  const yearToInput = document.getElementById("year-to");
  const applyYearBtn = document.getElementById("apply-year-filter");

  if (applyYearBtn) {
    applyYearBtn.addEventListener("click", () => {
      yearFrom = yearFromInput ? yearFromInput.value : "";
      yearTo = yearToInput ? yearToInput.value : "";
      saveFilterState();
      refreshCatalog();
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

  const genreFilterBtn = document.querySelector(".genre-filter-btn");
  const genreDropdown = document.querySelector(".genre-dropdown");
  if (genreFilterBtn && genreDropdown) {
    genreFilterBtn.addEventListener("click", () => {
      const open = !genreDropdown.classList.toggle("hidden");
      genreFilterBtn.setAttribute("aria-expanded", String(open));
    });

    document.addEventListener("click", (e) => {
      if (
        !genreFilterBtn.contains(e.target) &&
        !genreDropdown.contains(e.target)
      ) {
        genreDropdown.classList.add("hidden");
        genreFilterBtn.setAttribute("aria-expanded", "false");
      }
    });
    genreDropdown.addEventListener("change", () => updateFilteredFilms(renderFilmCards));
    genreDropdown.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      genreDropdown.classList.add("hidden");
      genreFilterBtn.setAttribute("aria-expanded", "false");
      genreFilterBtn.focus();
    });
  }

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
      refreshCatalog();
    });
  }

  const favoritesBtn = document.getElementById("favorites-filter");
  if (favoritesBtn) {
    favoritesBtn.addEventListener("click", () => {
      showOnlyFavorites = !showOnlyFavorites;
      favoritesBtn.setAttribute("aria-pressed", String(showOnlyFavorites));
      saveFilterState();
      refreshCatalog();
    });
  }

  const searchInput = document.getElementById("search-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      saveFilterState();
      refreshCatalog();
    });
  }

  const searchClear = document.getElementById("search-clear");
  if (searchClear) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      searchQuery = "";
      saveFilterState();
      refreshCatalog();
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
      updateSortArrows();

      saveFilterState();
      refreshCatalog();
    });
  }
});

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
  const iconUrl = collectionIconUrl(collection.iconUrl);
  if (iconUrl) heading.insertAdjacentHTML("afterbegin", renderCollectionIcon(iconUrl));
  document.title = `${collection.name} · Смотрелки-апупенки`;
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
  return orderCollectionFilms(members, membership);
}

async function loadCatalogCollectionLabels() {
  try {
    const snapshot = await firebase.database().ref("collections").once("value");
    snapshot.forEach((entry) => {
      const { name, iconUrl, films } = entry.val();
      for (const id of Object.keys(films || {})) {
        if (!filmCollections.has(id)) filmCollections.set(id, []);
        filmCollections.get(id).push({ id: entry.key, name, iconUrl: collectionIconUrl(iconUrl) });
      }
    });
    if (allFilms.length) refreshCatalog();
  } catch (error) {
    console.warn("Не удалось загрузить метки коллекций:", error);
  }
}

function refreshCatalog() {
  if (isCollectionPage) {
    filteredFilms = applyFilters();
    renderFilmCards();
    return;
  }
  updateFilteredFilms(renderFilmCards);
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

  function closeSearch(restoreFocus = false) {
    if (panel.parentElement !== dock) return;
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
    if (event.key === "Escape" && !event.defaultPrevented) closeSearch(true);
  });
  window.addEventListener("scroll", updateTrigger, { passive: true });
  window.addEventListener("resize", updateTrigger);
  const layoutObserver = new ResizeObserver(updateTrigger);
  layoutObserver.observe(header);
  const recentReviews = document.getElementById("recent-reviews");
  if (recentReviews) layoutObserver.observe(recentReviews);
  updateTrigger();
}

// ---------- Скелетоны загрузки ----------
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

// ---------- Рендер карточек ----------
function renderFilmCards() {
  container.innerHTML = "";
  if (filteredFilms.length === 0) {
    container.innerHTML = '<p class="catalog-status" role="status">Фильмы не найдены.</p>';
    if (allFilms.length === 0 && collectionEmptyMessage) {
      container.firstElementChild.textContent = collectionEmptyMessage;
    }
    return;
  }
  const favorites = getFavorites();

  filteredFilms.forEach((film) => {
    const cardHtml = createFilmCard(film, favorites.includes(film.id));
    container.insertAdjacentHTML("beforeend", cardHtml);
  });

  document.querySelectorAll(".favorite-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const filmId = Number(btn.dataset.filmId);
      toggleFavorite(filmId);
      refreshCatalog();
    });
  });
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
                <div class="film-actions">
                    <div class="catalog-film-scores" data-catalog-rating-id="${filmId}">
                        ${renderCatalogUserScore(film.id)}
                        ${Number.isFinite(tmdbRating) && tmdbRating > 0
                          ? renderCatalogScore(tmdbRating, "Оценка с TMDB", "tmdb")
                          : ""}
                    </div>
                </div>
            </div>
        </a>
        ${renderFilmCollectionLabels(film.id)}
        <button type="button" class="favorite-btn${favoriteActiveClass}" data-film-id="${film.id}"
          aria-label="Избранное: ${safeTitle}" aria-pressed="${isFavorite}">
          <i class="${heartIcon}" aria-hidden="true"></i>
        </button>
    </article>
    `;
}

function renderCollectionIcon(url) {
  return url ? `<img class="collection-icon" src="${escapeHtml(url)}" alt="">` : "";
}

function renderFilmCollectionLabels(filmId) {
  const collections = filmCollections.get(String(filmId));
  if (!collections?.length) return "";
  const [first, ...others] = collections;
  const link = ({ id, name, iconUrl }) =>
    `<a class="film-genre" href="collection.html?id=${encodeURIComponent(id)}">${renderCollectionIcon(iconUrl)}${escapeHtml(name)}</a>`;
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
    scores.querySelector(".catalog-score--users")?.remove();
    scores.insertAdjacentHTML("afterbegin", renderCatalogUserScore(scores.dataset.catalogRatingId));
  });
}

function renderCatalogUserScore(filmId) {
  const summary = catalogRatingSummaries.get(String(filmId));
  return summary?.count
    ? renderCatalogScore(summary.average, `Средняя оценка пользователей сайта. Оценок: ${summary.count}`, "users")
    : "";
}

function renderCatalogScore(score, source, modifier) {
  const value = catalogScoreFormat.format(score);
  const palette = modifier === "users" ? getScoreColor(score) : null;
  const colors = palette
    ? ` style="--catalog-score-color: ${palette.bg}; --catalog-score-border: ${palette.border}"`
    : "";
  return `<span class="catalog-score catalog-score--${modifier}" role="img"
    title="${source}" aria-label="${source}. ${value}"${colors}>${value}</span>`;
}

function updateSortArrows() {
  document.querySelectorAll(".catalog-sort button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.sort === currentSortType));
  });
  document.querySelectorAll(".sort-arrow").forEach((arrow) => {
    const arrowSort = arrow.dataset.sort;
    if (arrowSort === currentSortType) {
      arrow.textContent = sortDirection === "asc" ? "↑" : "↓";
    } else {
      arrow.textContent = "";
    }
  });
}
