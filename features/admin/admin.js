// admin.js

// ADMIN_UID объявлена в auth.js

let adminCurrentUser = null;
let allFilmsFromDb = [];
let pendingFilm = null;
let searchCandidates = [];

// ---------- Проверка доступа ----------
firebase.auth().onAuthStateChanged((user) => {
  adminCurrentUser = user;
  renderAdminStatus();
});

function renderAdminStatus() {
  const statusEl = document.getElementById("admin-status");
  const contentEl = document.getElementById("admin-content");
  if (!statusEl || !contentEl) return;

  if (!adminCurrentUser) {
    statusEl.innerHTML =
      'Чтобы попасть в админку, <a class="text-link" href="index.html">войдите через Google</a> на главной и вернитесь сюда.';
    contentEl.style.display = "none";
    return;
  }

  if (adminCurrentUser.uid !== ADMIN_UID) {
    statusEl.innerHTML = `
      <strong class="admin-error">Доступ только для администратора.</strong><br>
      Ваш UID: <code>${escapeHtml(adminCurrentUser.uid)}</code>
    `;
    contentEl.style.display = "none";
    return;
  }

  statusEl.innerHTML = `
    <strong class="admin-success">Доступ разрешён</strong><br>
    Вы вошли как <strong>${escapeHtml(adminCurrentUser.email || "")}</strong>
  `;
  contentEl.style.display = "block";
  loadAdminCollections();
  loadFilmsList();
  loadSuggestions();
}

// ---------- Проверка дубликата в базе ----------
// Возвращает существующий фильм или null.
function findDuplicate(tmdbId, title, year) {
  // 1. По tmdbId — самый надёжный способ
  if (tmdbId) {
    const byId = allFilmsFromDb.find(
      (f) => Number(f.tmdbId) === Number(tmdbId),
    );
    if (byId) return byId;
  }

  // 2. Фолбэк по нормализованному title + year
  const norm = (s) => (s || "").toLowerCase().trim();
  const nTitle = norm(title);
  const nYear = year ? parseInt(year, 10) : null;

  return (
    allFilmsFromDb.find((f) => {
      const sameTitle = norm(f.title) === nTitle;
      const sameYear = !nYear || !f.year || Number(f.year) === nYear;
      return sameTitle && sameYear;
    }) || null
  );
}

// ---------- Поиск: показываем список кандидатов ----------
document
  .getElementById("admin-search-btn")
  .addEventListener("click", async () => {
    const title = document.getElementById("admin-title").value.trim();
    const yearRaw = document.getElementById("admin-year").value.trim();
    if (!title) return alert("Введите название");

    const previewEl = document.getElementById("admin-preview");
    const btn = document.getElementById("admin-search-btn");
    const yearNum = yearRaw ? parseInt(yearRaw, 10) : null;

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Ищу...';
    previewEl.innerHTML =
      '<p class="admin-muted">Запрос к TMDB через воркер...</p>';

    try {
      const results = await searchMoviesInTMDB(title, yearNum);

      if (!results || results.length === 0) {
        previewEl.innerHTML = `
          <p class="admin-error">Ничего не найдено. Попробуйте другое название или уберите год.</p>
        `;
        searchCandidates = [];
        return;
      }

      // Отсеиваем adult-контент и сортируем по популярности
      searchCandidates = results
        .filter((r) => !r.adult)
        .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

      renderCandidates(searchCandidates);
    } catch (e) {
      console.error(e);
      previewEl.innerHTML = `<p class="admin-error">Ошибка: ${e.message}</p>`;
      searchCandidates = [];
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-search"></i> Найти в TMDB';
    }
  });

