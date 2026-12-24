// Карточки не попадают в allFilms, кеш фильмов и числовые индексы оценок.
function buildSeriesCards(records, seasonsBySeries) {
  const cards = [];
  for (const [id, series] of Object.entries(records || {})) {
    if (!series) continue;
    const add = (season) => {
      const ref = season ? { type: "season", id, seasonNumber: season.seasonNumber } : { type: "series", id };
      const releaseDate = season ? season.airDate : series.firstAirDate;
      const poster = season?.tmdbPosterPath || season?.poster || series.tmdbPosterPath || series.poster;
      cards.push({
        id: contentKey(ref), key: contentKey(ref), ref, series, season, releaseDate,
        title: series.title, year: Number(releaseDate?.slice(0, 4)) || null,
        poster: poster ? TMDB_IMAGE_BASE_URL + poster : "",
        onHome: season ? series.standaloneSeasons?.[season.seasonNumber] === true : series.showOnHome,
      });
    };
    add();
    // Firebase возвращает плотные числовые ключи массивом, иногда с пропусками.
    for (const season of Object.values(seasonsBySeries?.[id] || {})) {
      if (season) add(season);
    }
  }
  return cards;
}

function filterSeriesCards(cards, type, query, genres, from, to, favorites = false) {
  const normalize = (value) => value.toLowerCase().replaceAll("ё", "е").trim().replace(/\s+/g, " ");
  const search = normalize(query);
  const specific = search.match(/(?:^|\s)(?:(?:сезон\s*|s)(\d+)|(\d+)\s*(?:-й\s*)?сезон)$/u);
  const name = specific ? search.slice(0, specific.index).trim() : search;
  const number = specific ? Number(specific[1] ?? specific[2]) : null;
  return cards.filter(card => {
    const { series, season, year, onHome } = card;
    if (type === "film" || (type === "series" && season)) return false;
    if (favorites && (!seriesMarks.marked("seriesFavorites", card) ||
        (season && seriesMarks.marked("seriesFavorites", card, true)))) return false;
    if ((from || to) && (!year || (from && year < Number(from)) || (to && year > Number(to)))) return false;
    if (genres.length && !series.genres?.some((genre) => genres.includes(genre))) return false;
    if (number !== null && season?.seasonNumber !== number) return false;

    const fields = [series.title, series.originalTitle, ...(series.creators || [])];
    const matched = !name || fields.some((field) => field && normalize(field).includes(name));
    const seasonMatch = season && name && normalize(season.title).includes(name);
    if (!matched && !seasonMatch) return false;
    if (favorites || type !== "all" || from || to || specific) return true;
    if (!search) return onHome;
    // По названию сериала не разворачиваем десятки сезонов. У сезона может
    // быть собственное название, по которому его можно найти напрямую.
    return !season || onHome || (seasonMatch && !matched);
  });
}

function seriesCardFacts({ series, season, year }) {
  const forms = season ? ["серия", "серии", "серий"] : ["сезон", "сезона", "сезонов"];
  const count = season ? season.episodeCount : series.seasonCount;
  const form = { one: 0, few: 1 }[new Intl.PluralRules("ru").select(count)] ?? 2;
  const end = Number(series.lastAirDate?.slice(0, 4));
  const years = !season && year && end > year ? `${year}–${end}` : year || "Год неизвестен";
  const statuses = {
    "Returning Series": "Продолжается", Ended: "Завершён", Canceled: "Закрыт",
    "In Production": "В производстве", Planned: "Анонсирован", Pilot: "Пилот",
  };
  const label = !season ? "Сериал" : season.seasonNumber ? `Сезон ${season.seasonNumber}` : "Спецвыпуски";
  const subtitle = season ? (season.title !== label ? season.title : "") : statuses[series.status];
  return { label, years, subtitle, countText: `${count} ${forms[form]}` };
}

function createSeriesCard(card) {
  const { series, season, title, poster, key } = card;
  const { label, years, countText, subtitle } = seriesCardFacts(card);
  const score = (season || series).rating;
  const safeTitle = escapeHtml(title);
  const favorite = seriesMarks.marked("seriesFavorites", card);
  const watched = seriesMarks.marked("seriesWatched", card);
  const creators = (series.creators || []).map(creator => escapeHtml(creator));
  const name = `${safeTitle} · ${label}`;
  return `<article class="film-card catalog-film-card catalog-series-card">
    <a class="catalog-film-link" href="${escapeHtml(contentLink(card.ref))}">
    <div class="film-poster${poster ? " skeleton-poster" : ""}">
      ${poster ? `<img src="${escapeHtml(poster)}" alt="" loading="lazy">` :
        '<div class="poster-placeholder"><i class="fas fa-tv" aria-hidden="true"></i></div>'}
    </div>
    <div class="film-info">
      ${!season && subtitle ? `<span class="catalog-series-status">${escapeHtml(subtitle)}</span>` : ""}
      <div class="film-header">
        <h3 class="film-title">${safeTitle}${season ? ` · ${label}` : ""}</h3>
        <div class="catalog-film-details"><span>${years}</span><span>${countText}</span>${season && subtitle ? `<span>${escapeHtml(subtitle)}</span>` : ""}</div>
      </div>
      ${creators.length ? `<div class="film-director series-creators">${creators.map(name => `<span>${name}</span>`).join(" ")}</div>` : ""}
      <div class="film-genres">${(series.genres || []).map((genre) =>
        `<span class="film-genre">${escapeHtml(genre)}</span>`).join("")}</div>
    </div>
    </a>
    <div class="catalog-film-footer">
      <div class="catalog-film-scores" data-catalog-rating-id="${key}">
      ${renderCatalogUserScore(key)}
      ${score ? renderCatalogScore(score, "Оценка с TMDB", "tmdb") : ""}
      </div>
      ${renderFilmCollectionLabels(key)}
      <button type="button" class="film-watch-toggle" data-series-mark="seriesWatched" data-content-key="${key}"
        aria-label="Просмотрено: ${name}" aria-pressed="${watched}" ${seriesMarks.enabled("seriesWatched", card.ref.id) ? "" : "disabled"}>
        ${filmWatchEye}
      </button>
      <button type="button" class="favorite-btn${favorite ? " active" : ""}" data-series-mark="seriesFavorites" data-content-key="${key}"
        aria-label="Избранное: ${name}" aria-pressed="${favorite}" ${seriesMarks.enabled("seriesFavorites", card.ref.id) ? "" : "disabled"}>
        <i class="${favorite ? "fas" : "far"} fa-heart" aria-hidden="true"></i>
      </button>
    </div>
  </article>`;
}
