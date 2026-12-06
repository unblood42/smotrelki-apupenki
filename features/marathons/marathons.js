// marathons.js
// Использует глобальный массив allFilms из shared.js

// ---------- Глобальные переменные ----------
const marathonsList = document.getElementById("marathons-list");
const marathonsLoading = document.getElementById("marathons-loading");
const createBtn = document.getElementById("create-marathon-btn");
const modal = document.getElementById("create-modal");

// ---------- Загрузка фильмов ----------
async function fetchAndSetFilms() {
  if (allFilms && allFilms.length > 0) {
    if (typeof window.onFilmsLoaded === "function") window.onFilmsLoaded();
    return;
  }

  try {
    const films = await loadAllFilmsFromFirebase();

    // Обогащаем данными TMDB (как на главной)
    const enrichedPromises = films.map(async (film) => {
      const tmdbData = await getMovieDataFromTMDB(film);
      if (tmdbData) {
        return {
          ...film,
          poster: resolveFilmPoster(film, tmdbData.poster),
          genres:
            film.genres && film.genres.length > 0
              ? film.genres
              : tmdbData.genres.length
                ? tmdbData.genres
                : film.genres,
          rating: tmdbData.rating || film.rating,
          description: tmdbData.description || film.description || "",
          director: film.director || tmdbData.director || "",
          duration: tmdbData.duration || film.duration || "—",
          durationMinutes: tmdbData.durationMinutes || null,
        };
      } else {
        return film;
      }
    });

    const enrichedFilms = await Promise.all(enrichedPromises);
    allFilms = enrichedFilms;
    filteredFilms = [...allFilms];

    // Оповещаем, что фильмы загружены
    if (typeof window.onFilmsLoaded === "function") {
      window.onFilmsLoaded();
    }
  } catch (error) {
    console.error("Ошибка загрузки фильмов на странице марафонов:", error);
  }
}

let selectedFilms = [];

// ---------- Отображение выбранных фильмов ----------
function renderSelectedFilms() {
  const container = document.getElementById("marathon-selected-films");
  if (!container) return;
  if (selectedFilms.length === 0) {
    container.innerHTML =
      '<span class="marathon-selection-empty">Нет выбранных фильмов</span>';
    return;
  }
  container.innerHTML = selectedFilms
    .map(
      (f) => `
    <span class="marathon-selection-chip">
      <span>${escapeHtml(f.title)} (${f.year})</span>
      <button type="button" class="remove-selected" data-id="${f.id}" aria-label="Убрать фильм: ${escapeHtml(f.title)}">&times;</button>
    </span>
  `,
    )
    .join("");
  document.querySelectorAll(".remove-selected").forEach((el) => {
    el.addEventListener("click", () => {
      const id = Number(el.dataset.id);
      selectedFilms = selectedFilms.filter((f) => f.id !== id);
      renderSelectedFilms();
    });
  });
}

