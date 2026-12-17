// Метаданные TMDB. Никаких запросов при загрузке скрипта и записей в Firebase.
const SeriesTMDB = (() => {
  function integer(value, min = 0) {
    if (!Number.isSafeInteger(value) || value < min) throw new Error("Некорректный номер в данных TMDB");
    return value;
  }

  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function artwork(path) {
    return typeof path === "string" && /^\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(path) ? path : "";
  }

  function metadata(data, fallbackTitle) {
    const title = text(data.name) || fallbackTitle;
    if (!title) throw new Error("У сериала нет названия");
    const poster = artwork(data.poster_path);
    const description = text(data.overview);
    return {
      tmdbId: integer(data.id, 1),
      title,
      ...(poster && { poster }),
      ...(description && { description }),
      ...(Number.isFinite(data.vote_average) && data.vote_average > 0 && data.vote_average <= 10 &&
        { rating: data.vote_average }),
    };
  }

  function summary(data) {
    const originalTitle = text(data.original_name);
    return {
      ...metadata(data, originalTitle),
      ...(originalTitle && { originalTitle }),
      ...(data.first_air_date && { firstAirDate: data.first_air_date }),
    };
  }

  async function request(path, params = {}) {
    const query = new URLSearchParams({ language: "ru-RU", ...params });
    const result = await fetchWithProxy(`${TMDB_API_URL}/${path}?${query}`);
    if (!result || result.success === false) throw new Error("Не удалось получить данные сериала из TMDB");
    return result;
  }

  async function search(query, year) {
    const title = text(query);
    if (!title) return [];
    const params = { query: title };
    if (year != null && year !== "") {
      if (!/^[1-9]\d{3}$/.test(String(year))) throw new TypeError("Укажите год премьеры четырьмя цифрами");
      params.first_air_date_year = year;
    }
    const result = await request("search/tv", params);
    if (!Array.isArray(result.results)) throw new Error("Нет результатов поиска в ответе TMDB");
    return result.results.map(summary);
  }

  function seasonSummary(data) {
    const seasonNumber = integer(data.season_number);
    return {
      ...metadata(data, seasonNumber === 0 ? "Спецвыпуски" : `Сезон ${seasonNumber}`),
      seasonNumber,
      ...(data.air_date && { airDate: data.air_date }),
      episodeCount: integer(data.episode_count),
    };
  }

  // Для предпросмотра достаточно одного запроса без загрузки эпизодов.
  async function details(tmdbId) {
    const data = await request(`tv/${integer(tmdbId, 1)}`);
    if (data.id !== tmdbId || !Array.isArray(data.seasons)) throw new Error("Не удалось проверить сезоны сериала");
    const names = (items) => (items || []).map((item) => text(item.name)).filter(Boolean);
    const genres = names(data.genres);
    const creators = names(data.created_by);
    const series = {
      ...summary(data),
      ...(genres.length && { genres }),
      ...(creators.length && { creators }),
      ...(data.last_air_date && { lastAirDate: data.last_air_date }),
      ...(data.status && { status: data.status }),
      seasonCount: integer(data.number_of_seasons),
      episodeCount: integer(data.number_of_episodes),
    };
    const seasons = {};
    for (const item of data.seasons) {
      const season = seasonSummary(item);
      if (Object.hasOwn(seasons, season.seasonNumber)) throw new Error("Повторяется номер сезона");
      seasons[season.seasonNumber] = season;
    }
    // В число обычных сезонов TMDB не входят спецвыпуски под номером 0.
    if (Object.values(seasons).filter((season) => season.seasonNumber > 0).length !== series.seasonCount) {
      throw new Error("Список сезонов не совпадает с количеством сезонов в карточке TMDB");
    }
    return { series, seasons };
  }

  async function episodes(tmdbId, season) {
    const number = integer(season.seasonNumber);
    const data = await request(`tv/${integer(tmdbId, 1)}/season/${number}`);
    if (data.season_number !== number || data.id !== season.tmdbId || !Array.isArray(data.episodes) ||
        data.episodes.length !== season.episodeCount) {
      throw new Error(`Изменился состав сезона ${number}. Обновите предпросмотр.`);
    }
    const result = {};
    for (const item of data.episodes) {
      const episodeNumber = integer(item.episode_number, 1);
      if ((item.show_id != null && item.show_id !== tmdbId) ||
          item.season_number !== number || Object.hasOwn(result, episodeNumber)) {
        throw new Error(`Некорректный номер эпизода в сезоне ${number}`);
      }
      const still = artwork(item.still_path);
      const description = text(item.overview);
      result[episodeNumber] = {
        tmdbId: integer(item.id, 1),
        episodeNumber,
        title: text(item.name) || `Серия ${episodeNumber}`,
        ...(description && { description }),
        ...(item.air_date && { airDate: item.air_date }),
        ...(item.runtime > 0 && { durationMinutes: integer(item.runtime, 1) }),
        ...(still && { still }),
      };
    }
    return result;
  }

  async function posters(tmdbId, seasonNumber) {
    const season = seasonNumber === undefined ? "" : `/season/${integer(seasonNumber)}`;
    const data = await fetchWithProxy(`${TMDB_API_URL}/tv/${integer(tmdbId, 1)}${season}?append_to_response=images`);
    if (!Array.isArray(data?.images?.posters)) throw new Error("TMDB не вернул постеры");
    const options = new Map();
    for (const image of data.images.posters) {
      const path = artwork(image.file_path);
      if (path) options.set(path, {
        path, language: image.iso_639_1 || null,
        thumbnailUrl: TMDB_IMAGE_BASE_URL.replace(/\/w500$/, "/w185") + path,
      });
    }
    return [...options.values()];
  }

  return { search, details, episodes, posters };
})();

