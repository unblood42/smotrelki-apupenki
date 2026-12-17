const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Те же классические скрипты, что и в админке. Здесь нет SDK и сетевых запросов.
function seriesClient() {
  const series = {
    id: 501, name: "Тестовый сериал", original_name: "Test", poster_path: "/poster.jpg",
    first_air_date: "2020-03-01", last_air_date: null, overview: "Описание", vote_average: 7.5,
    genres: [{ name: "Драма" }], created_by: [{ name: "Автор" }], status: "Returning Series",
    number_of_seasons: 1, number_of_episodes: 2,
    seasons: [
      { id: 20, season_number: 1, name: "Начало", episode_count: 2, air_date: "2020-03-01", vote_average: 8 },
      { id: 10, season_number: 0, name: "", episode_count: 1, poster_path: "/special.jpg" },
    ],
  };
  const responses = {
    "search/tv": { results: [series] },
    "tv/501": series,
    "tv/501/season/0": { id: 10, season_number: 0, episodes: [
      { id: 100, season_number: 0, episode_number: 1, name: "Спецвыпуск" },
    ] },
    "tv/501/season/1": { id: 20, season_number: 1, episodes: [
      { id: 202, season_number: 1, episode_number: 2, name: "", runtime: null, air_date: null },
      { id: 201, season_number: 1, episode_number: 1, name: "Пилот", runtime: 43,
        overview: "Описание серии", still_path: "/frame.jpg", air_date: "2020-03-01" },
    ] },
  };
  const requests = [];
  const context = vm.createContext({ URLSearchParams, document: { addEventListener() {} } });
  for (const file of ["shared.js", "auth.js", "content.js", "series.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "shared", file), "utf8"), context);
  }
  const base = vm.runInContext("TMDB_API_URL", context);
  context.fetchWithProxy = async (url) => {
    if (!url.startsWith(base + "/")) throw new Error("Запрос вне прокси");
    const [route, query] = url.slice(base.length + 1).split("?");
    requests.push({ route, params: new URLSearchParams(query) });
    if (!Object.hasOwn(responses, route)) throw new Error("Непредусмотренный маршрут");
    return responses[route];
  };
  return { context, tmdb: vm.runInContext("SeriesTMDB", context), responses, requests };
}

module.exports = { seriesClient };
