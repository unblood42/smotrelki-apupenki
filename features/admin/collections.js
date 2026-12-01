// Коллекции используют фильмы из Firebase, доступные в списке админки.
const collectionForm = document.getElementById("admin-collection-form");
const collectionFields = document.getElementById("admin-collection-fields");
const collectionName = document.getElementById("admin-collection-name");
const collectionType = document.getElementById("admin-collection-type");
const collectionSearch = document.getElementById("admin-collection-search");
const collectionFilmList = document.getElementById("admin-collection-films");
const collectionCount = document.getElementById("admin-collection-count");
const newCollectionButton = document.getElementById("admin-collection-new");
const collectionsStatus = document.getElementById("admin-collections-status");
let collectionFilms = [];
let editingCollectionId = null;
let selectedCollectionFilms = new Set();
let collectionsReady = false;
let collectionFilmsReady = false;
let savingCollection = false;

function updateAdminCollectionCount() {
  const count = collectionFilms.filter((film) => selectedCollectionFilms.has(String(film.id))).length;
  collectionCount.value = `Выбрано ${count}`;
}

function renderAdminCollectionFilms(films = collectionFilms) {
  collectionFilms = films;
  collectionFilmsReady = true;
  collectionFilmList.replaceChildren();
  for (const film of films) {
    const id = String(film.id);
    if (!selectedCollectionFilms.has(id) && !matchesSearch(film, collectionSearch.value)) continue;
    const label = document.createElement("label");
    label.className = "admin-collection-film";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedCollectionFilms.has(id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedCollectionFilms.add(id);
      else selectedCollectionFilms.delete(id);
      updateAdminCollectionCount();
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
  collectionFields.disabled = savingCollection || !collectionsReady;
}

function editAdminCollection(id = null, collection = {}) {
  editingCollectionId = id;
  collectionName.value = collection.name || "";
  collectionType.value = collection.type || "franchise";
  collectionSearch.value = "";
  selectedCollectionFilms = new Set(Object.keys(collection.films || {}));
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
      link.textContent = collection.name;
      const type = document.createElement("span");
      type.className = "admin-meta";
      type.textContent = collection.type === "franchise" ? "Франшиза" : "Тематическая подборка";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "theme-button";
      edit.textContent = "Редактировать";
      edit.setAttribute("aria-label", `Редактировать коллекцию «${collection.name}»`);
      edit.addEventListener("click", () => {
        if (savingCollection) return;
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
  const films = Object.fromEntries(collectionFilms
    .filter((film) => selectedCollectionFilms.has(String(film.id)))
    .map((film) => [film.id, true]));
  const ref = firebase.database().ref("collections");
  const entry = editingCollectionId ? ref.child(editingCollectionId) : ref.push();
  savingCollection = true;
  collectionFields.disabled = true;
  collectionsStatus.textContent = "Сохранение…";
  try {
    await entry.set({ name, type: collectionType.value, films });
    collectionsStatus.textContent = "Коллекция сохранена.";
    editAdminCollection(entry.key, { name, type: collectionType.value, films });
    await loadAdminCollections();
  } catch {
    collectionsStatus.textContent = "Не удалось сохранить коллекцию. Обновите список фильмов и повторите попытку.";
  } finally {
    savingCollection = false;
    collectionFields.disabled = !collectionsReady || !collectionFilmsReady;
  }
});
