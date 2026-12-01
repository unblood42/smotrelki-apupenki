// Коллекции используют фильмы из Firebase, доступные в списке админки.
const collectionForm = document.getElementById("admin-collection-form");
const collectionFields = document.getElementById("admin-collection-fields");
const collectionName = document.getElementById("admin-collection-name");
const collectionType = document.getElementById("admin-collection-type");
const collectionIcon = document.getElementById("admin-collection-icon");
const collectionIconPreview = document.getElementById("admin-collection-icon-preview");
const collectionIconImage = document.getElementById("admin-collection-icon-image");
const collectionSearch = document.getElementById("admin-collection-search");
const collectionFilmList = document.getElementById("admin-collection-films");
const collectionCount = document.getElementById("admin-collection-count");
const newCollectionButton = document.getElementById("admin-collection-new");
const collectionsStatus = document.getElementById("admin-collections-status");
let collectionFilms = [];
let editingCollectionId = null;
let draftCollectionId = null;
let selectedCollectionFilms = [];
let collectionsReady = false;
let collectionFilmsReady = false;
let savingCollection = false;
let savedIconUrl = "";
let uploadedIconUrl = "";
let iconPreviewUrl = "";
let collectionSortable;

function showCollectionIconPreview(url) {
  if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
  iconPreviewUrl = url.startsWith("blob:") ? url : "";
  collectionIconPreview.hidden = !url;
  if (url) collectionIconImage.src = url;
  else collectionIconImage.removeAttribute("src");
}

async function uploadCollectionIcon(file, collectionId) {
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  form.append("folder", `collections/${collectionId}`);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: "POST",
    body: form,
  });
  if (!response.ok) throw new Error("Не удалось загрузить иконку.");
  const url = collectionIconUrl((await response.json()).secure_url);
  if (!url || url.length > 500) throw new Error("Сервис вернул недопустимый адрес иконки.");
  return url;
}

function updateAdminCollectionCount() {
  collectionCount.value = `Выбрано ${selectedCollectionFilms.length}`;
}

function renderAdminCollectionOrder() {
  const section = document.getElementById("admin-collection-order");
  const list = document.getElementById("admin-collection-order-list");
  const filmsById = new Map(collectionFilms.map((film) => [film.id, film]));
  collectionSortable?.destroy();
  collectionSortable = null;
  section.hidden = selectedCollectionFilms.length === 0;
  list.replaceChildren();
  for (const [index, id] of selectedCollectionFilms.entries()) {
    const film = filmsById.get(id);
    const row = document.createElement("li");
    row.dataset.filmId = String(id);
    if (selectedCollectionFilms.length > 1 && window.Sortable) {
      const handle = document.createElement("span");
      handle.className = "admin-collection-drag-handle";
      handle.title = "Перетащить фильм";
      handle.setAttribute("aria-hidden", "true");
      handle.textContent = "⠿";
      row.append(handle);
    }
    const title = document.createElement("span");
    title.className = "admin-collection-order-title";
    title.textContent = `${film.title} (${film.year || "—"})`;
    row.append(title);
    for (const [offset, label, arrow] of [[-1, "Выше", "↑"], [1, "Ниже", "↓"]]) {
      const target = index + offset;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "theme-button";
      button.textContent = arrow;
      button.title = label;
      button.setAttribute("aria-label", `${label}: ${film.title}`);
      button.disabled = target < 0 || target >= selectedCollectionFilms.length;
      button.addEventListener("click", () => {
        selectedCollectionFilms.splice(index, 1);
        selectedCollectionFilms.splice(target, 0, id);
        renderAdminCollectionOrder();
        const buttons = list.children[target].querySelectorAll("button:not(:disabled)");
        const next = Array.from(buttons).find((candidate) => candidate.title === label) || buttons[0];
        next?.focus();
      });
      row.append(button);
    }
    list.append(row);
  }

  if (selectedCollectionFilms.length > 1 && window.Sortable) {
    collectionSortable = window.Sortable.create(list, {
      handle: ".admin-collection-drag-handle",
      dataIdAttr: "data-film-id",
      animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150,
      forceFallback: true,
      fallbackTolerance: 4,
      onEnd() {
        selectedCollectionFilms = collectionSortable.toArray().map(Number);
        queueMicrotask(renderAdminCollectionOrder);
      },
    });
  }
}

function renderAdminCollectionFilms(films = collectionFilms) {
  collectionFilms = films;
  const availableIds = new Set(films.map((film) => film.id));
  selectedCollectionFilms = selectedCollectionFilms.filter((id) => availableIds.has(id));
  collectionFilmsReady = true;
  collectionFilmList.replaceChildren();
  for (const film of films) {
    const id = film.id;
    const selected = selectedCollectionFilms.includes(id);
    if (!selected && !matchesSearch(film, collectionSearch.value)) continue;
    const label = document.createElement("label");
    label.className = "admin-collection-film";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedCollectionFilms.push(id);
      else selectedCollectionFilms = selectedCollectionFilms.filter((selectedId) => selectedId !== id);
      updateAdminCollectionCount();
      renderAdminCollectionOrder();
    });
    const title = document.createElement("span");
    title.textContent = film.title;
    const year = document.createElement("span");
    year.className = "admin-meta";
    year.textContent = film.year || "—";
    label.append(checkbox, title, year);
    collectionFilmList.append(label);
  }
  if (!collectionFilmList.childElementCount) {
    const empty = document.createElement("p");
    empty.className = "admin-muted admin-collection-empty";
    empty.textContent = "Фильмы не найдены.";
    collectionFilmList.append(empty);
  }
  updateAdminCollectionCount();
  renderAdminCollectionOrder();
  collectionFields.disabled = savingCollection || !collectionsReady;
}

