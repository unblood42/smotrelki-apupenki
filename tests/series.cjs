const assert = require("node:assert/strict");
const { test } = require("node:test");
const { seriesClient } = require("./series-fixture.cjs");

test("poster picker requests the series or a specific season, including specials", async () => {
  const { tmdb, responses, requests } = seriesClient();
  responses["tv/501"].images = { posters: [
    { file_path: "/cover.jpg", iso_639_1: "ru" }, { file_path: "/cover.jpg", iso_639_1: "ru" },
    { file_path: "https://example.test/other.jpg" },
  ] };
  responses["tv/501/season/0"].images = { posters: [{ file_path: "/special.jpg" }] };
  const options = await tmdb.posters(501);
  assert.equal(options.length, 1);
  assert.equal(options[0].language, "ru");
  assert.match(options[0].thumbnailUrl, /\/w185\/cover\.jpg$/);
  assert.equal((await tmdb.posters(501, 0))[0].path, "/special.jpg");
  assert.ok(requests.every(({ params }) => params.get("append_to_response") === "images"));
});

test("a refresh retains manual posters and selection, keeps new seasons folded, and detects renumbering", async () => {
  const { context, tmdb, responses } = seriesClient();
  const previous = await tmdb.details(501);
  previous.series.showOnHome = false;
  previous.series.standaloneSeasons = [null, true];
  previous.series.tmdbPosterPath = "/custom.jpg";
  previous.seasons[1].tmdbPosterPath = "/picked.jpg";
  previous.episodes = { 1: await tmdb.episodes(501, previous.seasons[1]) };
  const data = responses["tv/501"];
  data.poster_path = "/replacement.jpg";
  data.number_of_seasons++;
  data.seasons.push({ id: 30, season_number: 2, episode_count: 0 });
  responses["tv/501/season/2"] = { id: 30, season_number: 2, episodes: [] };
  const incoming = await tmdb.details(501);
  const refresh = () => context.prepareSeriesRefresh("x", previous, incoming);
  const patch = await refresh();
  assert.equal(patch["series/x"].poster, "/replacement.jpg");
  assert.equal(patch["series/x"].tmdbPosterPath, "/custom.jpg");
  assert.equal(patch["series/x"].showOnHome, false);
  assert.deepEqual(Object.keys(patch["series/x"].standaloneSeasons), ["1"]);
  assert.equal(patch["seriesSeasons/x/1"].tmdbPosterPath, "/picked.jpg");
  assert.equal(patch["seriesSeasons/x/2"].tmdbId, 30);
  incoming.series.tmdbPosterPath = null;
  assert.equal((await refresh())["series/x"].tmdbPosterPath, null);
  responses["tv/501/season/1"].episodes[0].id = 777;
  await assert.rejects(refresh(), /серия 2/);
  incoming.seasons[1].tmdbId = 41;
  await assert.rejects(refresh(), /Сезон 1/);
  delete incoming.seasons[1];
  await assert.rejects(refresh(), /Сезон 1/);
});

test("legacy film links and anchors survive; series, seasons and episodes round-trip independently", () => {
  const { context: { contentRef, contentKey, contentLink, filmEntryLink } } = seriesClient();
  for (const id of [0, "0", 42, "42"]) {
    assert.equal(contentKey(id), `film:${id}`);
    for (const options of [{}, { uid: "u" }, { entryId: "a b" }]) {
      assert.equal(contentLink(id, options), filmEntryLink(id, options));
    }
  }
  for (const [key, url] of [
    ["film:42", "film.html?id=42"],
    ["series:42", "series.html?id=42"],
    ["season:42:0", "series.html?id=42&season=0"],
    ["episode:-abc_12:0:1", "series.html?id=-abc_12&season=0#episode-1"],
    ["episode:42:3:8", "series.html?id=42&season=3#episode-8"],
  ]) {
    assert.equal(contentKey(contentRef(key)), key);
    assert.equal(contentLink(key), url);
  }
  assert.equal(contentKey({ type: "season", id: "42", seasonNumber: 3 }), "season:42:3");
  assert.equal(contentKey({ type: "film", id: 42 }), "film:42");
  for (const invalid of ["", null, NaN, -1, "1.5", "film:", "film:42:1", "series:x/y", "series:abc:0",
    "collection:42", "season:42", "season:42:-1", "season:42:01", "episode:42:0:0", "episode:42:1:2:3",
    "season:42:9007199254740992", { type: "film", id: 1, seasonNumber: 2 }]) {
    assert.throws(() => contentLink(invalid));
  }
});

