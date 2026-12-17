// film.js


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

  container.innerHTML = `${detailSkeleton()}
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
      ${filmWatchStatus.button(film, true)}
      <a class="theme-button theme-button--glass film-add-to-list" href="profile.html?film=${encodeURIComponent(film.id)}#lists">В мой список</a>
    </div>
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
        <div id="film-source-editor"></div>
      </div>
    </div>
    ${film.tmdbId ? renderFilmPosterGallery() : ""}
    ${renderFilmSources(sources)}
    ${reviewSections()}
  `;
  container.innerHTML = html;
  setupFilmPosterGallery(container, film);
  setupFilmSources(container);
  setupFilmSourceEditor(container, film);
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

function setupFilmSourceEditor(container, film) {
  const block = container.querySelector("#film-source-editor");
  const isAdmin = () => firebase.auth().currentUser?.uid === ADMIN_UID;
  function refresh() {
    const links = Object.values(film.watchSources || {}).map(filmSourceInfo).filter(Boolean);
    const recording = filmRecordingUrl(film.watchRecordingUrl) || filmRecordingUrl(film.videoUrl);
    block.innerHTML = isAdmin() ? sourceEditor(links.map(item => item.embedUrl || item.href), recording) : "";
  }
  firebase.auth().onAuthStateChanged(refresh);
  block.addEventListener("submit", async event => {
    event.preventDefault();
    if (!isAdmin()) return;
    const form = event.target;
    const status = form.querySelector('[role="status"]');
    const parsed = readSourceEditor(form, status);
    if (!parsed) return;
    const { links, recording } = parsed;
    const unique = new Map();
    for (const { href, embedUrl } of links.map(filmSourceInfo)) {
      if (embedUrl || !unique.has(href)) unique.set(href, embedUrl ? { url: href, embedUrl } : href);
    }
    const updates = { watchRecordingUrl: recording || null, watchSources: unique.size ? [...unique.values()] : null };
    if (filmRecordingUrl(film.videoUrl)) updates.videoUrl = null;
    if (!links.length && !recording && !confirm("Удалить источники просмотра фильма?")) return;
    form.querySelector("button").disabled = true;
    try {
      const ref = firebase.database().ref("films/" + film.id);
      if (!(await ref.once("value")).exists() || !isAdmin()) throw new Error();
      await ref.update(updates);
      Object.assign(film, updates);
      const sources = Object.values(film.watchSources || {}).map(filmSourceInfo);
      container.querySelector(".film-viewing-actions").outerHTML = renderFilmViewingLinks(film, sources.length > 0);
      container.querySelector("#film-sources")?.remove();
      container.querySelector(".film-detail-card").insertAdjacentHTML("afterend", renderFilmSources(sources));
      setupFilmSources(container);
      refresh();
      block.insertAdjacentHTML("beforeend", '<span role="status">Сохранено</span>');
    } catch {
      form.querySelector("button").disabled = false;
      status.textContent = "Не удалось сохранить ссылки. Проверьте подключение и доступ к фильму.";
    }
  });
}