function editAdminCollection(id = null, collection = {}) {
  editingCollectionId = id;
  draftCollectionId = null;
  collectionName.value = collection.name || "";
  collectionType.value = collection.type || "franchise";
  collectionIcon.value = "";
  savedIconUrl = collectionIconUrl(collection.iconUrl);
  uploadedIconUrl = "";
  showCollectionIconPreview(savedIconUrl);
  collectionSearch.value = "";
  selectedCollectionFilms = orderCollectionFilms(collectionFilms, collection.films).map((film) => film.id);
  document.getElementById("admin-collection-legend").textContent =
    id ? "Редактирование коллекции" : "Новая коллекция";
  newCollectionButton.hidden = !id;
  if (collectionFilmsReady) renderAdminCollectionFilms();
}

async function loadAdminCollections() {
  const list = document.getElementById("admin-collections-list");
  try {
    const snapshot = await firebase.database().ref("collections").once("value");
    list.replaceChildren();
    snapshot.forEach((entry) => {
      const collection = entry.val();
      const row = document.createElement("div");
      row.className = "admin-row admin-collection-row";
      const info = document.createElement("div");
      info.className = "admin-row-info";
      const link = document.createElement("a");
      link.className = "admin-row-title";
      link.href = `collection.html?id=${encodeURIComponent(entry.key)}`;
      const iconUrl = collectionIconUrl(collection.iconUrl);
      if (iconUrl) {
        const icon = document.createElement("img");
        icon.className = "collection-icon";
        icon.src = iconUrl;
        icon.alt = "";
        link.append(icon);
      }
      link.append(collection.name);
      const type = document.createElement("span");
      type.className = "admin-meta";
      type.textContent = collection.type === "franchise" ? "Франшиза" : "Тематическая подборка";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "theme-button";
      edit.textContent = "Редактировать";
      edit.setAttribute("aria-label", `Редактировать коллекцию «${collection.name}»`);
      edit.addEventListener("click", () => {
        if (savingCollection || !collectionFilmsReady) return;
        editAdminCollection(entry.key, collection);
        collectionName.focus();
      });
      info.append(link, type);
      row.append(info, edit);
      list.append(row);
    });
    if (!list.childElementCount) list.textContent = "Коллекций пока нет.";
    collectionsReady = true;
    collectionFields.disabled = savingCollection || !collectionFilmsReady;
  } catch {
    collectionsStatus.textContent = "Не удалось загрузить список коллекций.";
  }
}

collectionSearch.addEventListener("input", () => renderAdminCollectionFilms());
collectionIcon.addEventListener("change", () => {
  uploadedIconUrl = "";
  const file = collectionIcon.files[0];
  if (file && (!["image/png", "image/webp", "image/jpeg"].includes(file.type) || file.size > 2 * 1024 * 1024)) {
    collectionIcon.value = "";
    showCollectionIconPreview(savedIconUrl);
    collectionsStatus.textContent = "Выберите иконку PNG, WebP или JPG до 2 МБ.";
    return;
  }
  collectionsStatus.textContent = "";
  showCollectionIconPreview(file ? URL.createObjectURL(file) : savedIconUrl);
});
document.getElementById("admin-collection-icon-remove").addEventListener("click", () => {
  collectionIcon.value = "";
  savedIconUrl = "";
  uploadedIconUrl = "";
  showCollectionIconPreview("");
});
newCollectionButton.addEventListener("click", () => {
  editAdminCollection();
  collectionName.focus();
});

collectionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (collectionFields.disabled || firebase.auth().currentUser?.uid !== ADMIN_UID) return;
  const name = collectionName.value.trim();
  if (!name) {
    collectionsStatus.textContent = "Введите название коллекции.";
    collectionName.focus();
    return;
  }
  const films = Object.fromEntries(selectedCollectionFilms.map((id, index) => [id, index]));
  const type = collectionType.value;
  const file = collectionIcon.files[0];
  const ref = firebase.database().ref("collections");
  const entry = ref.child(editingCollectionId || (draftCollectionId ??= ref.push().key));
  savingCollection = true;
  collectionFields.disabled = true;
  collectionSortable?.option("disabled", true);
  try {
    if (file && !uploadedIconUrl) {
      collectionsStatus.textContent = "Загружаю иконку…";
      try {
        uploadedIconUrl = await uploadCollectionIcon(file, entry.key);
      } catch {
        collectionsStatus.textContent = "Не удалось загрузить иконку. Попробуйте сохранить ещё раз.";
        return;
      }
    }
    collectionsStatus.textContent = "Сохранение…";
    const record = { name, type, iconUrl: uploadedIconUrl || savedIconUrl || null, films };
    await entry.set(record);
    collectionsStatus.textContent = "Коллекция сохранена.";
    editAdminCollection(entry.key, record);
    await loadAdminCollections();
  } catch {
    collectionsStatus.textContent = "Не удалось сохранить коллекцию. Обновите список фильмов и повторите попытку.";
  } finally {
    savingCollection = false;
    collectionSortable?.option("disabled", false);
    collectionFields.disabled = !collectionsReady || !collectionFilmsReady;
  }
});