test("ratings use the existing film snapshot and formula, with independent series and season keys", () => {
  const { context } = seriesClient();
  const votes = new Map();
  const score = { s1: 9, s2: 8, s3: 7, s4: 5, s5: 7, m: 9, updatedAt: 123 };
  for (const target of [42, "series:42", "season:42:1", "season:42:2"]) {
    const { contentKey, ratingSnapshot } = context.makeContentRating(target, score);
    assert.deepEqual(ratingSnapshot, context.makeRatingSnapshot(score));
    votes.set(contentKey, ratingSnapshot);
  }
  assert.equal(votes.size, 4);
  const next = { ...score, m: 2, updatedAt: 124 };
  const { contentKey, ratingSnapshot } = context.makeContentRating("season:42:1", next);
  assert.deepEqual(ratingSnapshot, context.makeRatingSnapshot(next));
  votes.set(contentKey, ratingSnapshot);
  assert.equal(votes.get("series:42").savedAt, 123);
  assert.equal(votes.get("season:42:2").savedAt, 123);
  assert.equal(votes.get("season:42:1").savedAt, 124);
  assert.throws(() => context.makeContentRating("episode:42:1:1", score));
});

test("TV search uses the proxy and premiere year; preview loads summaries without episodes", async () => {
  const { tmdb, requests } = seriesClient();
  assert.equal((await tmdb.search(" ")).length, 0);
  await assert.rejects(tmdb.search("Тест", 0));
  assert.equal(requests.length, 0);
  const [candidate] = await tmdb.search(" Тест & 1 ", "2020");
  assert.equal(candidate.tmdbId, 501);
  assert.equal(candidate.title, "Тестовый сериал");
  assert.equal(requests[0].route, "search/tv");
  assert.equal(requests[0].params.get("language"), "ru-RU");
  assert.equal(requests[0].params.get("query"), "Тест & 1");
  assert.equal(requests[0].params.get("first_air_date_year"), "2020");
  const { series, seasons } = await tmdb.details(candidate.tmdbId);
  assert.equal(requests.length, 2);
  assert.equal(series.creators[0], "Автор");
  assert.equal(series.seasonCount, 1);
  assert.equal(seasons[0].title, "Спецвыпуски");
  assert.equal(seasons[1].rating, 8);
  assert.equal(seasons[1].episodes, undefined);
});

test("new imports are keyed by actual numbers and support all combinations of home cards", async () => {
  const { context, tmdb } = seriesClient();
  const preview = await tmdb.details(501);
  const first = await context.prepareNewSeriesImport("new", preview);
  assert.equal(first["series/new"].showOnHome, true);
  assert.equal(first["series/new"].standaloneSeasons, undefined);
  assert.equal(first["seriesEpisodes/new/1"][1].tmdbId, 201);
  assert.equal(first["seriesEpisodes/new/1"][2].title, "Серия 2");
  assert.equal(first["seriesEpisodes/new/1"][2].durationMinutes, undefined);
  for (const showOnHome of [true, false]) {
    for (const standaloneSeasons of [[], [1], [0, 1]]) {
      const updates = await context.prepareNewSeriesImport("new", preview, { showOnHome, standaloneSeasons });
      assert.equal(updates["series/new"].showOnHome, showOnHome);
      assert.deepEqual(Object.keys(updates["series/new"].standaloneSeasons || {}), standaloneSeasons.map(String));
    }
  }
  assert.equal(preview.series.showOnHome, undefined);
  await assert.rejects(context.prepareNewSeriesImport("new", preview, { standaloneSeasons: "10" }));
  await assert.rejects(context.prepareNewSeriesImport("new", preview, { standaloneSeasons: [2] }));
  await assert.rejects(context.prepareNewSeriesImport("a/b", preview));
});

test("incomplete or renumbered TMDB responses never produce a partial import", async () => {
  for (const alter of [
    (response) => { response.id = 21; },
    (response) => { response.episodes.pop(); },
    (response) => { response.episodes[0].episode_number = 1; },
    (response) => { response.episodes[1].season_number = 0; },
    (response) => { response.episodes[1].show_id = 502; },
    (response) => { response.success = false; },
  ]) {
    const { context, tmdb, responses } = seriesClient();
    const preview = await tmdb.details(501);
    alter(responses["tv/501/season/1"]);
    await assert.rejects(context.prepareNewSeriesImport("new", preview));
  }
  const { tmdb, responses } = seriesClient();
  responses["tv/501"].seasons[0].season_number = 0;
  await assert.rejects(tmdb.details(501));
  responses["tv/501"].seasons.shift();
  await assert.rejects(tmdb.details(501), /Список сезонов/);
  responses["search/tv"] = null;
  await assert.rejects(tmdb.search("Тест"));
});
