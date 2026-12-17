function getCollectionCardMembers(collection, filmsById) {
  return Object.keys(collectionItems(collection).order).map((id) => filmsById.get(id)).filter(Boolean)
    .sort((a, b) => ((Number(b.year) || 0) - (Number(a.year) || 0)) || a.id - b.id);
}

function createCatalogCollectionCard({ id, name, type, coverUrl, description, films, seriesItems }, members) {
  const typeLabel = type === "franchise" ? "Франшиза" : "Тематическая подборка";
  const front = coverUrl ? { poster: coverUrl } : members[0];
  const rear = coverUrl ? members.slice(0, Math.min(2, members.length - 1)) : members.slice(1, 3);
  const posters = [front, ...rear];
  const years = collectionYearRange(members);
  return `
    <article class="film-card catalog-film-card catalog-featured-collection">
      <a class="catalog-film-link" href="collection.html?id=${encodeURIComponent(id)}">
        <div class="film-poster catalog-featured-poster" aria-hidden="true">
          <div class="catalog-poster-stack${posters.length > 1 ? " is-stacked" : ""}">
            ${posters.map((film) => `<div class="catalog-stack-layer"${film?.id != null && !film.series && !film.poster
              ? ` data-poster-film="${escapeHtml(String(film.id))}"` : ""}>
              <i class="fas fa-layer-group"></i>
              ${film?.poster ? `<img class="catalog-stack-image" src="${escapeHtml(normalizePosterUrl(film.poster))}" alt="" loading="lazy">` : ""}
            </div>`).join("")}
          </div>
        </div>
        <div class="film-info">
          <span class="catalog-featured-type">${typeLabel}</span>
          <h3 class="film-title">${escapeHtml(name)}</h3>
          ${years ? `<span class="catalog-featured-years">${years}</span>` : ""}
          ${description ? `<p class="catalog-featured-description">${escapeHtml(description)}</p>` : ""}
        </div>
        <div class="catalog-featured-footer">
          <span>${seriesItems ? "В коллекции · " + Object.keys(collectionItems({ films, seriesItems }).order).length : formatCollectionFilmCount(films)}</span>
          <span class="catalog-featured-arrow" aria-hidden="true">→</span>
        </div>
      </a>
    </article>`;
}

document.addEventListener("error", (event) => {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.matches(".catalog-stack-image")) image.remove();
}, true);
