// film.js

let currentLoadRating = null;
let currentFilmIdForReload = null;

function getMovieDataFromCache(title, year) {
  const cache = JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) || "{}");
  const cacheKey = `${title}_${year}`;
  const cached = cache[cacheKey];
  if (cached && Date.now() - cached.timestamp < 7 * 24 * 60 * 60 * 1000) {
    log(`✅ Из кеша (film.js): ${title}`);
    const data = { ...cached.data };
    if (data.poster) data.poster = normalizePosterUrl(data.poster);
    return data;
  }
  return null;
}

document.addEventListener("DOMContentLoaded", function () {
  const container = document.getElementById("film-detail");
  if (!container) return;

  const urlParams = new URLSearchParams(window.location.search);
  const filmId = urlParams.get("id");

  if (!filmId) {
    container.innerHTML =
      '<p class="film-state film-error" role="status">Ошибка: не указан ID фильма</p>';
    return;
  }

  // Скелетон — пока грузим данные
  renderFilmDetailSkeleton(container);

  loadAllFilmsFromFirebase()
    .then(async (films) => {
      const film = films.find((f) => f.id == filmId);
      if (!film) {
        container.innerHTML = '<p class="film-state film-error" role="status">Фильм не найден</p>';
        return;
      }

      let filmData = getMovieDataFromCache(film.title, film.year);

      if (!filmData) {
        // Скелетон уже на экране — просто ждём TMDB.
        // Не ждём вечно: 8 секунд — и рендерим, что есть.
        filmData = await Promise.race([
          getMovieDataFromTMDB(film),
          new Promise((resolve) =>
            setTimeout(() => {
              warn("TMDB timeout, используем данные из films.json");
              resolve(null);
            }, 8000),
          ),
        ]);
      }

      const enrichedFilm = {
        ...film,
        tmdbId: film.tmdbId || filmData?.tmdbId,
        poster: resolveFilmPoster(film, filmData?.poster),
        genres: film.genres,
        rating: filmData?.rating || film.rating,
        description: filmData?.description || film.description || "",
        director: filmData?.director || film.director || "",
        duration: filmData?.duration || film.duration || "—",
      };

      renderFilmDetail(enrichedFilm, container);
      initRatingSystem(film.id);
      initFriendsRatings(film.id);
      if (typeof initCommentsForFilm === "function") {
        initCommentsForFilm(film.id);
      }
    })
    .catch((error) => {
      console.error("Ошибка:", error);
      container.innerHTML =
        '<p class="film-state film-error" role="status">Не удалось загрузить информацию о фильме</p>';
    });
});

// ---------- Скелетон карточки фильма ----------
function renderFilmDetailSkeleton(container) {
  if (!container) return;

  container.innerHTML = `
    <div class="film-detail-card film-detail-skeleton">
      <div class="film-poster-column" aria-hidden="true">
        <div class="film-detail-poster">
          <div class="skeleton-poster" style="aspect-ratio: 2/3; border-radius: 8px;"></div>
        </div>
        <div class="skeleton-line film-poster-gallery-trigger film-poster-gallery-placeholder"></div>
      </div>
      <div class="film-detail-info">
        <div class="skeleton-line skeleton-title" style="height: 26px; width: 70%; margin-bottom: 20px;"></div>
        <div class="skeleton-line" style="height: 18px; width: 40%; margin-bottom: 15px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 30%; margin-bottom: 20px;"></div>
        <div style="display: flex; gap: 8px; margin-bottom: 20px;">
          <div class="skeleton-line" style="height: 22px; width: 70px; border-radius: 5px;"></div>
          <div class="skeleton-line" style="height: 22px; width: 80px; border-radius: 5px;"></div>
          <div class="skeleton-line" style="height: 22px; width: 60px; border-radius: 5px;"></div>
        </div>
        <div class="skeleton-line" style="height: 16px; width: 50%; margin-bottom: 10px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 100%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 95%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 88%; margin-bottom: 8px;"></div>
        <div class="skeleton-line" style="height: 14px; width: 60%;"></div>
      </div>
    </div>

    <div class="review-section" style="opacity: 0.5; pointer-events: none;">
      <div class="skeleton-line skeleton-title" style="height: 22px; width: 180px; margin-bottom: 20px;"></div>
      <div class="rating-scales">
        ${Array.from({ length: 6 })
          .map(
            () => `
          <div class="scale-item scale-base">
            <div class="skeleton-line" style="height: 16px; width: 60%; margin-bottom: 10px;"></div>
            <div class="skeleton-line" style="height: 8px; width: 100%; border-radius: 4px;"></div>
          </div>
        `,
          )
          .join("")}
      </div>
      <div class="skeleton-line" style="height: 60px; width: 100%; border-radius: 16px; margin-top: 20px;"></div>
    </div>

    <div class="comments-section" style="opacity: 0.5; pointer-events: none;">
      <div class="skeleton-line skeleton-title" style="height: 22px; width: 200px; margin-bottom: 20px;"></div>
      ${Array.from({ length: 2 })
        .map(
          () => `
        <div class="comment-item">
          <div class="skeleton-avatar"></div>
          <div class="comment-body" style="flex: 1;">
            <div class="skeleton-line" style="height: 14px; width: 150px; margin-bottom: 8px;"></div>
            <div class="skeleton-line" style="height: 12px; width: 100%; margin-bottom: 6px;"></div>
            <div class="skeleton-line" style="height: 12px; width: 85%;"></div>
          </div>
        </div>
      `,
        )
        .join("")}
    </div>
  `;
}