// ---------- Загрузка и отображение списка марафонов ----------
function renderMarathons(snapshot, user) {
  marathonsLoading.hidden = true;
  const marathons = Object.entries(snapshot.val() || {}).map(([id, data]) => ({ id, ...data }));
  if (marathons.length === 0) {
    marathonsList.innerHTML =
      '<p class="marathons-status">Нет марафонов. Создайте первый!</p>';
    return;
  }

  marathonsList.innerHTML = marathons
    .map((m) => {
      const canDelete = user && m.createdBy === user.uid;
      const { total, percent } = getMarathonWatchProgress(m.films, user?.uid);
      const memberCount = Object.keys(m.members || {}).length;

      return `
        <article class="marathon-card-wrapper">
          <a class="marathon-card-link" href="marathon.html?id=${encodeURIComponent(m.id)}" draggable="false">
            <div class="marathon-card-cover">
              ${m.coverUrl
                ? `<img class="marathon-card-cover-backdrop" src="${escapeHtml(m.coverUrl)}" alt="" loading="lazy" />
                   <img class="marathon-card-cover-image" src="${escapeHtml(m.coverUrl)}" alt="" loading="lazy" />`
                : '<i class="fas fa-film" aria-hidden="true"></i>'}
            </div>
            <div class="marathon-card-content">
              <h3>${escapeHtml(m.name)}</h3>
              ${m.description ? `<p class="marathon-card-description">${escapeHtml(m.description)}</p>` : ""}
              <div class="marathon-card-meta">
                <div class="marathon-card-progress">
                  <span>Вы посмотрели</span>
                  <strong>${percent}%</strong>
                  <progress value="${percent}" max="100" aria-label="Ваш прогресс просмотра"></progress>
                </div>
                <span class="marathon-card-count">Фильмов: ${total}</span>
                <span class="marathon-card-count">Участников: ${memberCount}</span>
                <span>Создатель: ${m.createdBy
                  ? `<span ${profileIdentity(m.createdBy)} data-profile-name data-profile-short>${escapeHtml(getUserDisplayInfo(m.createdBy).name)}</span>`
                  : "—"}</span>
              </div>
            </div>
          </a>
          ${canDelete ? `
            <button type="button" class="marathon-delete-btn theme-button theme-button--danger"
              data-marathon-id="${escapeHtml(m.id)}" aria-label="Удалить марафон: ${escapeHtml(m.name)}"
              title="Удалить марафон">
              <span aria-hidden="true">&times;</span>
            </button>
          ` : ""}
        </article>
      `;
    })
    .join("");

  marathonsList.querySelectorAll(".marathon-delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = btn.dataset.marathonId;
      const marathon = marathons.find((m) => m.id === id);
      if (
        !confirm(
          `Удалить марафон «${marathon?.name || "—"}»?\nЭто действие необратимо.`,
        )
      )
        return;

      try {
        await deleteMarathon(id);
      } catch (err) {
        alert("Ошибка удаления: " + err.message);
      }
    });
  });
}

// ---------- Функция показа формы создания ----------
function showCreateForm() {
  document.getElementById("marathon-name").value = "";
  document.getElementById("marathon-cover").value = "";
  document.getElementById("marathon-desc").value = "";
  document.getElementById("editable-all").checked = true;
  document.getElementById("mark-all").checked = true;
  selectedFilms = [];
  renderSelectedFilms();
  document.getElementById("marathon-film-search").value = "";
  const suggestions = document.getElementById("suggestions-list");
  if (suggestions) suggestions.style.display = "none";
  document.querySelector("#create-modal h3").textContent =
    "Создать киномарафон";
  document.getElementById("modal-submit").disabled = false;
}

// ---------- Показать модальное окно (с проверкой загрузки) ----------
function openCreateModal() {
  if (!firebase.auth().currentUser) {
    alert("Войдите в аккаунт, чтобы создать марафон");
    return;
  }
  // Если фильмы ещё не загружены – показываем состояние загрузки
  if (!allFilms || allFilms.length === 0) {
    modal.style.display = "flex";
    document.querySelector("#create-modal h3").textContent =
      "Загрузка фильмов...";
    document.getElementById("modal-submit").disabled = true;
    // Ждём события загрузки
    window.onFilmsLoaded = function () {
      showCreateForm();
      window.onFilmsLoaded = null; // чтобы не сработало повторно
    };
    return;
  }
  // Если всё загружено – сразу показываем форму
  modal.style.display = "flex";
  showCreateForm();
}

createBtn.addEventListener("click", openCreateModal);

// ---------- Закрыть модальное окно ----------
document.getElementById("modal-cancel").addEventListener("click", () => {
  modal.style.display = "none";
});

// ---------- Автокомплит ----------
const searchInput = document.getElementById("marathon-film-search");
const suggestionsContainer = document.getElementById("suggestions-list");

