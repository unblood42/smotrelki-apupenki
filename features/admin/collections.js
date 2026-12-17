// Порядок смешанный. Числа обозначают фильмы, строковые ключи — сериалы и сезоны.
const collectionForm = document.getElementById("admin-collection-form");
const collectionFields = document.getElementById("admin-collection-fields");
const collectionName = document.getElementById("admin-collection-name");
const collectionType = document.getElementById("admin-collection-type");
const collectionDescription = document.getElementById("admin-collection-description");
const collectionShowOnHome = document.getElementById("admin-collection-show-on-home");
const collectionSearch = document.getElementById("admin-collection-search");
const collectionFilmList = document.getElementById("admin-collection-films");
const collectionCount = document.getElementById("admin-collection-count");
const newCollectionButton = document.getElementById("admin-collection-new");
const collectionsStatus = document.getElementById("admin-collections-status");
let collectionFilms = [];
let collectionShows = [];
let editingCollectionId = null;
let draftCollectionId = null;
let selectedCollectionFilms = [];
let standaloneCollectionFilms = new Map();
let collectionsReady = false;
let collectionFilmsReady = false;
let savingCollection = false;
let collectionSortable;
const collectionIcon = setupCollectionImagePicker("icon", 2);
const collectionCover = setupCollectionImagePicker("cover", 5);

function setupCollectionImagePicker(kind, maxMegabytes) {
  const input = document.getElementById(`admin-collection-${kind}`);
  const preview = document.getElementById(`admin-collection-${kind}-preview`);
  const image = document.getElementById(`admin-collection-${kind}-image`);
  let saved = "";
  let uploaded = "";
  let objectUrl = "";

  function updatePreview(file) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = file ? URL.createObjectURL(file) : "";
    const url = objectUrl || saved;
    preview.hidden = !url;
    if (url) image.src = url;
    else image.removeAttribute("src");
  }

  function reset(url) {
    input.value = "";
    saved = collectionImageUrl(url);
    uploaded = "";
    updatePreview();
  }

  input.addEventListener("change", () => {
    uploaded = "";
    const file = input.files[0];
    if (file && (!["image/png", "image/webp", "image/jpeg"].includes(file.type) ||
        file.size > maxMegabytes * 1024 * 1024)) {
      input.value = "";
      updatePreview();
      collectionsStatus.textContent = `Выберите изображение PNG, WebP или JPG до ${maxMegabytes} МБ.`;
      return;
    }
    collectionsStatus.textContent = "";
    updatePreview(file);
  });
  document.getElementById(`admin-collection-${kind}-remove`).addEventListener("click", () => reset(""));

  return {
    reset,
    async urlForSave(collectionId) {
      const file = input.files[0];
      if (file && !uploaded) {
        collectionsStatus.textContent = "Загружаю изображение…";
        uploaded = await uploadCollectionImage(file, collectionId);
      }
      return uploaded || saved || null;
    },
  };
}

async function uploadCollectionImage(file, collectionId) {
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  form.append("folder", `collections/${collectionId}`);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: "POST",
    body: form,
  });
  if (!response.ok) throw new Error("Не удалось загрузить изображение.");
  const url = collectionImageUrl((await response.json()).secure_url);
  if (!url || url.length > 500) throw new Error("Сервис вернул недопустимый адрес изображения.");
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
      handle.title = "Перетащить карточку";
      handle.setAttribute("aria-hidden", "true");
      handle.textContent = "⠿";
      row.append(handle);
    }
    const title = document.createElement("span");
    title.className = "admin-collection-order-title";
    title.textContent = `${film.title} (${film.year || "—"})`;
    row.append(title);
    const standalone = document.createElement("label");
    standalone.className = "admin-collection-standalone";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = standaloneCollectionFilms.get(id) ?? true;
    checkbox.setAttribute("aria-label", `Показывать отдельно: ${film.title}`);
    checkbox.addEventListener("change", () => standaloneCollectionFilms.set(id, checkbox.checked));
    standalone.append(checkbox, "Отдельно");
    row.append(standalone);
    for (const [offset, label, arrow] of [[-1, "Выше", "↑"], [1, "Ниже", "↓"]]) {
      const target = index + offset;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "theme-button theme-button--glass";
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
        selectedCollectionFilms = collectionSortable.toArray().map(id => id.includes(":") ? id : Number(id));
        queueMicrotask(renderAdminCollectionOrder);
      },
    });
  }
}