// ---------- Блок «Оценки друзей» ----------
function initFriendsRatings(filmId) {
  const section = document.getElementById("friends-ratings-section");
  if (!section) return;

  const list = document.getElementById("friends-ratings-list");
  const summary = document.getElementById("friends-ratings-summary");
  const count = document.getElementById("friends-ratings-count");
  const showStatus = (message) => {
    renderFriendsRatings({});
    if (count) count.textContent = "";
    if (summary) summary.textContent = "";
    list.textContent = message;
    section.style.display = "block";
  };

  observeSignedInQuery(firebase.database().ref(`filmRatings/${filmId}`), {
    onSession(user) {
      showStatus(user ? "Загрузка оценок…" : "Войдите в аккаунт, чтобы увидеть оценки друзей.");
    },
    onValue(snapshot) {
      renderFriendsRatings(snapshot.val() || {});
      revealFilmEntry("film-rating-", list.children.length ? section : document.querySelector(".comments-section"));
    },
    onError(error) {
      console.error(error);
      showStatus("Не удалось загрузить оценки друзей.");
    },
  });
}

function renderFriendsRatings(data) {
  const section = document.getElementById("friends-ratings-section");
  const countEl = document.getElementById("friends-ratings-count");
  const summaryEl = document.getElementById("friends-ratings-summary");
  const listEl = document.getElementById("friends-ratings-list");
  const inlineEl = document.getElementById("film-friends-rating-inline");

  if (!section || !listEl) return;

  const agg = aggregateFilmRatings(data);

  if (agg.count === 0) {
    listEl.replaceChildren();
    if (countEl) countEl.textContent = "";
    if (summaryEl) summaryEl.replaceChildren();
    section.style.display = "none";
    if (inlineEl) inlineEl.style.display = "none";
    return;
  }

  section.style.display = "block";
  if (countEl) countEl.textContent = agg.count;

  const pair = getScoreColor(agg.average);
  const breakdown = [
    `Сценарий: ${agg.breakdown.s1}`,
    `Режиссура: ${agg.breakdown.s2}`,
    `Визуал + музыка: ${agg.breakdown.s3}`,
    `Актёрский состав: ${agg.breakdown.s4}`,
    `Хорош в рамках жанра: ${agg.breakdown.s5}`,
    `Общее впечатление: ${agg.breakdown.m}`,
  ].join("\n");

  // --- Средняя оценка наверху, рядом с TMDB ---
  if (inlineEl) {
    inlineEl.style.display = "block";
    inlineEl.innerHTML = `
      <span class="film-friends-rating-label">
        <i class="fas fa-users"></i> Друзья:
      </span>
      <span class="rating-circle film-friends-rating-score has-tooltip"
        data-tooltip="${escapeHtml(breakdown)}"
        style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
      >${agg.average}</span>
      <span class="film-friends-rating-count">(${agg.count})</span>
    `;
  }

  // --- Средняя оценка внутри блока (крупная карточка) ---
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="friends-ratings-average has-tooltip" data-tooltip="${escapeHtml(breakdown)}">
        <span class="rating-circle friends-ratings-average-score"
          style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
        >${agg.average}</span>
        <span class="friends-ratings-average-label">Средняя оценка друзей</span>
      </div>
    `;
  }

  // --- Список ---
  const items = [...agg.items].sort(
    (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  );

  listEl.innerHTML = items
    .map((it) => {
      const itemPair = getScoreColor(it.total);
      const itemBreakdown = [
        `Сценарий: ${it.s1}`,
        `Режиссура: ${it.s2}`,
        `Визуал + музыка: ${it.s3}`,
        `Актёрский состав: ${it.s4}`,
        `Хорош в рамках жанра: ${it.s5}`,
        `Общее впечатление: ${it.m}`,
      ].join("\n");

      const { name, initials } = getUserDisplayInfo(it.uid);

      return `
        <div class="friends-rating-item" id="film-rating-${escapeHtml(it.uid)}" ${profileIdentity(it.uid)}>
          <div class="friends-rating-avatar" data-profile-avatar aria-hidden="true">${escapeHtml(initials)}</div>
          <a class="friends-rating-name text-link" data-profile-name data-profile-short href="${profileLink(it.uid)}">${escapeHtml(name)}</a>
          <div class="friends-rating-badge has-tooltip" data-tooltip="${escapeHtml(itemBreakdown)}">
            <span class="rating-circle friends-rating-score"
              style="--rating-color: ${itemPair.bg}; --rating-border: ${itemPair.border};"
            >${it.total}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderFilmViewingLinks(film, hasSources) {
  const recording = filmRecordingUrl(film.watchRecordingUrl) || filmRecordingUrl(film.videoUrl);
  const legacyVideo = !filmRecordingUrl(film.videoUrl) && filmHttpsUrl(film.videoUrl);
  return `
    <div class="film-viewing-actions">
      ${hasSources
        ? '<button type="button" class="theme-button theme-button--capsule theme-button--primary" id="film-show-sources" aria-controls="film-sources" aria-expanded="false"><i class="fas fa-play" aria-hidden="true"></i> Смотреть фильм</button>'
        : '<p class="film-state">Источники для просмотра фильма пока не добавлены.</p>'}
      ${recording ? `<a class="theme-button theme-button--glass" href="${escapeHtml(recording)}" target="_blank" rel="noopener noreferrer"><i class="fab fa-telegram" aria-hidden="true"></i> Запись нашего просмотра</a>` : ""}
      ${legacyVideo ? `<a class="theme-button theme-button--glass" href="${escapeHtml(legacyVideo.href)}" target="_blank" rel="noopener noreferrer">Видео</a>` : ""}
      <a class="theme-button theme-button--glass film-add-to-list" href="profile.html?film=${encodeURIComponent(film.id)}#lists">В мой список</a>
    </div>
  `;
}

function renderFilmSources(sources) {
  if (!sources.length) return "";
  const capsuleGroup = sources.length > 1 && sources.every((source) => !source.embedUrl);
  const sourceLinks = sources.map(({ href, embedUrl, name, icon, className }) => {
    const label = `
      <span class="film-source-icon film-source-icon--${className}" aria-hidden="true">${icon}</span>
      <span>${escapeHtml(name)}</span>
    `;
    const external = `href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"`;
    return embedUrl ? `
      <div class="film-source-row">
        <button type="button" class="theme-button theme-button--glass film-source-link" data-film-embed="${escapeHtml(embedUrl)}"
          data-platform="${escapeHtml(name)}" aria-controls="film-embed-player" aria-pressed="false"
          aria-label="Смотреть здесь · ${escapeHtml(name)}">
          ${label}<i class="fas fa-play" aria-hidden="true"></i>
        </button>
        <a class="theme-button" ${external} aria-label="Открыть на площадке · ${escapeHtml(name)}" title="Открыть на площадке">
          <i class="fas fa-external-link-alt" aria-hidden="true"></i>
        </a>
      </div>
    ` : `<a class="theme-button theme-button--glass film-source-link" ${external}>
      ${label}<i class="fas fa-external-link-alt" aria-hidden="true"></i>
    </a>`;
  }).join("");
  return `
    <section class="film-sources" id="film-sources" aria-labelledby="film-sources-title" hidden>
      <div class="film-sources-content">
        <div class="film-links-header">
          <h3 id="film-sources-title" tabindex="-1">Где смотреть</h3>
          <button type="button" class="theme-button theme-button--glass" id="film-hide-sources">Свернуть</button>
        </div>
        <div class="film-embed-player" id="film-embed-player" hidden></div>
        <div class="film-sources-list${capsuleGroup ? " glass-button-group" : ""}">${sourceLinks}</div>
      </div>
    </section>
  `;
}

function renderFilmDetail(film, container) {
  const sources = Object.values(film.watchSources || {}).map(filmSourceInfo).filter(Boolean);
  const genresHtml = Object.values(film.genres || {})
    .map((genre) => `<span class="film-genre">${escapeHtml(genre)}</span>`)
    .join("");
  const descriptionHtml = film.description
    ? `<p class="film-description">${escapeHtml(film.description)}</p>`
    : "";
  const posterHtml = film.poster
    ? `<img src="${escapeHtml(film.poster)}" alt="">`
    : '<div class="poster-placeholder"><i class="fas fa-film"></i></div>';
  const durationText = escapeHtml(String(film.duration || "—"));
  const tmdbRatingText =
    film.rating ? escapeHtml(String(film.rating)) : "";

  const html = `
    <div class="film-detail-card">
      <div class="film-poster-column">
        <div class="film-detail-poster">${posterHtml}</div>
        ${film.tmdbId ? `<button type="button" class="theme-button theme-button--glass film-poster-gallery-trigger" aria-haspopup="dialog">
          <i class="fas fa-images" aria-hidden="true"></i> Другие постеры
        </button>` : ""}
      </div>
      <div class="film-detail-info">
        <h2>${escapeHtml(film.title)}</h2>
        <p class="film-detail-meta">${escapeHtml(String(film.year || "Год неизвестен"))} · ${durationText}</p>
        <p><strong>Режиссёр:</strong> ${escapeHtml(film.director || "—")}</p>
        <div class="film-genres">${genresHtml}</div>
        ${
          tmdbRatingText
            ? `<p class="film-tmdb-rating"><strong>Рейтинг TMDB:</strong> <span class="rating-circle rating-circle--tmdb">${tmdbRatingText}</span></p>`
            : ""
        }
        <div id="film-friends-rating-inline" class="film-friends-rating-inline" style="display: none;"></div>
        ${descriptionHtml}
        ${renderFilmViewingLinks(film, sources.length > 0)}
      </div>
    </div>
    ${film.tmdbId ? renderFilmPosterGallery() : ""}
    ${renderFilmSources(sources)}
    <div class="review-section">
      <h3>Ваш отзыв</h3>
      <div class="review-hint">
        <i class="fas fa-info-circle review-hint-icon"></i>
        <span>Можно поставить только оценку, написать только комментарий — или и то, и другое.</span>
      </div>

      <!-- Кнопка «Оценить фильм» (показывается когда оценки нет и ползунки закрыты) -->
      <div id="open-rating-block">
        <button type="button" id="open-rating-btn" class="theme-button theme-button--capsule theme-button--primary">
          <i class="fas fa-star"></i> Оценить фильм
        </button>
      </div>

      <!-- Свёрнутое состояние: показывается если оценка уже сохранена -->
      <div id="rating-summary" class="rating-summary" style="display: none;">
        <div class="rating-summary-content">
          <div class="rating-summary-label">Ваша оценка</div>
          <div class="rating-circle rating-summary-score" id="saved-score-badge">0</div>
        </div>
        <button type="button" id="edit-rating-btn" class="theme-button theme-button--glass film-rating-edit">
          <i class="fas fa-pen"></i> Изменить оценку
        </button>
      </div>

      <!-- Развёрнутое состояние: ползунки -->
      <div id="rating-full" style="display: none;">
        <div class="rating-scales">
          ${createScale("scale1", "Сценарий")}
          ${createScale("scale2", "Режиссура")}
          ${createScale("scale3", "Визуал + музыка")}
          ${createScale("scale4", "Актёрский состав")}
          ${createScale("scale5", "Хорош в рамках жанра + для своего времени?")}
          ${createScale("subj", "Общее впечатление", "subj")}
        </div>

        <div class="total-rating">
          <strong>Итоговая оценка:</strong> <span id="total-score" class="rating-circle score-badge">0</span>
        </div>
      </div>

      <div class="review-comment-block">
        <label for="review-comment-input" class="review-comment-label">
          Комментарий <span class="review-comment-hint">(опционально, можно оставить несколько)</span>
        </label>
        <textarea
          id="review-comment-input"
          class="theme-field"
          maxlength="1000"
          placeholder="Поделитесь мыслями о фильме, шуткой или запоминающейся фразой..."
        ></textarea>
      </div>

      <div id="comment-auth-hint" class="review-auth-hint" style="display: none;">
        <a class="text-link" href="#" onclick="signInWithGoogle(); return false;">Войдите</a>, чтобы оставить комментарий вместе с оценкой
      </div>

      <div class="review-actions">
        <button type="button" id="review-save-btn" class="theme-button theme-button--capsule theme-button--primary" disabled>
          Сохранить отзыв
        </button>
        <button type="button" id="cancel-edit-rating-btn" class="theme-button theme-button--glass" style="display: none;">
          Отмена
        </button>
        <button type="button" id="rating-delete-btn" class="theme-button theme-button--capsule theme-button--danger" style="display: none;">
          Удалить оценку
        </button>
      </div>
    </div>

    <div class="friends-ratings-section" id="friends-ratings-section" style="display: none;">
      <h3>Оценки друзей <span id="friends-ratings-count" class="friends-ratings-count-badge">0</span></h3>
      <div class="friends-ratings-summary" id="friends-ratings-summary"></div>
      <div class="friends-ratings-list" id="friends-ratings-list"></div>
    </div>

    <div class="comments-section">
      <h3>Отзывы и оценки <span id="comments-count"></span></h3>
      <div id="comments-list">
        <p class="film-state">Загрузка...</p>
      </div>
    </div>
  `;
  container.innerHTML = html;
  setupFilmPosterGallery(container, film);
  setupFilmSources(container);
}

function renderFilmPosterGallery() {
  return `
    <dialog class="film-links-dialog film-poster-gallery" aria-labelledby="film-poster-gallery-title">
      <div class="film-poster-gallery-header">
        <h3 id="film-poster-gallery-title">Постеры фильма</h3>
        <form method="dialog">
          <button type="submit" class="theme-button film-poster-gallery-close" aria-label="Закрыть галерею" autofocus>
            <i class="fas fa-times" aria-hidden="true"></i>
          </button>
        </form>
        <details class="film-poster-language-filter" hidden>
          <summary>Язык постеров <span class="film-poster-language-selection">Все языки</span></summary>
          <div class="film-poster-language-menu">
            <fieldset class="film-poster-language-options" aria-label="Языки постеров"></fieldset>
            <button type="button" class="theme-button theme-button--glass film-poster-language-reset" hidden>Сбросить выбор</button>
          </div>
        </details>
      </div>
      <div class="film-poster-gallery-overview">
        <p class="film-state film-poster-gallery-status" role="status" hidden></p>
        <div class="film-poster-gallery-grid"></div>
      </div>
      <div class="film-poster-gallery-viewer" hidden>
        <div class="film-poster-gallery-toolbar">
          <button type="button" class="theme-button theme-button--glass film-poster-gallery-back"><span class="button-back-arrow" aria-hidden="true"></span> К списку</button>
          <span class="film-poster-gallery-position" role="status"></span>
          <div class="film-poster-gallery-nav">
            <button type="button" class="theme-button step-button" data-poster-step="-1" aria-label="Предыдущий постер"></button>
            <button type="button" class="theme-button step-button" data-poster-step="1" aria-label="Следующий постер"></button>
          </div>
        </div>
        <div class="film-poster-profile">
          <button type="button" class="theme-button theme-button--glass film-poster-profile-button" hidden>Использовать в моём профиле</button>
          <p class="film-poster-profile-status" role="status"></p>
        </div>
        <img class="film-poster-gallery-image" alt="">
      </div>
    </dialog>
  `;
}

function setupFilmPosterGallery(container, film) {
  const trigger = container.querySelector(".film-poster-gallery-trigger");
  if (!trigger) return;
  const dialog = container.querySelector(".film-poster-gallery");
  const overview = dialog.querySelector(".film-poster-gallery-overview");
  const grid = dialog.querySelector(".film-poster-gallery-grid");
  const status = dialog.querySelector(".film-poster-gallery-status");
  const viewer = dialog.querySelector(".film-poster-gallery-viewer");
  const image = viewer.querySelector("img");
  const back = viewer.querySelector(".film-poster-gallery-back");
  const position = viewer.querySelector(".film-poster-gallery-position");
  const nav = viewer.querySelector(".film-poster-gallery-nav");
  const filter = dialog.querySelector(".film-poster-language-filter");
  const options = filter.querySelector(".film-poster-language-options");
  const selection = filter.querySelector(".film-poster-language-selection");
  const reset = filter.querySelector(".film-poster-language-reset");
  const personalButton = viewer.querySelector(".film-poster-profile-button");
  const personalStatus = viewer.querySelector(".film-poster-profile-status");
  let posters = null;
  let visiblePosters = [];
  let index = 0;
  let personalUid;
  let personalPath;
  let writingPoster = false;
  let loadingPersonalPoster = false;

  function renderPosterGrid() {
    const checked = [...options.querySelectorAll("input:checked")];
    const languages = new Set(checked.map((input) => input.value));
    visiblePosters = languages.size
      ? posters.filter(({ language }) => languages.has(language || "none"))
      : posters;
    selection.textContent = languages.size ? `Выбрано: ${languages.size}` : "Все языки";
    reset.hidden = !languages.size;
    status.hidden = visiblePosters.length > 0;
    status.textContent = "В TMDB пока нет постеров для этого фильма.";
    nav.hidden = visiblePosters.length < 2;
    grid.innerHTML = visiblePosters.map(({ thumbnailUrl }, i) => `
      <button type="button" class="film-poster-gallery-thumb" data-poster-index="${i}" aria-label="Открыть постер ${i + 1}">
        <img src="${escapeHtml(thumbnailUrl)}" loading="lazy" alt="">
      </button>
    `).join("");
  }

  function setupLanguageOptions() {
    const available = new Set(posters.map(({ language }) => language || "none"));
    filter.hidden = available.size < 2;
    const preferred = ["ru", "en", "none"].filter((language) => available.delete(language));
    const names = new Intl.DisplayNames(["ru"], { type: "language", fallback: "code" });
    for (const language of [...preferred, ...available]) {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = language;
      label.append(checkbox, language === "none" ? "Без языка" : names.of(language));
      options.append(label);
    }
  }

  function showPoster(nextIndex) {
    index = (nextIndex + visiblePosters.length) % visiblePosters.length;
    image.alt = `Постер ${index + 1} к фильму «${film.title}»`;
    image.src = visiblePosters[index].url;
    position.textContent = `${index + 1} из ${visiblePosters.length}`;
    updatePersonalPosterButton();
  }

  function updatePersonalPosterButton() {
    personalButton.hidden = !personalUid || personalUid !== firebase.auth().currentUser?.uid;
    personalButton.disabled = writingPoster || loadingPersonalPoster;
    personalButton.textContent = personalPath && personalPath === visiblePosters[index]?.path
      ? "Убрать постер из профиля" : "Использовать в моём профиле";
  }

  async function loadPersonalPoster() {
    const uid = firebase.auth().currentUser?.uid;
    personalUid = uid;
    personalPath = null;
    loadingPersonalPoster = Boolean(uid);
    personalStatus.textContent = "";
    updatePersonalPosterButton();
    if (!uid) return;
    try {
      const snapshot = await firebase.database().ref(`profilePosters/${uid}/${film.id}`).once("value");
      if (personalUid === uid) personalPath = snapshot.val();
    } catch {
      if (personalUid === uid) personalStatus.textContent = "Не удалось загрузить твой выбор постера.";
    }
    if (personalUid === uid) loadingPersonalPoster = false;
    updatePersonalPosterButton();
  }

  personalButton.addEventListener("click", async () => {
    const uid = firebase.auth().currentUser?.uid;
    const selected = visiblePosters[index]?.path;
    if (!uid || uid !== personalUid || !selected || writingPoster || loadingPersonalPoster) return;
    const next = selected === personalPath ? null : selected;
    writingPoster = true;
    updatePersonalPosterButton();
    try {
      await firebase.database().ref(`profilePosters/${uid}/${film.id}`).set(next);
      personalPath = next;
      personalStatus.textContent = next ? "Постер сохранён в профиле." : "В профиле будет постер из каталога.";
    } catch {
      personalStatus.textContent = "Не удалось изменить постер в профиле.";
    } finally {
      writingPoster = false;
      updatePersonalPosterButton();
    }
  });

  function returnToGrid() {
    viewer.hidden = true;
    overview.hidden = false;
    grid.children[index]?.focus();
  }

  trigger.addEventListener("click", async () => {
    dialog.showModal();
    loadPersonalPoster();
    if (posters) return;
    status.hidden = false;
    status.textContent = "Загружаем постеры…";
    try {
      const loaded = await getMoviePostersFromTMDB(film.tmdbId);
      if (posters) return;
      posters = loaded;
      setupLanguageOptions();
      renderPosterGrid();
    } catch (error) {
      status.textContent = "Не удалось загрузить постеры. Закройте галерею и попробуйте снова.";
    }
  });

  options.addEventListener("change", renderPosterGrid);
  reset.addEventListener("click", () => {
    for (const input of options.querySelectorAll("input:checked")) input.checked = false;
    renderPosterGrid();
    filter.querySelector("summary").focus();
  });

  grid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-poster-index]");
    if (!button) return;
    showPoster(Number(button.dataset.posterIndex));
    filter.open = false;
    overview.hidden = true;
    viewer.hidden = false;
    back.focus();
  });

  nav.addEventListener("click", (event) => {
    const button = event.target.closest("[data-poster-step]");
    if (button) showPoster(index + Number(button.dataset.posterStep));
  });
  back.addEventListener("click", returnToGrid);
  dialog.addEventListener("keydown", (event) => {
    if (viewer.hidden || visiblePosters.length < 2) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      showPoster(index + (event.key === "ArrowLeft" ? -1 : 1));
    }
  });
  dialog.addEventListener("cancel", (event) => {
    if (viewer.hidden) {
      if (filter.open) {
        event.preventDefault();
        filter.open = false;
        filter.querySelector("summary").focus();
      }
      return;
    }
    event.preventDefault();
    returnToGrid();
  });
  dialog.addEventListener("close", () => {
    filter.open = false;
    viewer.hidden = true;
    overview.hidden = false;
    trigger.focus();
  });
}