function seriesCardSelection(id, seasons, { showOnHome = true, standaloneSeasons = [] } = {}) {
  if (typeof showOnHome !== "boolean") throw new TypeError("Некорректный флаг показа сериала");
  if (!Array.isArray(standaloneSeasons)) throw new TypeError("Ожидается список номеров сезонов");
  const selected = {};
  for (const value of standaloneSeasons) {
    const { seasonNumber } = contentRef({ type: "season", id, seasonNumber: value });
    if (!Object.hasOwn(seasons, seasonNumber)) throw new Error("Выбран неизвестный сезон");
    selected[seasonNumber] = true;
  }
  return { showOnHome, standaloneSeasons: Object.keys(selected).length ? selected : null };
}

// Firebase может вернуть словарь с числовыми ключами как массив с пропусками.
function seriesRecords(records) {
  return Object.values(records || {}).filter(Boolean);
}

function seriesRefreshPreview(previous, incoming) {
  if (previous.series.tmdbId !== incoming.series.tmdbId) throw new Error("Сериал не совпадает с сохранённым.");
  const keepPoster = (old, next) => Object.hasOwn(old, "tmdbPosterPath") && !Object.hasOwn(next, "tmdbPosterPath")
    ? { ...next, tmdbPosterPath: old.tmdbPosterPath } : next;
  const seasons = { ...incoming.seasons };
  for (const old of seriesRecords(previous.seasons)) {
    const next = seasons[old.seasonNumber];
    if (next?.tmdbId !== old.tmdbId) {
      throw new Error(`Сезон ${old.seasonNumber} исчез или изменил номер в TMDB. Обновление остановлено.`);
    }
    seasons[old.seasonNumber] = keepPoster(old, next);
  }
  return { series: keepPoster(previous.series, incoming.series), seasons };
}

// Сначала собираем все данные. В Firebase уйдёт одно обновление от корня.
async function prepareSeriesCatalogData(seriesId, { series, seasons }, options, previous) {
  const { id } = contentRef({ type: "series", id: seriesId });
  const selection = seriesCardSelection(id, seasons, options);
  const record = { ...series, ...selection };
  if (!selection.standaloneSeasons) delete record.standaloneSeasons;
  const updates = { [`series/${id}`]: record };
  const list = seriesRecords(seasons);
  for (const [index, season] of list.entries()) {
    options?.onProgress?.(index + 1, list.length);
    const path = `${id}/${season.seasonNumber}`;
    const episodes = await SeriesTMDB.episodes(series.tmdbId, season);
    for (const old of seriesRecords(previous?.episodes?.[season.seasonNumber])) {
      if (episodes[old.episodeNumber]?.tmdbId !== old.tmdbId) {
        throw new Error(`Сезон ${season.seasonNumber}, серия ${old.episodeNumber} исчезла или изменила номер в TMDB. Обновление остановлено.`);
      }
    }
    updates[`seriesSeasons/${path}`] = season;
    if (Object.keys(episodes).length) updates[`seriesEpisodes/${path}`] = episodes;
  }
  return updates;
}

async function prepareNewSeriesImport(id, preview, options) {
  return prepareSeriesCatalogData(id, preview, options);
}

async function prepareSeriesRefresh(id, previous, preview, options) {
  // Выбор администратора в предпросмотре (включая сброс постера) имеет приоритет.
  const merged = seriesRefreshPreview(previous, preview);
  return prepareSeriesCatalogData(id, merged, {
    showOnHome: previous.series.showOnHome,
    standaloneSeasons: Object.keys(previous.series.standaloneSeasons || {}).filter((key) => previous.series.standaloneSeasons[key]),
    ...options,
  }, previous);
}

// Обычное редактирование не требует интернета для TMDB и не затрагивает эпизоды.
function prepareSeriesSettings(seriesId, { series, seasons }, options) {
  const { id } = contentRef({ type: "series", id: seriesId });
  const selection = seriesCardSelection(id, seasons, options);
  const updates = {
    [`series/${id}/showOnHome`]: selection.showOnHome,
    [`series/${id}/standaloneSeasons`]: selection.standaloneSeasons,
    [`series/${id}/tmdbPosterPath`]: series.tmdbPosterPath || null,
  };
  for (const season of seriesRecords(seasons)) {
    updates[`seriesSeasons/${id}/${season.seasonNumber}/tmdbPosterPath`] = season.tmdbPosterPath || null;
  }
  return updates;
}