// ---------- Рендер списка кандидатов ----------
function renderCandidates(candidates) {
  const previewEl = document.getElementById("admin-preview");

  const itemsHtml = candidates
    .map((c) => {
      const year = c.release_date ? c.release_date.split("-")[0] : "—";
      const dup = findDuplicate(c.id, c.title, year);
      const posterUrl = c.poster_path
        ? `${TMDB_IMAGE_BASE_URL}${c.poster_path}`
        : "";
      const isDup = !!dup;

      return `
        <button type="button" class="candidate-item admin-row" data-tmdb-id="${c.id}" ${isDup ? "disabled" : ""}>
          <span class="admin-poster">
            ${posterUrl ? `<img src="${escapeHtml(posterUrl)}" alt="" loading="lazy">` : "—"}
          </span>
          <span class="admin-row-info">
            <strong>${escapeHtml(c.title)}</strong>
            ${c.original_title && c.original_title !== c.title ? `<span class="admin-meta">(${escapeHtml(c.original_title)})</span>` : ""}
            <span class="admin-meta">${year}${c.vote_average ? ` · TMDB ${c.vote_average.toFixed(1)}` : ""}</span>
            ${c.overview ? `<span class="admin-meta admin-candidate-summary">${escapeHtml(c.overview)}</span>` : ""}
          </span>
          <span class="admin-chip ${isDup ? "admin-error" : ""}">
            ${isDup ? `Уже в базе (#${dup.id})` : "Выбрать →"}
          </span>
        </button>
      `;
    })
    .join("");

  previewEl.innerHTML = `
    <div class="admin-candidates">
      <div class="admin-meta">
        Найдено результатов: <strong>${candidates.length}</strong>. Выберите нужный:
      </div>
      <div class="admin-list admin-candidate-list">
        ${itemsHtml}
      </div>
    </div>
  `;

  previewEl.querySelectorAll(".candidate-item:not(:disabled)").forEach((el) => {
    el.addEventListener("click", () => {
      const tmdbId = Number(el.dataset.tmdbId);
      loadCandidateDetails(tmdbId);
    });
  });
}

// ---------- Загрузка деталей выбранного кандидата ----------
async function loadCandidateDetails(tmdbId) {
  const previewEl = document.getElementById("admin-preview");
  previewEl.innerHTML =
    '<p class="admin-muted">Загружаю детали фильма...</p>';

  try {
    const details = await getMovieDetailsFromTMDB(tmdbId);
    if (!details) {
      previewEl.innerHTML =
        '<p class="admin-error">Не удалось загрузить детали</p>';
      return;
    }

    // Финальная проверка дубликата
    const dup = findDuplicate(details.tmdbId, details.title, details.year);
    if (dup) {
      previewEl.innerHTML = `
        <p class="admin-error">
          ⚠️ Этот фильм уже есть в базе: <strong>${escapeHtml(dup.title)} (${dup.year || "—"})</strong>, id #${dup.id}.
        </p>
        <button id="candidate-back" class="theme-button theme-button--glass"><span class="button-back-arrow" aria-hidden="true"></span> К списку</button>
      `;
      document
        .getElementById("candidate-back")
        .addEventListener("click", () => renderCandidates(searchCandidates));
      return;
    }

    pendingFilm = details;
    renderPreview(details);
  } catch (e) {
    console.error(e);
    previewEl.innerHTML = `<p class="admin-error">Ошибка: ${e.message}</p>`;
  }
}

// ---------- Превью выбранного фильма ----------
function renderPreview(film) {
  const previewEl = document.getElementById("admin-preview");
  const poster = film.tmdbPosterPath ? `${TMDB_IMAGE_BASE_URL}${film.tmdbPosterPath}` : film.poster;
  const genresHtml = (film.genres || [])
    .map((g) => `<span class="film-genre">${escapeHtml(g)}</span>`)
    .join("");

  previewEl.innerHTML = `
    <div class="admin-preview-card">
      <div class="admin-poster admin-poster-large">
        ${
          poster
            ? `<img src="${escapeHtml(poster)}" alt="">`
            : '<div class="poster-placeholder"><i class="fas fa-film"></i></div>'
        }
      </div>
      <div class="admin-row-info">
        <h3>${escapeHtml(film.title)} (${film.year || "—"})</h3>
        ${film.originalTitle && film.originalTitle !== film.title ? `<p class="admin-meta">Оригинал: ${escapeHtml(film.originalTitle)}</p>` : ""}
        <p><strong>Режиссёр:</strong> ${escapeHtml(film.director || "—")}</p>
        <p><strong>Длительность:</strong> ${escapeHtml(film.duration || "—")}</p>
        <p><strong>Рейтинг TMDB:</strong> ${escapeHtml(film.rating || "—")}</p>
        <div>${genresHtml}</div>
        <p class="admin-preview-description">${escapeHtml(film.description || "")}</p>
        <div class="admin-actions">
          <button type="button" id="admin-poster-choose" class="theme-button theme-button--glass" aria-haspopup="dialog">
            ${film.tmdbPosterPath ? "Сменить постер" : "Выбрать постер"}
          </button>
          <button id="admin-save-btn" class="theme-button theme-button--capsule theme-button--primary">
            <i class="fas fa-save"></i> Сохранить в Firebase
          </button>
          <button id="admin-cancel-btn" class="theme-button theme-button--glass">
            <span class="button-back-arrow" aria-hidden="true"></span> К списку
          </button>
        </div>
      </div>
    </div>
  `;

  document
    .getElementById("admin-save-btn")
    .addEventListener("click", savePendingFilm);
  document.getElementById("admin-poster-choose").addEventListener("click", () =>
    openAdminPosterPicker(film, (path) => { film.tmdbPosterPath = path; }, () => {
      renderPreview(film);
      document.getElementById("admin-poster-choose").focus();
    }),
  );
  document.getElementById("admin-cancel-btn").addEventListener("click", () => {
    pendingFilm = null;
    if (searchCandidates.length > 0) renderCandidates(searchCandidates);
    else document.getElementById("admin-preview").innerHTML = "";
  });
}

const adminPosterPicker = document.getElementById("admin-poster-picker");
const adminPosterLanguage = document.getElementById("admin-poster-language");
const adminPosterOptions = document.getElementById("admin-poster-options");
const adminPosterStatus = document.getElementById("admin-poster-status");
const adminPosterAuto = document.getElementById("admin-poster-auto");
const adminPosterClose = document.getElementById("admin-poster-close");
adminPosterPicker.addEventListener("cancel", (event) => {
  if (adminPosterClose.disabled) event.preventDefault();
});
const posterLanguageNames = new Intl.DisplayNames(["ru"], { type: "language", fallback: "code" });

function posterLanguageLabel(language) {
  return language ? posterLanguageNames.of(language) : "Без языка";
}

async function openAdminPosterPicker(film, applyPoster, onApplied) {
  const selectPoster = async (path) => {
    if (adminPosterClose.disabled) return;
    adminPosterClose.disabled = true;
    adminPosterAuto.disabled = true;
    adminPosterOptions.inert = true;
    const languageWasDisabled = adminPosterLanguage.disabled;
    adminPosterLanguage.disabled = true;
    adminPosterStatus.textContent = "Сохраняем выбор…";
    try {
      await applyPoster(path);
      adminPosterPicker.close();
      onApplied();
    } catch (error) {
      console.error(error);
      adminPosterStatus.textContent = "Не удалось изменить постер. Попробуйте ещё раз.";
    } finally {
      adminPosterClose.disabled = false;
      adminPosterAuto.disabled = !film.tmdbPosterPath;
      adminPosterOptions.inert = false;
      adminPosterLanguage.disabled = languageWasDisabled;
    }
  };
  adminPosterAuto.disabled = true;
  const resetPoster = () => selectPoster("");
  adminPosterAuto.onclick = resetPoster;
  const pickerIsCurrent = () => adminPosterPicker.open && adminPosterAuto.onclick === resetPoster;
  adminPosterLanguage.disabled = true;
  adminPosterLanguage.replaceChildren(new Option("Все языки", "all"));
  adminPosterOptions.replaceChildren();
  adminPosterStatus.textContent = "Загружаем постеры…";
  document.getElementById("admin-poster-picker-title").textContent = `Постер · ${film.title}`;
  adminPosterPicker.showModal();
  try {
    const posters = await getMoviePostersFromTMDB(film.tmdbId);
    if (!pickerIsCurrent() || adminPosterClose.disabled) return;
    const languages = new Set(posters.map(({ language }) => language));
    const preferredLanguages = ["ru", "en", null].filter((language) => languages.delete(language));
    adminPosterLanguage.replaceChildren(
      new Option("Все языки", "all"),
      ...[...preferredLanguages, ...languages].map((language) =>
        new Option(posterLanguageLabel(language), language || "none"),
      ),
    );
    adminPosterLanguage.disabled = adminPosterLanguage.options.length < 3;
    const renderOptions = () => {
      const filter = adminPosterLanguage.value;
      const visiblePosters = filter === "all" ? posters : posters.filter(({ language }) => (language || "none") === filter);
      adminPosterStatus.textContent = visiblePosters.length ? `Постеров: ${visiblePosters.length}` : "У TMDB пока нет постеров для этого фильма.";
      adminPosterOptions.replaceChildren(...visiblePosters.map(({ path, thumbnailUrl, language }, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "admin-poster-option";
        button.setAttribute("aria-label", `Постер ${index + 1} · ${posterLanguageLabel(language)}`);
        button.setAttribute("aria-pressed", String(path === film.tmdbPosterPath || (!film.tmdbPosterPath && film.poster?.endsWith(path))));
        const image = new Image();
        image.src = thumbnailUrl;
        image.loading = "lazy";
        image.alt = "";
        button.append(image, posterLanguageLabel(language));
        button.addEventListener("click", () => selectPoster(path));
        return button;
      }));
    };
    adminPosterLanguage.onchange = renderOptions;
    renderOptions();
  } catch (error) {
    if (pickerIsCurrent() && !adminPosterClose.disabled) {
      adminPosterStatus.textContent = "Не удалось загрузить варианты. Закройте окно и попробуйте ещё раз.";
    }
  } finally {
    if (pickerIsCurrent()) adminPosterAuto.disabled = !film.tmdbPosterPath;
  }
}

// ---------- Сохранение в Firebase ----------
async function savePendingFilm() {
  if (!pendingFilm) return;
  const film = pendingFilm;
  const btn = document.getElementById("admin-save-btn");
  const posterButton = document.getElementById("admin-poster-choose");
  btn.disabled = true;
  posterButton.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Сохраняю...';

  try {
    const snap = await firebase.database().ref("films").once("value");
    const films = snap.val() || {};
    const ids = Object.keys(films)
      .map(Number)
      .filter((n) => !isNaN(n));
    const newId = ids.length > 0 ? Math.max(...ids) + 1 : 1;

    const filmData = {
      id: newId,
      tmdbId: film.tmdbId || null,
      title: film.title,
      originalTitle: film.originalTitle || "",
      year: film.year,
      ...(film.releaseDate ? { releaseDate: film.releaseDate } : {}),
      poster: film.tmdbPosterPath ? `${TMDB_IMAGE_BASE_URL}${film.tmdbPosterPath}` : film.poster || "",
      ...(film.tmdbPosterPath ? { tmdbPosterPath: film.tmdbPosterPath } : {}),
      director: film.director || "",
      genres: film.genres || [],
      duration: film.duration || "",
      rating: film.rating || "",
      description: film.description || "",
      durationMinutes: film.durationMinutes || null,
    };

    await firebase.database().ref(`films/${newId}`).set(filmData);

    document.getElementById("admin-title").value = "";
    document.getElementById("admin-year").value = "";
    document.getElementById("admin-preview").innerHTML = `
      <p class="admin-success">✅ Фильм «${escapeHtml(filmData.title)}» (${filmData.year || "—"}) добавлен с id ${newId}.</p>
    `;
    pendingFilm = null;
    searchCandidates = [];
    loadFilmsList();
  } catch (e) {
    console.error(e);
    btn.disabled = false;
    posterButton.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Сохранить в Firebase';
    alert("Ошибка сохранения: " + e.message);
  }
}

// ---------- Список всех фильмов ----------
const adminFilmsList = document.getElementById("admin-films-list");
const adminFilmsSearch = document.getElementById("admin-films-search");
adminFilmsSearch.addEventListener("input", renderAdminFilms);
adminFilmsList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-id]");
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.classList.contains("admin-film-links-btn")) openAdminFilmLinks(id);
  if (button.classList.contains("admin-film-poster-btn")) openExistingAdminFilmPoster(id);
  if (button.classList.contains("admin-delete-btn")) deleteFilm(id);
});

function openExistingAdminFilmPoster(id) {
  const film = allFilmsFromDb.find((item) => item.id === id);
  if (!film?.tmdbId) return;
  openAdminPosterPicker(film, async (path) => {
    let poster = path ? `${TMDB_IMAGE_BASE_URL}${path}` : "";
    if (!path) {
      const details = await getMovieDetailsFromTMDB(film.tmdbId);
      if (!details) throw new Error("Не удалось получить стандартный постер TMDB");
      poster = details.poster;
    }
    await firebase.database().ref(`films/${id}`).update({ poster, tmdbPosterPath: path || null });
    Object.assign(film, { poster, tmdbPosterPath: path || null });
  }, () => {
    renderAdminFilms();
    renderAdminCollectionFilms(allFilmsFromDb);
    adminFilmsList.querySelector(`.admin-film-poster-btn[data-id="${id}"]`)?.focus();
  });
}

async function loadFilmsList() {
  try {
    const snap = await firebase.database().ref("films").once("value");
    const data = snap.val() || {};
    allFilmsFromDb = Object.keys(data)
      .map((k) => ({ id: Number(k), ...data[k] }))
      .sort((a, b) => a.id - b.id);

    document.getElementById("admin-count").textContent = allFilmsFromDb.length;
    renderAdminCollectionFilms(allFilmsFromDb);
    adminFilmsSearch.disabled = false;
    renderAdminFilms();
  } catch (e) {
    console.error(e);
    adminFilmsSearch.disabled = true;
    adminFilmsList.innerHTML = `<p class="admin-error">Ошибка загрузки: ${escapeHtml(e.message)}</p>`;
  }
}

function renderAdminFilms() {
  const query = adminFilmsSearch.value.trim().toLowerCase();
  const films = allFilmsFromDb.filter(({ id, title, director }) =>
    query.startsWith("#")
      ? String(id) === query.slice(1).trim()
      : `${title || ""} ${director || ""}`.toLowerCase().includes(query),
  );
  adminFilmsList.innerHTML = films.map(renderAdminFilmRow).join("") ||
    `<p class="admin-muted">${query ? "Фильмы по этому запросу не найдены." : "В каталоге пока нет фильмов."}</p>`;
}

function getAdminFilmLinkSummary(film) {
  const recording = filmRecordingUrl(film.watchRecordingUrl) || filmRecordingUrl(film.videoUrl);
  const legacySource = !filmRecordingUrl(film.videoUrl) && filmSourceInfo(film.videoUrl);
  const sources = new Map(
    Object.values(film.watchSources || {}).map(filmSourceInfo).filter(Boolean)
      .map((source) => [source.href, source]),
  );
  if (legacySource) sources.set(legacySource.href, legacySource);

  const platforms = new Map();
  for (const { name } of sources.values()) {
    platforms.set(name, (platforms.get(name) || 0) + 1);
  }
  const labels = [...platforms].map(([name, count]) => count > 1 ? `${name} ×${count}` : name);
  const summary = [
    labels.length ? `Источники (${sources.size}): ${labels.join(", ")}` : "",
    recording ? "Запись нашего просмотра в Telegram" : "",
  ].filter(Boolean).join(" · ");
  return { sourceCount: sources.size, recording, summary };
}

function renderAdminFilmRow(film) {
  const { sourceCount, recording, summary } = getAdminFilmLinkSummary(film);
  const hasLinks = sourceCount > 0 || Boolean(recording);
  return `
        <div class="admin-row">
          <span class="admin-meta admin-film-id">#${film.id}</span>
          <div class="admin-poster">
            ${
              film.poster
                ? `<img src="${escapeHtml(film.poster)}" alt="" loading="lazy">`
                : '<span aria-hidden="true">—</span>'
            }
          </div>
          <div class="admin-row-info">
            <div class="admin-row-title">${escapeHtml(film.title)}</div>
            <div class="admin-meta">
              ${film.year || "—"} · ${escapeHtml(film.director || "—")}
              ${film.tmdbId ? `· <span class="admin-muted">TMDB ${film.tmdbId}</span>` : '· <span class="admin-warning">нет tmdbId</span>'}
            </div>
          </div>
          <div class="admin-film-actions">
            ${film.tmdbId ? `<button type="button" class="admin-film-poster-btn theme-button"
              data-id="${film.id}" aria-haspopup="dialog"
              aria-label="${escapeHtml(`Сменить постер фильма «${film.title}»`)}">
              <i class="fas fa-image" aria-hidden="true"></i> Постер
            </button>` : ""}
            <button type="button" class="admin-film-links-btn theme-button${hasLinks ? " has-links" : ""}"
              data-id="${film.id}" aria-haspopup="dialog"
              aria-label="${escapeHtml(`Ссылки фильма «${film.title}». ${summary || "Ссылок нет"}`)}"
              title="${escapeHtml(summary || "Добавить ссылки")}">
              <i class="fas fa-link" aria-hidden="true"></i> Ссылки
              ${sourceCount ? `<span class="admin-link-count">${sourceCount}</span>` : ""}
              ${recording ? '<span class="admin-recording-badge"><i class="fab fa-telegram" aria-hidden="true"></i> Запись</span>' : ""}
            </button>
            <button type="button" class="admin-delete-btn theme-button theme-button--danger" data-id="${film.id}" aria-label="Удалить фильм: ${escapeHtml(film.title)}">
              <i class="fas fa-trash" aria-hidden="true"></i> Удалить
            </button>
          </div>
        </div>
      `;
}

function openAdminFilmLinks(id) {
  const film = allFilmsFromDb.find((item) => item.id === id);
  if (!film) return;
  const dialog = document.getElementById("admin-film-links");
  const form = document.getElementById("admin-film-links-form");
  const { recording, summary } = getAdminFilmLinkSummary(film);
  form.elements.filmId.value = id;
  form.elements.recording.value = recording;
  form.elements.sources.value = Object.values(film.watchSources || {})
    .map((source) => typeof source === "string" ? source : source?.embedUrl || source?.url || "")
    .join("\n");
  document.getElementById("admin-film-links-title").textContent = `Ссылки · ${film.title}`;
  document.getElementById("admin-film-links-summary").textContent = summary || "Ссылок пока нет.";
  document.getElementById("admin-film-links-error").hidden = true;
  dialog.showModal();
}

const adminFilmLinksDialog = document.getElementById("admin-film-links");
const adminFilmLinksForm = document.getElementById("admin-film-links-form");
const adminFilmLinksSubmit = adminFilmLinksForm.querySelector('[type="submit"]');
const adminFilmLinksCancel = document.getElementById("admin-film-links-cancel");
adminFilmLinksCancel.addEventListener("click", () => {
  adminFilmLinksDialog.close();
});
adminFilmLinksDialog.addEventListener("cancel", (event) => {
  if (adminFilmLinksSubmit.disabled) event.preventDefault();
});

function parseAdminFilmSource(line) {
  if (!line.startsWith("<")) return filmSourceInfo(line);
  const template = document.createElement("template");
  template.innerHTML = line;
  const frame = template.content.firstChild;
  if (template.content.childNodes.length !== 1 || frame?.nodeName !== "IFRAME") return null;
  const embed = filmEmbedInfo(frame.getAttribute("src"));
  return embed ? filmSourceInfo(embed.embedUrl) : null;
}

adminFilmLinksForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = document.getElementById("admin-film-links-error");
  const submit = adminFilmLinksSubmit;
  if (submit.disabled) return;
  error.hidden = true;
  const id = Number(form.elements.filmId.value);
  const film = allFilmsFromDb.find((item) => item.id === id);
  const recordingInput = form.elements.recording.value.trim();
  const recording = filmRecordingUrl(recordingInput);
  const sources = form.elements.sources.value
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, (code) => code.replace(/\r?\n/g, " "))
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const normalized = sources.map(parseAdminFilmSource);
  if (!film || firebase.auth().currentUser?.uid !== ADMIN_UID ||
      (recordingInput && !recording) || normalized.some((url) => !url)) {
    error.textContent = !film || firebase.auth().currentUser?.uid !== ADMIN_UID
      ? "Фильм недоступен или нет прав на изменение."
      : recordingInput && !recording
        ? "Добавьте HTTPS-ссылку на конкретный пост в канале Telegram."
        : "Укажите HTTPS-ссылку или официальный код встраивания VK Видео или RUTUBE.";
    error.hidden = false;
    return;
  }
  const uniqueSources = new Map();
  for (const { href, embedUrl } of normalized) {
    if (embedUrl || !uniqueSources.has(href)) {
      uniqueSources.set(href, embedUrl ? { url: href, embedUrl } : href);
    }
  }
  const unique = [...uniqueSources.values()];
  const updates = { watchRecordingUrl: recording || null, watchSources: unique.length ? unique : null };
  if (filmRecordingUrl(film.videoUrl)) updates.videoUrl = null;
  submit.disabled = true;
  adminFilmLinksCancel.disabled = true;
  try {
    await firebase.database().ref(`films/${id}`).update(updates);
    adminFilmLinksDialog.close();
    loadFilmsList();
  } catch (e) {
    console.error(e);
    error.textContent = "Не удалось сохранить ссылки. Попробуйте ещё раз.";
    error.hidden = false;
  } finally {
    submit.disabled = false;
    adminFilmLinksCancel.disabled = false;
  }
});

// ---------- Удаление ----------
async function deleteFilm(filmId) {
  if (!confirm(`Удалить фильм #${filmId}? Это действие необратимо.`)) return;
  try {
    const db = firebase.database();
    const collections = await db.ref("collections").once("value");
    const updates = { [`films/${filmId}`]: null };
    collections.forEach((collection) => {
      if (collection.child(`films/${filmId}`).exists()) {
        updates[`collections/${collection.key}/films/${filmId}`] = null;
      }
      if (collection.child(`standaloneFilms/${filmId}`).exists()) {
        updates[`collections/${collection.key}/standaloneFilms/${filmId}`] = null;
      }
    });
    await db.ref().update(updates);
    loadFilmsList();
    loadAdminCollections();
  } catch (e) {
    alert("Ошибка удаления: " + e.message);
  }
}

// ================= ПРЕДЛОЖЕНИЯ ДРУЗЕЙ =================

// В админке показываем только pending. Approved/rejected скрываем.
async function loadSuggestions() {
  const container = document.getElementById("admin-suggestions-list");
  const countEl = document.getElementById("admin-suggestions-count");
  if (!container) return;

  try {
    const snap = await firebase.database().ref("filmSuggestions").once("value");
    const data = snap.val() || {};
    const all = Object.keys(data).map((k) => ({ id: k, ...data[k] }));
    const pending = all
      .filter((s) => !s.status || s.status === "pending")
      .sort((a, b) => (b.suggestedAt || 0) - (a.suggestedAt || 0));

    countEl.textContent = pending.length;

    if (pending.length === 0) {
      container.innerHTML =
        '<p class="admin-muted">Нет предложений на рассмотрении.</p>';
      return;
    }

    container.innerHTML = pending
      .map(
        (s) => `
        <div class="admin-row admin-suggestion">
          <div class="admin-row-info">
            <div class="admin-row-title">${escapeHtml(s.title)}${s.year ? ` (${s.year})` : ""}</div>
            <div class="admin-meta">
              От: ${escapeHtml(s.suggestedByEmail || s.suggestedBy)}
              · ${new Date(s.suggestedAt || 0).toLocaleString("ru-RU")}
            </div>
            ${s.comment ? `<div class="admin-note">${escapeHtml(s.comment)}</div>` : ""}
          </div>
          <div class="admin-actions">
            <button class="suggestion-approve theme-button theme-button--capsule theme-button--primary" data-id="${s.id}">
              <i class="fas fa-check"></i> Одобрить
            </button>
            <button class="suggestion-reject theme-button theme-button--capsule theme-button--danger" data-id="${s.id}">
              <i class="fas fa-times"></i> Отклонить
            </button>
          </div>
        </div>
      `,
      )
      .join("");

    container.querySelectorAll(".suggestion-approve").forEach((btn) => {
      btn.addEventListener("click", () => approveSuggestion(btn.dataset.id));
    });
    container.querySelectorAll(".suggestion-reject").forEach((btn) => {
      btn.addEventListener("click", () => rejectSuggestion(btn.dataset.id));
    });
  } catch (e) {
    console.error(e);
    container.innerHTML = `<p class="admin-error">Ошибка: ${e.message}</p>`;
  }
}

// ---------- Одобрить: TMDB → films/, статус → approved ----------
async function approveSuggestion(suggestionId) {
  const snap = await firebase
    .database()
    .ref(`filmSuggestions/${suggestionId}`)
    .once("value");
  const suggestion = snap.val();
  if (!suggestion) {
    alert("Предложение уже обработано");
    return;
  }

  const btn = document.querySelector(
    `.suggestion-approve[data-id="${suggestionId}"]`,
  );
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...';
  }

  try {
    // Ищем детали через TMDB
    // Если юзер уже выбрал фильм в TMDB — берём его напрямую
    let details = null;
    try {
      if (suggestion.tmdbId) {
        details = await getMovieDetailsFromTMDB(suggestion.tmdbId);
      }
      if (!details) {
        const results = await searchMoviesInTMDB(
          suggestion.title,
          suggestion.year,
        );
        if (results && results.length > 0) {
          details = await getMovieDetailsFromTMDB(results[0].id);
        }
      }
    } catch (e) {
      warn("TMDB lookup failed:", e.message);
    }

    // Проверка дубликата по tmdbId или title+year
    if (details) {
      const norm = (s) => (s || "").toLowerCase().trim();
      const dup = allFilmsFromDb.find((f) => {
        if (f.tmdbId && details.tmdbId) {
          return Number(f.tmdbId) === Number(details.tmdbId);
        }
        const sameTitle = norm(f.title) === norm(details.title);
        const sameYear =
          !details.year || Number(f.year) === Number(details.year);
        return sameTitle && sameYear;
      });
      if (dup) {
        alert(
          `Такой фильм уже есть в базе: ${dup.title} (${dup.year || "—"}), id #${dup.id}. Предложение помечено как отклонённое.`,
        );
        await firebase
          .database()
          .ref(`filmSuggestions/${suggestionId}/status`)
          .set("rejected");
        loadSuggestions();
        return;
      }
    }

    // Новый id
    const filmsSnap = await firebase.database().ref("films").once("value");
    const films = filmsSnap.val() || {};
    const ids = Object.keys(films)
      .map(Number)
      .filter((n) => !isNaN(n));
    const newId = ids.length > 0 ? Math.max(...ids) + 1 : 1;

    const filmData = {
      id: newId,
      tmdbId: details ? details.tmdbId : null,
      title: details ? details.title : suggestion.title,
      originalTitle: details ? details.originalTitle : "",
      year: (details && details.year) || suggestion.year || null,
      ...(details?.releaseDate ? { releaseDate: details.releaseDate } : {}),
      poster: (details && details.poster) || "",
      director: (details && details.director) || "",
      genres: (details && details.genres) || [],
      duration: (details && details.duration) || "",
      rating: (details && details.rating) || "",
      description: (details && details.description) || "",
      durationMinutes: (details && details.durationMinutes) || null,
      addedBySuggestion: suggestion.suggestedBy,
    };

    await firebase.database().ref(`films/${newId}`).set(filmData);
    // Вместо удаления — статус approved
    await firebase
      .database()
      .ref(`filmSuggestions/${suggestionId}/status`)
      .set("approved");

    loadSuggestions();
    loadFilmsList();
  } catch (e) {
    console.error(e);
    alert("Ошибка: " + e.message);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-check"></i> Одобрить';
    }
  }
}

// ---------- Отклонить: статус → rejected ----------
async function rejectSuggestion(suggestionId) {
  if (!confirm("Отклонить предложение?")) return;
  try {
    await firebase
      .database()
      .ref(`filmSuggestions/${suggestionId}/status`)
      .set("rejected");
    loadSuggestions();
  } catch (e) {
    alert("Ошибка: " + e.message);
  }
}