function setupFilmSources(container) {
  const panel = container.querySelector("#film-sources");
  if (!panel) return;
  const trigger = container.querySelector("#film-show-sources");
  const heading = panel.querySelector("#film-sources-title");
  const player = panel.querySelector("#film-embed-player");
  const playButtons = panel.querySelectorAll("[data-film-embed]");

  function closeSources() {
    player.replaceChildren();
    player.hidden = true;
    for (const button of playButtons) button.setAttribute("aria-pressed", "false");
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.focus();
  }

  trigger.addEventListener("click", () => {
    if (!panel.hidden) {
      closeSources();
      return;
    }
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    playButtons[0]?.click();
    heading.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start" });
  });
  panel.querySelector("#film-hide-sources").addEventListener("click", closeSources);

  for (const button of playButtons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      const embed = filmEmbedInfo(button.dataset.filmEmbed);
      if (!embed) return;
      const frame = document.createElement("iframe");
      frame.src = embed.embedUrl;
      frame.title = `Плеер · ${button.dataset.platform}`;
      frame.allow = "encrypted-media; fullscreen; picture-in-picture";
      frame.allowFullscreen = true;
      player.replaceChildren(frame);
      player.hidden = false;
      for (const item of playButtons) item.setAttribute("aria-pressed", String(item === button));
    });
  }
}