searchInput.addEventListener("input", function () {
  const query = this.value.trim().toLowerCase();
  if (!query) {
    suggestionsContainer.style.display = "none";
    return;
  }
  if (!allFilms || allFilms.length === 0) {
    suggestionsContainer.innerHTML =
      '<div class="marathon-suggestion-message">Загрузка фильмов...</div>';
    suggestionsContainer.style.display = "block";
    return;
  }
  const matches = allFilms.filter(
    (f) => matchesSearch(f, query) && !selectedFilms.some((s) => s.id === f.id),
  );
  if (matches.length === 0) {
    suggestionsContainer.innerHTML =
      '<div class="marathon-suggestion-message">Нет совпадений</div>';
    suggestionsContainer.style.display = "block";
    return;
  }
  suggestionsContainer.innerHTML = matches
    .map(
      (f) => `
    <div class="suggestion-item" data-id="${f.id}">
      ${f.poster ? `<img src="${f.poster}" class="marathon-suggestion-poster" alt="">` : `<div class="marathon-suggestion-poster marathon-suggestion-placeholder">Нет</div>`}
      <div>
        <div class="marathon-suggestion-title">${escapeHtml(f.title)}</div>
        <div class="marathon-suggestion-year">${f.year}</div>
      </div>
    </div>
  `,
    )
    .join("");
  suggestionsContainer.style.display = "block";

  document.querySelectorAll(".suggestion-item").forEach((el) => {
    el.addEventListener("click", function () {
      const id = Number(this.dataset.id);
      const film = allFilms.find((f) => f.id === id);
      if (film && !selectedFilms.some((s) => s.id === id)) {
        selectedFilms.push({ id: film.id, title: film.title, year: film.year });
        renderSelectedFilms();
        searchInput.value = "";
        suggestionsContainer.style.display = "none";
      }
    });
  });
});

searchInput.addEventListener("blur", function () {
  setTimeout(() => {
    suggestionsContainer.style.display = "none";
  }, 200);
});

searchInput.addEventListener("keypress", function (e) {
  if (e.key === "Enter") {
    const firstSuggestion = document.querySelector(".suggestion-item");
    if (firstSuggestion) {
      firstSuggestion.click();
    }
  }
});

document
  .getElementById("marathon-add-film-btn")
  .addEventListener("click", function () {
    searchInput.value = "";
    suggestionsContainer.style.display = "none";
  });

document.addEventListener("click", function (e) {
  if (
    !e.target.closest("#marathon-film-search") &&
    !e.target.closest("#suggestions-list")
  ) {
    suggestionsContainer.style.display = "none";
  }
});

// ---------- Создание марафона ----------
document.getElementById("modal-submit").addEventListener("click", async () => {
  const name = document.getElementById("marathon-name").value.trim();
  const desc = document.getElementById("marathon-desc").value.trim();
  const coverUrl = document.getElementById("marathon-cover").value.trim();
  if (!name) return alert("Введите название");

  const isEditable = document.getElementById("editable-all").checked;
  const canMark = document.getElementById("mark-all").checked;

  try {
    const id = await createMarathon(name, desc, isEditable, canMark, coverUrl);
    for (const film of selectedFilms) {
      await addFilmToMarathon(id, film.id);
    }
    modal.style.display = "none";
    document.getElementById("marathon-name").value = "";
    document.getElementById("marathon-cover").value = "";
    document.getElementById("marathon-desc").value = "";
    selectedFilms = [];
    renderSelectedFilms();
    alert("Марафон создан!");
  } catch (e) {
    alert("Ошибка: " + e.message);
  }
});

observeSignedInQuery(firebase.database().ref("marathons"), {
  onSession(user) {
    marathonsLoading.hidden = !user;
    if (!user) {
      modal.style.display = "none";
      window.onFilmsLoaded = null;
    }
    marathonsList.innerHTML = user
      ? ""
      : '<p class="marathons-status" role="status">Войдите в аккаунт, чтобы увидеть марафоны.</p>';
  },
  onValue: renderMarathons,
  onError(error) {
    console.error(error);
    marathonsLoading.hidden = true;
    marathonsList.innerHTML = '<p class="marathons-status" role="status">Не удалось загрузить марафоны.</p>';
  },
});

fetchAndSetFilms();