function renderAdminCollectionFilms(films = collectionFilms) {
  if (films !== collectionFilms) films = [...films, ...collectionShows];
  collectionFilms = films;
  const availableIds = new Set(films.map((film) => film.id));
  selectedCollectionFilms = selectedCollectionFilms.filter((id) => availableIds.has(id));
  collectionFilmsReady = true;
  collectionFilmList.replaceChildren();
  for (const film of films) {
    const id = film.id;
    const selected = selectedCollectionFilms.includes(id) ||
      (film.season && selectedCollectionFilms.includes("series:" + film.ref.id));
    if (!selected && !matchesSearch(film, collectionSearch.value)) continue;
    const label = document.createElement("label");
    label.className = "admin-collection-film";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const index = collectionFilmList.childElementCount;
    checkbox.checked = Boolean(selected);
    checkbox.addEventListener("change", () => {
      selectedCollectionFilms = changeCollectionItems(selectedCollectionFilms, standaloneCollectionFilms,
        id, checkbox.checked, [...availableIds]);
      renderAdminCollectionFilms();
      collectionFilmList.querySelectorAll("input")[index]?.focus({ preventScroll: true });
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
    empty.textContent = "Совпадений нет.";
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
  collectionDescription.value = collection.description || "";
  collectionShowOnHome.checked = collectionShowsOnHome(collection);
  collectionIcon.reset(collection.iconUrl);
  collectionCover.reset(collection.coverUrl);
  collectionSearch.value = "";
  const { order, flags } = collectionItems(collection);
  selectedCollectionFilms = orderCollectionFilms(collectionFilms, order).map((film) => film.id);
  standaloneCollectionFilms = new Map(Object.entries(flags)
    .map(([id, value]) => [id.includes(":") ? id : Number(id), value]));
  document.getElementById("admin-collection-legend").textContent =
    id ? "Редактирование коллекции" : "Новая коллекция";
  newCollectionButton.hidden = !id;
  if (collectionFilmsReady) renderAdminCollectionFilms();
}

async function loadAdminCollections() {
  const list = document.getElementById("admin-collections-list");
  try {
    const db = firebase.database();
    const [snapshot, cards] = await Promise.all([db.ref("collections").once("value"), collectionSeriesCards(db)]);
    collectionShows = cards.map(card => ({
      ...card, originalTitle: card.series.originalTitle,
      title: card.title + " · " + seriesCardFacts(card).label,
    }));
    if (collectionFilmsReady) renderAdminCollectionFilms(collectionFilms.filter(item => !item.series));
    list.replaceChildren();
    snapshot.forEach((entry) => {
      const collection = entry.val();
      const row = document.createElement("div");
      row.className = "admin-row admin-collection-row";
      const info = document.createElement("div");
      info.className = "admin-row-info";
      const link = document.createElement("a");
      link.className = "admin-row-title text-link";
      link.href = `collection.html?id=${encodeURIComponent(entry.key)}`;
      const iconUrl = collectionImageUrl(collection.iconUrl);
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
      const typeLabel = collection.type === "franchise" ? "Франшиза" : "Тематическая подборка";
      type.textContent = collectionShowsOnHome(collection) ? `${typeLabel} · На главной` : typeLabel;
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "theme-button theme-button--glass";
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
for (const [id, value] of [["admin-collection-show-all", true], ["admin-collection-hide-all", false]]) {
  document.getElementById(id).addEventListener("click", () => {
    standaloneCollectionFilms = new Map(selectedCollectionFilms.map((filmId) => [filmId, value]));
    renderAdminCollectionOrder();
  });
}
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
  const items = serializeCollectionItems(selectedCollectionFilms, standaloneCollectionFilms);
  const type = collectionType.value;
  const description = collectionDescription.value.trim();
  const showOnHome = collectionShowOnHome.checked;
  const ref = firebase.database().ref("collections");
  const entry = ref.child(editingCollectionId || (draftCollectionId ??= ref.push().key));
  savingCollection = true;
  collectionFields.disabled = true;
  collectionSortable?.option("disabled", true);
  try {
    let iconUrl, coverUrl;
    try {
      iconUrl = await collectionIcon.urlForSave(entry.key);
      coverUrl = await collectionCover.urlForSave(entry.key);
    } catch {
      collectionsStatus.textContent = "Не удалось загрузить изображение. Попробуйте сохранить ещё раз.";
      return;
    }
    collectionsStatus.textContent = "Сохранение…";
    const record = { name, type, description: description || null, showOnHome, iconUrl, coverUrl, ...items };
    await entry.set(record);
    collectionsStatus.textContent = "Коллекция сохранена.";
    editAdminCollection(entry.key, record);
    await loadAdminCollections();
  } catch {
    collectionsStatus.textContent = "Не удалось сохранить коллекцию. Обновите каталог и повторите попытку.";
  } finally {
    savingCollection = false;
    collectionSortable?.option("disabled", false);
    collectionFields.disabled = !collectionsReady || !collectionFilmsReady;
  }
});
