// marathon-detail.js
// Использует глобальный массив allFilms из shared.js

let marathonId = null;
let marathonData = null;

// ---------- Утилита: сжатие изображения через canvas ----------
async function compressImage(file, maxSize = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.onload = (e) => {
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);

    img.onerror = () => reject(new Error("Не удалось загрузить изображение"));
    img.onload = () => {
      let { width, height } = img;
      if (width > height && width > maxSize) {
        height = Math.round((height * maxSize) / width);
        width = maxSize;
      } else if (height > maxSize) {
        width = Math.round((width * maxSize) / height);
        height = maxSize;
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      resolve(encodeCover(canvas, quality));
    };
  });
}

function encodeCover(canvas, quality = 0.82) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Не удалось сжать изображение"));
    }, "image/jpeg", quality);
  });
}

// ---------- Загрузка обложки в Cloudinary ----------

async function uploadMarathonCover(marathonId, cover, onProgress) {
  const blob = cover.cropped ? cover.file : await compressImage(cover.file);

  const formData = new FormData();
  formData.append("file", blob, "cover.jpg");
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  formData.append("folder", `marathons/${marathonId}`);
  formData.append("public_id", `cover_${Date.now()}`);

  const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress((e.loaded / e.total) * 100);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          if (typeof data.secure_url !== "string" || !data.secure_url) {
            throw new Error("Missing cover URL");
          }
          resolve(data.secure_url);
        } catch (e) {
          reject(new Error("Не удалось прочитать ответ Cloudinary"));
        }
      } else {
        let msg = "Ошибка загрузки в Cloudinary";
        try {
          const err = JSON.parse(xhr.responseText);
          msg = (err.error && err.error.message) || msg;
        } catch (_) {}
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error("Сеть недоступна"));
    xhr.onabort = () => reject(new Error("Загрузка отменена"));
    xhr.send(formData);
  });
}

// ---------- Получить id из URL ----------
const params = new URLSearchParams(window.location.search);
marathonId = params.get("id");
if (!marathonId) {
  document.querySelector(".marathon-detail").innerHTML =
    '<p class="marathon-error">Марафон не найден</p>';
  throw new Error("No marathon id");
}

// ---------- Загрузить данные марафона и отрисовать ----------
async function loadMarathon() {
  try {
    const data = await getMarathon(marathonId);
    marathonData = data;
    if (!data) {
      if (!reorderingFilms) {
        setMarathonView("message", "Марафон не найден.");
      }
      return;
    }
    if (!reorderingFilms) {
      setMarathonView("content");
      renderMarathon(data);
    }
  } catch (e) {
    console.error(e);
    if (!reorderingFilms) {
      setMarathonView("message", "Не удалось загрузить марафон.");
    }
  }
}

let filmSortable = null;
let reorderingFilms = false;

function trackMarathonDragScroll() {
  const listeners = new AbortController();
  let pointerY;
  let frame = 0;

  function scrollAtEdge() {
    frame = 0;
    const height = window.innerHeight;
    const edge = Math.min(108, height / 4);
    const pressure = pointerY < edge
      ? (pointerY - edge) / edge
      : Math.max(0, (pointerY - (height - edge)) / edge);
    const step = Math.round(Math.max(-1, Math.min(1, pressure)) * 14);
    if (!step) return;

    const previous = window.scrollY;
    window.scrollBy(0, step);
    if (window.scrollY !== previous) frame = requestAnimationFrame(scrollAtEdge);
  }

  function trackPointer(event) {
    pointerY = (event.touches?.[0] || event).clientY;
    if (!frame) frame = requestAnimationFrame(scrollAtEdge);
  }

  const options = { capture: true, passive: true, signal: listeners.signal };
  document.addEventListener(window.PointerEvent ? "pointermove" : "mousemove", trackPointer, options);
  document.addEventListener("touchmove", trackPointer, options);
  return () => {
    listeners.abort();
    cancelAnimationFrame(frame);
  };
}