function createScale(id, name, variant = "base") {
  return `
    <div class="scale-item scale-${variant}">
      <div class="scale-header">
        <label class="scale-name" for="${id}">${name}</label>
        <span class="rating-circle scale-value" id="${id}-value" aria-hidden="true">5</span>
      </div>
      <input type="range" class="theme-range" id="${id}" min="1" max="10" step="1" value="5">
    </div>
  `;
}

function initRatingSystem(filmId) {
  // ---------- Элементы ----------
  const scale1 = document.getElementById("scale1");
  const scale2 = document.getElementById("scale2");
  const scale3 = document.getElementById("scale3");
  const scale4 = document.getElementById("scale4");
  const scale5 = document.getElementById("scale5");
  const subj = document.getElementById("subj");
  const commentInput = document.getElementById("review-comment-input");

  const scale1value = document.getElementById("scale1-value");
  const scale2value = document.getElementById("scale2-value");
  const scale3value = document.getElementById("scale3-value");
  const scale4value = document.getElementById("scale4-value");
  const scale5value = document.getElementById("scale5-value");
  const subjvalue = document.getElementById("subj-value");
  const totalSpan = document.getElementById("total-score");

  const ratingSummary = document.getElementById("rating-summary");
  const ratingFull = document.getElementById("rating-full");
  const openRatingBlock = document.getElementById("open-rating-block");
  const openRatingBtn = document.getElementById("open-rating-btn");
  const savedScoreBadge = document.getElementById("saved-score-badge");
  const editRatingBtn = document.getElementById("edit-rating-btn");
  const cancelEditBtn = document.getElementById("cancel-edit-rating-btn");

  const saveBtn = document.getElementById("review-save-btn");
  const deleteBtn = document.getElementById("rating-delete-btn");
  const authHint = document.getElementById("comment-auth-hint");

  if (!scale1 || !saveBtn) return;

  // ---------- Состояние ----------
  let isDirty = false; // ползунки изменены, но не сохранены
  let hasSavedRating = false; // у пользователя есть сохранённая оценка
  let isEditing = false; // правка сохранённой оценки
  let isRatingOpen = false; // открыто поле оценки в режиме «первой оценки»
  let isSaving = false;
  let lastLoadedRating = null;
  let currentUser = firebase.auth().currentUser;

  firebase.auth().onAuthStateChanged((user) => {
    currentUser = user;
    updateAuthState();
  });

  // ---------- Расчёт итоговой оценки ----------
  function computeTotal(s1, s2, s3, s4, s5, m) {
    return computeRatingTotal(s1, s2, s3, s4, s5, m);
  }

  // ---------- Визуал ползунков ----------
  function updateRangeBackground(range) {
    const min = parseFloat(range.min);
    const max = parseFloat(range.max);
    const val = parseFloat(range.value);
    const percent = ((val - min) / (max - min)) * 100;
    range.style.setProperty("--range-progress", `${percent}%`);
  }

  function setScoreColor(score, element) {
    const pair = getScoreColor(score);
    element.style.setProperty("--rating-color", pair.bg);
    element.style.setProperty("--rating-border", pair.border);
  }

  // ---------- Текстовый tooltip ----------
  // ---------- Обновление UI ползунков ----------
  function updateUI() {
    const s1 = parseFloat(scale1.value);
    const s2 = parseFloat(scale2.value);
    const s3 = parseFloat(scale3.value);
    const s4 = parseFloat(scale4.value);
    const s5 = parseFloat(scale5.value);
    const m = parseFloat(subj.value);

    scale1value.textContent = s1;
    scale2value.textContent = s2;
    scale3value.textContent = s3;
    scale4value.textContent = s4;
    scale5value.textContent = s5;
    subjvalue.textContent = m;

    [scale1, scale2, scale3, scale4, scale5, subj].forEach(updateRangeBackground);

    const total = computeTotal(s1, s2, s3, s4, s5, m);
    totalSpan.textContent = total;
    setScoreColor(total, totalSpan);

    const breakdown = formatRatingTooltip({ s1, s2, s3, s4, s5, m });
    if (savedScoreBadge) {
      savedScoreBadge.textContent = total;
      savedScoreBadge.dataset.tooltip = breakdown;
      savedScoreBadge.classList.add("has-tooltip");
      setScoreColor(total, savedScoreBadge);
    }
    if (totalSpan) {
      totalSpan.dataset.tooltip = breakdown;
      totalSpan.classList.add("has-tooltip");
    }
  }

  // ---------- Состояние «свёрнуто / развёрнуто» ----------
  function updateRatingView() {
    if (!ratingSummary || !ratingFull || !openRatingBlock) return;

    const showSummary = hasSavedRating && !isEditing;
    const showFull = isEditing || isRatingOpen;
    const showOpenBtn = !hasSavedRating && !isRatingOpen;

    ratingSummary.style.display = showSummary ? "flex" : "none";
    ratingFull.style.display = showFull ? "block" : "none";
    openRatingBlock.style.display = showOpenBtn ? "block" : "none";

    if (cancelEditBtn) {
      cancelEditBtn.style.display = showFull ? "inline-flex" : "none";
      cancelEditBtn.textContent = hasSavedRating ? "Отмена" : "Скрыть оценку";
    }
  }

  // ---------- Текст и состояние кнопки сохранения ----------
  function updateSaveButton() {
    if (!saveBtn) return;
    saveBtn.classList.remove("ready", "saved-pulse");
    saveBtn.disabled = false;

    if (deleteBtn) {
      deleteBtn.style.display = hasSavedRating ? "inline-flex" : "none";
    }

    if (isSaving) {
      saveBtn.innerHTML =
        '<i class="fas fa-spinner fa-spin"></i> Сохранение...';
      saveBtn.disabled = true;
      return;
    }

    const commentText = ((commentInput && commentInput.value) || "").trim();
    const hasComment = currentUser && commentText.length > 0;

    // Оценку сохраняем, если:
    // 1. Есть несохранённые изменения ползунков, ИЛИ
    // 2. Открыто поле первой оценки (даже без движения — дефолтные 5)
    const willSaveRating = isDirty || (isRatingOpen && !hasSavedRating);

    let text;
    if (willSaveRating && hasComment) {
      text = hasSavedRating
        ? "Обновить оценку и отправить комментарий"
        : "Сохранить оценку и комментарий";
    } else if (willSaveRating) {
      text = hasSavedRating
        ? "Обновить оценку"
        : "Сохранить оценку без комментария";
    } else if (hasComment) {
      text = "Отправить комментарий";
    } else {
      text = "Сохранить отзыв";
    }

    saveBtn.textContent = text;

    if (willSaveRating || hasComment) {
      saveBtn.classList.add("ready");
      saveBtn.disabled = false;
    } else {
      saveBtn.disabled = true;
    }
  }

  function markDirty() {
    isDirty = true;
    updateSaveButton();
  }

  // ---------- Гость/юзер ----------
  function updateAuthState() {
    if (!commentInput) return;
    if (currentUser) {
      commentInput.disabled = false;
      commentInput.placeholder =
        "Поделитесь мыслями о фильме, шуткой или запоминающейся фразой...";
      if (authHint) authHint.style.display = "none";
    } else {
      commentInput.disabled = true;
      commentInput.value = "";
      commentInput.placeholder = "Войдите, чтобы оставить комментарий";
      if (authHint) authHint.style.display = "block";
    }
    updateSaveButton();
  }

  // ---------- Сбор данных оценки ----------
  function collectRatingData() {
    const now = Date.now();
    const data = {
      s1: parseFloat(scale1.value),
      s2: parseFloat(scale2.value),
      s3: parseFloat(scale3.value),
      s4: parseFloat(scale4.value),
      s5: parseFloat(scale5.value),
      m: parseFloat(subj.value),
      updatedAt: now,
    };
    if (!hasSavedRating) {
      data.createdAt = now;
    } else {
      const existing = lastLoadedRating || {};
      data.createdAt = existing.createdAt || now;
    }
    return data;
  }

  // ---------- Сохранение ----------
  async function saveReview() {
    if (isSaving) return;

    const commentText = ((commentInput && commentInput.value) || "").trim();
    const willSaveRating = isDirty || (isRatingOpen && !hasSavedRating);
    const willSaveComment = currentUser && commentText.length > 0;

    if (!willSaveRating && !willSaveComment) return;

    if (commentText.length > 1000) {
      alert("Комментарий слишком длинный (макс. 1000 символов)");
      return;
    }

    isSaving = true;
    updateSaveButton();

    try {
      // 1. Оценка
      if (willSaveRating) {
        let ratingData = collectRatingData();
        if (currentUser) {
          ratingData = await saveRatingToFirebase(filmId, ratingData, {
            text: commentText,
            previousRating: lastLoadedRating,
          });
        } else {
          localStorage.setItem(
            `filmRating_${filmId}`,
            JSON.stringify(ratingData),
          );
        }
        isDirty = false;
        hasSavedRating = true;
        isEditing = false;
        isRatingOpen = false;
        lastLoadedRating = ratingData;
      }

      if (willSaveComment && !willSaveRating) {
        await firebase.database().ref("comments").push({
          filmId: Number(filmId),
          uid: currentUser.uid,
          createdAt: Date.now(),
          text: commentText,
        });
      }
      if (willSaveComment) commentInput.value = "";

      updateRatingView();
      updateUI();

      isSaving = false;
      saveBtn.textContent = "✓ Сохранено";
      saveBtn.disabled = true;
      saveBtn.classList.add("saved-pulse");
      setTimeout(() => {
        saveBtn.classList.remove("saved-pulse");
        updateSaveButton();
      }, 1500);
    } catch (e) {
      console.error("Ошибка сохранения отзыва:", e);
      isSaving = false;
      updateSaveButton();
      alert("Не удалось сохранить: " + e.message);
    }
  }

  // ---------- Загрузка ----------
  async function loadRating(userFromEvent = null) {
    const user = userFromEvent || firebase.auth().currentUser;
    let data = null;

    if (user) {
      data = await loadRatingFromFirebase(filmId);
    } else {
      const saved = localStorage.getItem(`filmRating_${filmId}`);
      if (saved) {
        try {
          data = JSON.parse(saved);
        } catch (e) {
          warn("Не удалось распарсить оценку:", e);
        }
      }
    }

    if (data) {
      scale1.value = data.s1;
      scale2.value = data.s2;
      scale3.value = data.s3;
      scale4.value = data.s4;
      scale5.value = data.s5;
      subj.value = data.m;
      hasSavedRating = true;
      lastLoadedRating = data;

      // Lazy-backfill: если оценка есть в users, но ещё нет в filmRatings —
      // пишем её. Нужно, чтобы в блоке «Оценки друзей» подтянулись старые оценки.
      if (user) {
        try {
          const snap = await firebase
            .database()
            .ref(`filmRatings/${filmId}/${user.uid}`)
            .once("value");
          if (!snap.exists()) {
            const total = computeRatingTotal(
              data.s1,
              data.s2,
              data.s3,
              data.s4,
              data.s5,
              data.m,
            );
            await firebase
              .database()
              .ref(`filmRatings/${filmId}/${user.uid}`)
              .set({
                s1: data.s1,
                s2: data.s2,
                s3: data.s3,
                s4: data.s4,
                s5: data.s5,
                m: data.m,
                total: total,
                updatedAt: data.updatedAt || Date.now(),
              });
            log("🔁 Backfill filmRatings выполнен для", user.uid);
          }
        } catch (e) {
          warn("Backfill filmRatings не удался:", e.message);
        }
      }
    } else {
      hasSavedRating = false;
      lastLoadedRating = null;
      scale1.value = 5;
      scale2.value = 5;
      scale3.value = 5;
      scale4.value = 5;
      scale5.value = 5;
      subj.value = 5;
    }

    isDirty = false;
    isEditing = false;
    isRatingOpen = false;
    isSaving = false;
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Сброс ползунков к дефолту ----------
  function resetSlidersToDefault() {
    scale1.value = 5;
    scale2.value = 5;
    scale3.value = 5;
    scale4.value = 5;
    scale5.value = 5;
    subj.value = 5;
  }

  // ---------- Удаление оценки ----------
  async function deleteRating() {
    if (!hasSavedRating) return;
    if (!confirm(currentUser
      ? "Снять текущую оценку? Она перестанет учитываться в среднем, а запись останется в истории."
      : "Удалить оценку?"))
      return;

    try {
      const user = firebase.auth().currentUser;
      if (user) {
        await deleteRatingFromFirebase(filmId, lastLoadedRating);
      } else {
        localStorage.removeItem(`filmRating_${filmId}`);
      }
      hasSavedRating = false;
      isDirty = false;
      isEditing = false;
      isRatingOpen = false;
      lastLoadedRating = null;
      resetSlidersToDefault();
      updateUI();
      updateRatingView();
      updateSaveButton();
    } catch (e) {
      console.error("Ошибка удаления оценки:", e);
      alert("Не удалось удалить оценку: " + e.message);
    }
  }

  // ---------- Раскрыть поле оценки (первая оценка) ----------
  function startOpenRating() {
    isRatingOpen = true;
    isDirty = false;
    resetSlidersToDefault();
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Раскрыть поле оценки (правка сохранённой) ----------
  function startEditingRating() {
    isEditing = true;
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Отмена: правка сохранённой ИЛИ скрытие новой ----------
  function cancelEditingRating() {
    if (hasSavedRating) {
      // Возвращаем ползунки к сохранённой оценке
      if (lastLoadedRating) {
        scale1.value = lastLoadedRating.s1;
        scale2.value = lastLoadedRating.s2;
        scale3.value = lastLoadedRating.s3;
        scale4.value = lastLoadedRating.s4;
        scale5.value = lastLoadedRating.s5;
        subj.value = lastLoadedRating.m;
      }
      isEditing = false;
    } else {
      // Просто закрываем — оценка не сохраняется
      isRatingOpen = false;
    }
    isDirty = false;
    updateUI();
    updateRatingView();
    updateSaveButton();
  }

  // ---------- Обработчики ----------
  [scale1, scale2, scale3, scale4, scale5, subj].forEach((el) => {
    el.addEventListener("input", () => {
      markDirty();
      updateUI();
    });
  });

  if (commentInput) {
    commentInput.addEventListener("input", updateSaveButton);
  }

  if (saveBtn) saveBtn.addEventListener("click", saveReview);
  if (deleteBtn) deleteBtn.addEventListener("click", deleteRating);
  if (openRatingBtn) openRatingBtn.addEventListener("click", startOpenRating);
  if (editRatingBtn)
    editRatingBtn.addEventListener("click", startEditingRating);
  if (cancelEditBtn)
    cancelEditBtn.addEventListener("click", cancelEditingRating);

  // ---------- Старт ----------
  currentLoadRating = loadRating;
  currentFilmIdForReload = filmId;

  updateAuthState();
  loadRating();
}

// Слушатель изменения аутентификации – передаём пользователя в loadRating
firebase.auth().onAuthStateChanged((user) => {
  log("🔥 onAuthStateChanged в film.js, пользователь:", user?.uid);
  if (currentLoadRating) {
    log("🔄 Вызываем currentLoadRating с пользователем");
    currentLoadRating(user);
  } else {
    log("⚠️ currentLoadRating ещё не определена");
  }
});
