document.addEventListener("DOMContentLoaded", async () => {
  const status = document.getElementById("collections-status");
  const loading = document.getElementById("collections-loading");
  renderSkeletons(loading.querySelector(".catalog-grid"), 5);
  try {
    const db = firebase.database();
    const [cards, snapshot, films] = await Promise.all([
      collectionSeriesCards(db).catch(() => []),
      db.ref("collections").once("value"),
      db.ref("films").once("value").catch(() => null),
    ]);
    const filmsById = new Map(cards.map(card => [card.key, card]));
    films?.forEach((film) => {
      filmsById.set(film.key, { id: Number(film.key), ...film.val() });
    });
    const groups = new Map([["franchise", []], ["theme", []]]);
    snapshot.forEach((entry) => {
      const collection = entry.val();
      groups.get(collection.type)?.push({
        ...collection, id: entry.key, coverUrl: collectionImageUrl(collection.coverUrl),
      });
    });

    const byName = new Intl.Collator("ru", { numeric: true });
    for (const [type, collections] of groups) {
      const section = document.getElementById(`${type}-collections`);
      const list = section.querySelector(".collections-grid");
      collections.sort((a, b) => byName.compare(a.name, b.name));
      for (const collection of collections) {
        const row = document.createElement("li");
        row.innerHTML = createCatalogCollectionCard(collection, getCollectionCardMembers(collection, filmsById));
        list.append(row);
      }
      list.hidden = collections.length === 0;
      section.querySelector(".catalog-status").hidden = collections.length > 0;
      section.hidden = false;
    }
    loadMissingDirectoryPosters(filmsById);
  } catch (error) {
    console.error("Не удалось загрузить список коллекций:", error);
    status.textContent = "Не удалось загрузить коллекции. Попробуйте обновить страницу.";
    status.hidden = false;
  } finally {
    loading.hidden = true;
  }
});

function loadMissingDirectoryPosters(filmsById) {
  const slotsByFilm = new Map();
  for (const slot of document.querySelectorAll(".collections-grid [data-poster-film]")) {
    const id = slot.dataset.posterFilm;
    if (!slotsByFilm.has(id)) slotsByFilm.set(id, []);
    slotsByFilm.get(id).push(slot);
    slot.classList.add("is-loading");
  }
  for (const [id, slots] of slotsByFilm) {
    getMovieDataFromTMDB(filmsById.get(id))
      .then((film) => {
        if (!film?.poster) return;
        const url = normalizePosterUrl(film.poster);
        for (const slot of slots) {
          const image = document.createElement("img");
          image.className = "catalog-stack-image";
          image.alt = "";
          image.loading = "lazy";
          image.src = url;
          slot.append(image);
        }
      })
      .catch(() => {})
      .finally(() => slots.forEach((slot) => slot.classList.remove("is-loading")));
  }
}
