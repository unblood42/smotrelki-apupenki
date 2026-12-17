// Числовые ключи фильмов остаются в старой ветке. Порядок един для всех типов.
function collectionItems(record) {
  const order = { ...record.films };
  const flags = { ...record.standaloneFilms };
  function add(key, value) {
    order[key] = value.order;
    flags[key] = value.standalone;
  }
  for (const [id, item] of Object.entries(record.seriesItems || {})) {
    if (item?.whole) add("series:" + id, item.whole);
    else for (const [number, season] of Object.entries(item?.seasons || {})) {
      if (season) add("season:" + id + ":" + number, season);
    }
  }
  return { order, flags };
}

function serializeCollectionItems(ids, flags) {
  const films = {}, standaloneFilms = {}, seriesItems = Object.create(null);
  ids.forEach((key, order) => {
    const { type, id, seasonNumber } = contentRef(key);
    if (type === "film") {
      films[id] = order;
      if (flags.has(key)) standaloneFilms[id] = flags.get(key);
      return;
    }
    const group = seriesItems[id] ??= {};
    const item = { order, standalone: flags.get(key) ?? true };
    if (type === "series") group.whole = item;
    else (group.seasons ??= {})[seasonNumber] = item;
  });
  return { films, standaloneFilms, seriesItems };
}

function changeCollectionItems(ids, flags, key, checked, available) {
  const { type, id } = contentRef(key);
  const parent = "series:" + id;
  const isSeason = value => String(value).startsWith("season:" + id + ":");
  if (type === "season" && ids.includes(parent)) {
    if (checked || !confirm("Убрать сезон? Вместо сериала целиком в коллекции останутся все остальные сезоны.")) return ids;
    const rest = available.filter(value => isSeason(value) && value !== key);
    for (const other of rest) flags.set(other, flags.get(parent) ?? true);
    flags.delete(parent);
    return ids.flatMap(value => value === parent ? rest : [value]);
  }
  if (!checked) {
    flags.delete(key);
    return ids.filter(value => value !== key);
  }
  if (type === "series" && ids.some(isSeason)) {
    const index = ids.findIndex(isSeason);
    flags.set(parent, flags.get(ids[index]) ?? true);
    for (const season of ids.filter(isSeason)) flags.delete(season);
    const result = ids.filter(value => !isSeason(value));
    result.splice(index, 0, parent);
    return result;
  }
  return [...ids, key];
}

async function collectionSeriesCards(db) {
  const [shows, seasons] = await Promise.all(["series", "seriesSeasons"].map(path => db.ref(path).once("value")));
  return buildSeriesCards(shows.val(), seasons.val());
}