// ---------- Отрисовка марафона ----------
function renderMarathon(data) {
  filmSortable?.destroy();
  filmSortable = null;
  const coverContainer = document.getElementById("marathon-cover");
  if (coverContainer) {
    if (data.coverUrl) {
      coverContainer.innerHTML = `
        <div class="marathon-cover-bg" style="background-image: url('${data.coverUrl}');"></div>
        <img src="${data.coverUrl}" alt="Обложка марафона" class="marathon-cover-img">
      `;
    } else {
      coverContainer.innerHTML = "";
    }
  }

  document.getElementById("marathon-title").textContent = data.name;
  document.getElementById("marathon-desc").textContent = data.description || "";

  // Кнопки «Редактировать» и «Удалить» — только создателю
  const user = firebase.auth().currentUser;
  const isCreator = user && data.createdBy === user.uid;
  const editBtn = document.getElementById("edit-marathon");
  const delBtn = document.getElementById("delete-marathon");
  if (editBtn) editBtn.style.display = isCreator ? "inline-flex" : "none";
  if (delBtn) delBtn.style.display = isCreator ? "inline-flex" : "none";

  const container = document.getElementById("marathon-films");
  const filmIds = getMarathonFilmIds(data.films || {});
  const visibleFilmIds = filmIds.filter((id) => allFilms.some((film) => String(film.id) === id));
  const canSort = canEditMarathonFilms(data, user) && visibleFilmIds.length > 1 && window.Sortable;
  renderMarathonMembers(data.members || {});
  renderMarathonProgress(getMarathonWatchProgress(data.films, user?.uid));
  if (filmIds.length === 0) {
    container.innerHTML =
      '<p class="marathon-empty">В этом марафоне пока нет фильмов</p>';
    return;
  }


  let html = "";
  filmIds.forEach((filmId) => {
    const filmData = data.films[filmId];
    const filmInfo = allFilms ? allFilms.find((f) => f.id == filmId) : null;
    if (!filmInfo) return;

    const isWatched =
      user && filmData.watchedBy && filmData.watchedBy[user.uid] === true;

    html += `
      <div class="marathon-film-card" data-film-id="${filmId}">
        <div class="marathon-film-poster">
          ${canSort ? '<button type="button" class="marathon-drag-handle" aria-label="Перетащить фильм" title="Перетащить фильм"><i class="fas fa-grip-vertical" aria-hidden="true"></i></button>' : ""}
          ${
            filmInfo.poster
              ? `<img src="${filmInfo.poster}" alt="${escapeHtml(filmInfo.title)}">`
              : '<div class="poster-placeholder"><i class="fas fa-film"></i></div>'
          }
          <button type="button" class="remove-film-btn" data-film-id="${filmId}" title="Удалить фильм из марафона" aria-label="Удалить фильм из марафона">
            <i class="fas fa-times" aria-hidden="true"></i>
          </button>
        </div>
        <div class="marathon-film-body">
          <h3>${escapeHtml(filmInfo.title)}</h3>
          <div class="marathon-film-year">${escapeHtml(String(filmInfo.year || "Год неизвестен"))}</div>
          ${
            filmInfo.director
              ? `<div class="marathon-film-director"><i class="fas fa-video"></i> ${escapeHtml(filmInfo.director)}</div>`
              : ""
          }
          <div class="marathon-film-genres">
            ${filmInfo.genres
              .slice(0, 3)
              .map(
                (g) =>
                  `<span class="film-genre">${escapeHtml(g)}</span>`,
              )
              .join("")}
          </div>
          <div class="marathon-film-added">
            Добавил: ${escapeHtml(
              filmData.addedBy
                ? getUserDisplayInfo(
                    filmData.addedBy,
                    (data.members || {})[filmData.addedBy],
                  ).name
                : "—",
            )}
          </div>
          ${renderWatchersAvatars(filmData, data.members || {})}  
          <button type="button" class="watched-btn theme-button"
            data-film-id="${filmId}" data-watched="${Boolean(isWatched)}"
            aria-pressed="${Boolean(isWatched)}">
            <span class="watched-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" focusable="false">
                <path class="watched-eye" d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/>
                <circle class="watched-pupil" cx="12" cy="12" r="2.5"/>
              </svg>
            </span>
            <span>${isWatched ? "Просмотрено" : "Отметить просмотренным"}</span>
          </button>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;

  if (canSort) {
    let stopDragScroll;
    filmSortable = window.Sortable.create(container, {
      draggable: ".marathon-film-card",
      handle: ".marathon-drag-handle",
      dataIdAttr: "data-film-id",
      animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150,
      forceFallback: true,
      fallbackTolerance: 4,
      fallbackClass: "marathon-sort-preview",
      ghostClass: "marathon-sort-target",
      scroll: false,
      onStart() {
        reorderingFilms = true;
        container.classList.add("is-reordering");
        stopDragScroll = trackMarathonDragScroll();
      },
      async onEnd(event) {
        stopDragScroll?.();
        container.classList.remove("is-reordering");
        filmSortable.option("disabled", true);
        try {
          if (event.oldDraggableIndex === event.newDraggableIndex) return;
          const revision = data.filmsRevision || 0;
          if (!canEditMarathonFilms(marathonData, firebase.auth().currentUser) ||
              (marathonData.filmsRevision || 0) !== revision) {
            throw new Error("Список изменился");
          }
          const reordered = filmSortable.toArray();
          const visible = new Set(visibleFilmIds);
          let index = 0;
          const orderedIds = filmIds.map((id) =>
            visible.has(id) ? reordered[index++] : id,
          );
          await saveMarathonFilmOrder(marathonId, revision, orderedIds);
        } catch (error) {
          console.error("Ошибка сохранения порядка:", error);
          alert("Порядок не сохранён. Список мог измениться. Повторите действие после обновления.");
        } finally {
          reorderingFilms = false;
          await loadMarathon();
        }
      },
    });
  }

  document.querySelectorAll(".watched-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const filmId = Number(btn.dataset.filmId);
      try {
        await toggleWatched(marathonId, filmId);
        await loadMarathon();
      } catch (err) {
        alert("Ошибка: " + err.message);
      }
    });
  });

  document.querySelectorAll(".remove-film-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const filmId = Number(btn.dataset.filmId);
      if (!confirm("Удалить фильм из марафона?")) return;
      try {
        await removeFilmFromMarathon(marathonId, filmId);
        await loadMarathon();
      } catch (err) {
        alert("Ошибка: " + err.message);
      }
    });
  });

  // Клик по карточке → страница фильма
  container.querySelectorAll(".marathon-film-card").forEach((card) => {
    card.style.cursor = "pointer";
    card.addEventListener("click", (e) => {
      // Игнорируем клики по внутренним кнопкам
      if (e.target.closest(".remove-film-btn")) return;
      if (e.target.closest(".watched-btn")) return;
      if (e.target.closest(".marathon-drag-handle")) return;

      const filmId = card.dataset.filmId;
      if (filmId) window.location.href = `film.html?id=${filmId}`;
    });
  });
}

// ---------- Автокомплит ----------
const filmSearchInput = document.getElementById("film-search");
const suggestionsContainer = document.getElementById("marathon-suggestions");

filmSearchInput.addEventListener("input", function () {
  const query = this.value.trim().toLowerCase();
  if (!query || !marathonData) {
    suggestionsContainer.style.display = "none";
    return;
  }
  if (!allFilms || allFilms.length === 0) {
    suggestionsContainer.innerHTML =
      '<div class="marathon-suggestion-message">Загрузка фильмов...</div>';
    suggestionsContainer.style.display = "block";
    return;
  }
  const existingIds = Object.keys(marathonData.films || {}).map(Number);
  const matches = allFilms.filter(
    (f) => matchesSearch(f, query) && !existingIds.includes(f.id),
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

  document
    .querySelectorAll("#marathon-suggestions .suggestion-item")
    .forEach((el) => {
      el.addEventListener("click", function () {
        const id = Number(this.dataset.id);
        const film = allFilms.find((f) => f.id === id);
        if (film && !existingIds.includes(id)) {
          addFilmToMarathon(marathonId, id)
            .then(() => {
              loadMarathon();
              filmSearchInput.value = "";
              suggestionsContainer.style.display = "none";
              suggestionsContainer.innerHTML = "";
            })
            .catch((err) => alert("Ошибка: " + err.message));
        }
      });
    });
});

filmSearchInput.addEventListener("blur", function () {
  setTimeout(() => {
    suggestionsContainer.style.display = "none";
  }, 200);
});

filmSearchInput.addEventListener("keypress", function (e) {
  if (e.key === "Enter") {
    const firstSuggestion = document.querySelector(
      "#marathon-suggestions .suggestion-item",
    );
    if (firstSuggestion) {
      firstSuggestion.click();
    }
  }
});

document.getElementById("add-film-btn").addEventListener("click", function () {
  const query = filmSearchInput.value.trim();

  // Сначала проверяем пустое поле — не трогаем Firebase вообще
  if (!query) {
    alert("Сначала введите название фильма");
    return;
  }

  if (!allFilms || allFilms.length === 0) {
    alert("Фильмы ещё загружаются, подождите");
    return;
  }

  // Только если есть текст — пытаемся кликнуть по первой подсказке
  const firstSuggestion = document.querySelector(
    "#marathon-suggestions .suggestion-item",
  );
  if (firstSuggestion) {
    firstSuggestion.click();
    return;
  }

  // Если подсказки нет — ищем сами
  const found = allFilms.find((f) => matchesSearch(f, query));
  if (!found) {
    alert("Фильм не найден");
    return;
  }
  const existingIds = Object.keys(marathonData?.films || {}).map(Number);
  if (existingIds.includes(found.id)) {
    alert("Фильм уже в марафоне");
    return;
  }
  addFilmToMarathon(marathonId, found.id)
    .then(() => {
      loadMarathon();
      filmSearchInput.value = "";
    })
    .catch((err) => alert("Ошибка: " + err.message));
});

// ---------- Удаление марафона ----------
document
  .getElementById("delete-marathon")
  .addEventListener("click", async () => {
    if (!confirm("Удалить марафон безвозвратно?")) return;
    try {
      await deleteMarathon(marathonId);
      alert("Марафон удалён");
      window.location.href = "marathons.html";
    } catch (err) {
      alert("Ошибка: " + err.message);
    }
  });

function renderMarathonProgress({ watched, total, percent }) {
  document.getElementById("marathon-progress").innerHTML = `
    <div class="marathon-progress-wrap">
      <div class="marathon-progress-text">
        <span>Просмотрено ${watched} из ${total}</span>
        <span class="marathon-progress-percent">${percent}%</span>
      </div>
      <div class="marathon-progress-bar" aria-hidden="true" style="--marathon-progress: ${percent}%">
        <div class="marathon-progress-fill"></div>
      </div>
    </div>
  `;
}

function setMarathonView(view, message = "") {
  document.getElementById("marathon-loading").hidden = view !== "loading";
  for (const id of ["marathon-overview", "marathon-toolbar", "marathon-films"]) {
    document.getElementById(id).hidden = view !== "content";
  }
  const status = document.getElementById("marathon-load-status");
  status.hidden = view !== "message";
  status.textContent = message;
}

// ---------- Инициализация ----------
async function init() {
  // Загружаем фильмы из Firebase (с фолбэком на films.json)
  if (!allFilms || allFilms.length === 0) {
    try {
      allFilms = await loadAllFilmsFromFirebase();
      filteredFilms = [...allFilms];

      // Фоновое обогащение TMDB-данными (не блокирует UI)
      enrichFilmsProgressively(allFilms, (updated) => {
        allFilms = updated;
      }).then((final) => {
        allFilms = final;
        window.dispatchEvent(new CustomEvent("films-enriched"));
      });
    } catch (e) {
      console.error("Не удалось загрузить фильмы:", e);
    }
  }

  observeSignedInQuery(firebase.database().ref(`marathons/${marathonId}`), {
    onSession(user) {
      marathonData = null;
      if (user) setMarathonView("loading");
      else setMarathonView("message", "Войдите, чтобы открыть марафон.");
    },
    onValue(snapshot) {
      marathonData = snapshot.val();
      if (reorderingFilms) return;
      if (!marathonData) {
        setMarathonView("message", "Марафон не найден.");
        return;
      }
      setMarathonView("content");
      renderMarathon(marathonData);
    },
    onError(error) {
      console.error(error);
      marathonData = null;
      setMarathonView("message", "Не удалось загрузить марафон.");
    },
  });
}

// ---------- Состояние модалки редактирования ----------
let pendingCover = null;
let coverPreviewUrl = "";
let currentCoverUrl = "";
let savingMarathon = false;

function openEditMarathonModal() {
  if (!marathonData) return;
  const modal = document.getElementById("edit-marathon-modal");
  if (!modal) return;

  pendingCover = null;
  currentCoverUrl = marathonData.coverUrl || "";

  document.getElementById("edit-marathon-name").value = marathonData.name || "";
  document.getElementById("edit-marathon-desc").value =
    marathonData.description || "";
  document.getElementById("edit-marathon-error").textContent = "";
  document.getElementById("edit-marathon-cover-file").value = "";
  document.getElementById("edit-marathon-cover-progress").style.display =
    "none";
  document.getElementById("edit-marathon-cover-fill").style.width = "0%";
  document.getElementById("edit-marathon-cover-percent").textContent = "0%";

  updateCoverUI();

  modal.style.display = "flex";
  setTimeout(() => {
    document.getElementById("edit-marathon-name").focus();
  }, 50);
}

// Обновление превью и подписей обложки
function updateCoverUI() {
  const filenameEl = document.getElementById("edit-marathon-cover-filename");
  const previewEl = document.getElementById("edit-marathon-cover-preview");
  const removeBtn = document.getElementById("edit-marathon-cover-remove");
  if (!filenameEl || !previewEl || !removeBtn) return;

  const hasCover = !!currentCoverUrl || !!pendingCover;
  removeBtn.style.display = hasCover ? "inline-flex" : "none";
  document.getElementById("edit-marathon-cover-crop").hidden = !hasCover;

  if (pendingCover) {
    filenameEl.textContent = pendingCover.name;
  } else if (currentCoverUrl) {
    filenameEl.textContent = "Текущая обложка";
  } else {
    filenameEl.textContent = "Файл не выбран";
  }

  previewEl.replaceChildren();
  if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
  coverPreviewUrl = pendingCover ? URL.createObjectURL(pendingCover.file) : "";

  if (hasCover) {
    const image = new Image();
    image.alt = pendingCover ? "Предпросмотр новой обложки" : "Текущая обложка";
    image.src = coverPreviewUrl || currentCoverUrl;
    previewEl.append(image);
  }
}

function closeEditMarathonModal() {
  const modal = document.getElementById("edit-marathon-modal");
  if (modal) modal.style.display = "none";
  pendingCover = null;
  currentCoverUrl = "";
  updateCoverUI();
}

async function saveEditMarathon() {
  if (savingMarathon || coverEditor.open) return;
  const nameInput = document.getElementById("edit-marathon-name");
  const descInput = document.getElementById("edit-marathon-desc");
  const errorEl = document.getElementById("edit-marathon-error");
  const saveBtn = document.getElementById("edit-marathon-save");
  const progressEl = document.getElementById("edit-marathon-cover-progress");
  const fillEl = document.getElementById("edit-marathon-cover-fill");
  const percentEl = document.getElementById("edit-marathon-cover-percent");

  const name = nameInput.value.trim();
  const description = descInput.value.trim();

  if (!name) {
    errorEl.textContent = "Название не может быть пустым";
    return;
  }
  if (name.length > 200) {
    errorEl.textContent = "Название слишком длинное (макс. 200 символов)";
    return;
  }

  const lockedControls = [
    nameInput, descInput, saveBtn, ...[
      "edit-marathon-cancel", "edit-marathon-cover-btn", "edit-marathon-cover-crop",
      "edit-marathon-cover-remove",
    ].map((id) => document.getElementById(id)),
  ];
  savingMarathon = true;
  lockedControls.forEach((control) => { control.disabled = true; });
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Сохранение...';
  errorEl.textContent = "";

  try {
    let coverUrl = currentCoverUrl;

    if (pendingCover) {
      progressEl.style.display = "flex";
      fillEl.style.width = "0%";
      percentEl.textContent = "0%";

      coverUrl = await uploadMarathonCover(
        marathonId,
        pendingCover,
        (progress) => {
          fillEl.style.width = progress + "%";
          percentEl.textContent = Math.round(progress) + "%";
        },
      );
    }

    await updateMarathonMeta(marathonId, { name, description, coverUrl });
    closeEditMarathonModal();
    await loadMarathon();
  } catch (e) {
    console.error(e);
    errorEl.textContent = e.message;
    progressEl.style.display = "none";
  } finally {
    savingMarathon = false;
    lockedControls.forEach((control) => { control.disabled = false; });
    saveBtn.innerHTML = '<i class="fas fa-save"></i> Сохранить';
  }
}

document
  .getElementById("edit-marathon")
  ?.addEventListener("click", openEditMarathonModal);
document
  .getElementById("edit-marathon-cancel")
  ?.addEventListener("click", closeEditMarathonModal);
document
  .getElementById("edit-marathon-save")
  ?.addEventListener("click", saveEditMarathon);

// Закрытие модалки по клику на фон
document
  .getElementById("edit-marathon-modal")
  ?.addEventListener("click", (e) => {
    if (!savingMarathon && e.target.id === "edit-marathon-modal") closeEditMarathonModal();
  });

// --- Кнопка «Загрузить файл» ---
document
  .getElementById("edit-marathon-cover-btn")
  ?.addEventListener("click", () => {
    document.getElementById("edit-marathon-cover-file")?.click();
  });

// --- Обработчик выбора файла ---
document
  .getElementById("edit-marathon-cover-file")
  ?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const errorEl = document.getElementById("edit-marathon-error");
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      errorEl.textContent = "Файл должен быть изображением";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      errorEl.textContent = "Файл слишком большой (макс. 10 МБ)";
      return;
    }

    errorEl.textContent = "";
    openCoverEditor({ file, name: file.name, allowOriginal: true });
  });

document.getElementById("edit-marathon-cover-crop").addEventListener("click", () => {
  document.getElementById("edit-marathon-error").textContent = "";
  if (pendingCover) {
    openCoverEditor(pendingCover);
  } else if (currentCoverUrl) {
    openCoverEditor({ remoteUrl: currentCoverUrl, name: "Текущая обложка" });
  }
});

// --- Кнопка «Удалить обложку» ---
document
  .getElementById("edit-marathon-cover-remove")
  ?.addEventListener("click", () => {
    if (!confirm("Удалить обложку?")) return;
    pendingCover = null;
    currentCoverUrl = "";
    document.getElementById("edit-marathon-cover-file").value = "";
    updateCoverUI();
  });

const coverEditor = document.getElementById("cover-editor");
const coverEditorImage = document.getElementById("cover-editor-image");
const coverEditorPreview = document.getElementById("cover-editor-preview");
const coverEditorError = document.getElementById("cover-editor-error");
const coverEditorOriginal = document.getElementById("cover-editor-original");
const coverEditorApply = document.getElementById("cover-editor-apply");
const coverTransformButtons = coverEditor.querySelectorAll("[data-zoom], [data-rotate]");
let coverEdit = null;

function enableCoverTransforms(enabled) {
  coverEditorApply.disabled = !enabled;
  coverTransformButtons.forEach((button) => { button.disabled = !enabled; });
}

function closeCoverEditor() {
  const edit = coverEdit;
  coverEdit = null;
  edit.controller.abort();
  edit.cropper?.destroy();
  coverEditorImage.removeAttribute("src");
  coverEditorPreview.replaceChildren();
  if (edit.objectUrl) URL.revokeObjectURL(edit.objectUrl);
  coverEditor.close();
}

async function openCoverEditor({ file, name, remoteUrl, allowOriginal = false }) {
  const edit = { file, name, controller: new AbortController() };
  coverEdit = edit;
  coverEditorError.textContent = remoteUrl ? "Загрузка текущей обложки…" : "";
  coverEditorOriginal.hidden = !allowOriginal;
  coverEditorOriginal.disabled = true;
  enableCoverTransforms(false);
  coverEditor.showModal();

  try {
    if (remoteUrl) {
      const response = await fetch(remoteUrl, {
        signal: edit.controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error("Cover request failed");
      edit.file = await response.blob();
    }
    if (coverEdit !== edit) return;
    edit.objectUrl = URL.createObjectURL(edit.file);
    coverEditorImage.src = edit.objectUrl;
    await coverEditorImage.decode();
  } catch {
    if (coverEdit === edit) {
      coverEditorError.textContent = remoteUrl
        ? "Не удалось открыть текущую обложку для кадрирования. Можно выбрать файл с устройства."
        : "Не удалось открыть изображение.";
    }
    return;
  }
  if (coverEdit !== edit) return;

  coverEditorError.textContent = "";
  coverEditorOriginal.disabled = !allowOriginal;
  try {
    if (!window.Cropper) throw new Error("Cropper.js unavailable");
    edit.cropper = new window.Cropper(coverEditorImage, {
      aspectRatio: 2 / 3,
      viewMode: 1,
      dragMode: "move",
      cropBoxMovable: false,
      cropBoxResizable: false,
      toggleDragModeOnDblclick: false,
      minContainerWidth: 0,
      minContainerHeight: 0,
      preview: coverEditorPreview,
      ready() {
        if (coverEdit === edit) enableCoverTransforms(true);
      },
    });
  } catch {
    coverEditorError.textContent = allowOriginal
      ? "Кадрирование недоступно. Можно использовать изображение целиком."
      : "Кадрирование недоступно.";
  }
}

coverEditor.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeCoverEditor();
});
document.getElementById("cover-editor-cancel").addEventListener("click", closeCoverEditor);

coverTransformButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const { zoom, rotate } = button.dataset;
    if (zoom) coverEdit.cropper.zoom(Number(zoom));
    else coverEdit.cropper.rotate(Number(rotate));
  });
});

coverEditorOriginal.addEventListener("click", () => {
  const { file } = coverEdit;
  pendingCover = { file, name: file.name, cropped: false };
  updateCoverUI();
  closeCoverEditor();
});

coverEditorApply.addEventListener("click", async () => {
  const edit = coverEdit;
  coverEditorApply.disabled = true;
  coverEditorError.textContent = "";
  try {
    const canvas = edit.cropper.getCroppedCanvas({ width: 800, height: 1200 });
    const file = await encodeCover(canvas);
    if (coverEdit !== edit) return;
    pendingCover = { file, name: edit.name, cropped: true };
    updateCoverUI();
    closeCoverEditor();
  } catch {
    if (coverEdit !== edit) return;
    coverEditorError.textContent = "Не удалось подготовить кадр";
    coverEditorApply.disabled = false;
  }
});

init();

// ---------- Список участников в шапке ----------
function renderMarathonMembers(membersObj) {
  const el = document.getElementById("marathon-members");
  if (!el) return;

  const uids = Object.keys(membersObj || {});
  if (uids.length === 0) {
    el.innerHTML = "";
    el.style.display = "none";
    return;
  }
  el.style.display = "flex";

  const MAX_SHOWN = 6;
  const shown = uids.slice(0, MAX_SHOWN);
  const rest = uids.length - shown.length;

  const avatarsHtml = shown
    .map((uid) => {
      const info = getUserDisplayInfo(uid, membersObj[uid]);
      return `<div class="marathon-member-avatar" title="${escapeHtml(info.name)}">${escapeHtml(info.initials)}</div>`;
    })
    .join("");

  const moreHtml =
    rest > 0
      ? `<div class="marathon-member-avatar more" title="ещё ${rest}">+${rest}</div>`
      : "";

  el.innerHTML = `
    <span class="marathon-members-label">
      <i class="fas fa-users"></i> Участники (${uids.length}):
    </span>
    <div class="marathon-members-avatars">
      ${avatarsHtml}${moreHtml}
    </div>
  `;
}

// ---------- Аватарки «кто посмотрел» на карточке фильма ----------
function renderWatchersAvatars(filmData, membersObj) {
  const watchedBy = filmData.watchedBy || {};
  const watchedUids = Object.keys(watchedBy).filter(
    (uid) => watchedBy[uid] === true,
  );
  if (watchedUids.length === 0) return "";

  const MAX_SHOWN = 4;
  const shown = watchedUids.slice(0, MAX_SHOWN);
  const rest = watchedUids.length - shown.length;

  const avatarsHtml = shown
    .map((uid) => {
      const info = getUserDisplayInfo(uid, membersObj[uid]);
      return `<div class="marathon-watcher-avatar" title="${escapeHtml(info.name)}">${escapeHtml(info.initials)}</div>`;
    })
    .join("");

  const moreHtml =
    rest > 0
      ? `<div class="marathon-watcher-avatar more" title="ещё ${rest}">+${rest}</div>`
      : "";

  return `
    <div class="marathon-watchers-row">
      <span class="marathon-watchers-label">Посмотрели:</span>
      <div class="marathon-watchers-avatars">
        ${avatarsHtml}${moreHtml}
      </div>
    </div>
  `;
}
