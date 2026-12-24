const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { seriesClient } = require("./series-fixture.cjs");

function catalog() {
  const { context } = seriesClient();
  context.window = { addEventListener() {} };
  for (const file of ["collection-items.js", "watched.js", "series-marks.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared", file), "utf8"), context);
  }
  for (const file of ["series-cards.js", "collection-card.js", "script.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../features/catalog", file), "utf8"), context);
  }
  const series = {
    title: "Фарго", originalTitle: "Fargo", firstAirDate: "2014-04-15", creators: ["Ноа Хоули"],
    genres: ["Драма"], showOnHome: true, standaloneSeasons: [null, true],
    poster: "/auto.jpg", tmdbPosterPath: "/chosen.jpg", seasonCount: 2, rating: 8,
  };
  const seasons = [
    { title: "Спецвыпуски", seasonNumber: 0, episodeCount: 1 },
    { title: "Сезон 1", seasonNumber: 1, airDate: "2014-04-15", episodeCount: 10, poster: "/first.jpg" },
    { title: "Новый поворот", seasonNumber: 2, airDate: "2015-10-12", episodeCount: 10 },
  ];
  context.input = { series, seasons };
  vm.runInContext(`
    allFilms = filteredFilms = [{ id: 42, title: "Кино", year: 2015, releaseDate: "2015-05-01" }];
    currentSortType = "default";
  `, context);
  function cards(setup = "") {
    vm.runInContext(`
      catalogSeriesCards = buildSeriesCards({42: input.series}, {42: input.seasons});
      ${setup}
    `, context);
    return Array.from(context.getCatalogCards());
  }
  const keys = (setup) => cards(setup).map((card) =>
    card.key || (card.collection ? "collection:" + card.collection.id : "film:" + card.id));
  return { context, series, seasons, cards, keys };
}

test("home respects every independent combination of series and season visibility", () => {
  const { series, keys } = catalog();
  for (const show of [true, false]) {
    series.showOnHome = show;
    for (const picked of [[], [1], [2], [1, 2]]) {
      series.standaloneSeasons = Object.fromEntries(picked.map((n) => [n, true]));
      assert.deepEqual(keys(), [
        ...(show && picked.includes(2) ? ["series:42"] : []),
        ...(picked.includes(2) ? ["season:42:2"] : []), "film:42",
        ...(show && !picked.includes(2) ? ["series:42"] : []), ...(picked.includes(1) ? ["season:42:1"] : []),
      ]);
    }
  }
  assert.deepEqual(keys('catalogType = "film"'), ["film:42"]);
  assert.deepEqual(keys('catalogType = "series"'), ["series:42"]);
});

test("search, year, genre and season number find the intended records", () => {
  const { keys, series } = catalog();
  series.showOnHome = false;
  for (const query of ["фАРГо", "Fargo", "хоули"]) {
    assert.deepEqual(keys(`filteredFilms = []; searchQuery = "${query}"`), ["series:42", "season:42:1"]);
  }
  for (const query of ["Фарго 2 сезон", "Fargo сезон 2", "Фарго S02", "поворот"]) {
    assert.deepEqual(keys(`searchQuery = "${query}"`), ["season:42:2"]);
  }
  assert.deepEqual(keys('searchQuery = ""; yearFrom = yearTo = "2015"; activeGenres = ["Драма"]'), ["season:42:2"]);
  assert.deepEqual(keys('activeGenres = ["Комедия"]'), []);
  assert.deepEqual(keys('activeGenres = []; yearFrom = yearTo = ""; showOnlyFavorites = true'), []);
  assert.deepEqual(keys('catalogType = "series"'), []);
});

test("collection anchors survive interleaving and legacy collections keep their films", () => {
  const { series, keys } = catalog();
  series.standaloneSeasons = { 2: true };
  assert.deepEqual(keys(`catalogCollections.push({
    id: 'group', name: 'Франшиза', films: {42: true}, standaloneFilms: {42: false}, showOnHome: true
  })`), ["series:42", "season:42:2", "collection:group"]);
  assert.deepEqual(keys('currentSortType = "year"; sortDirection = "asc"'), ["collection:group", "series:42", "season:42:2"]);
  assert.deepEqual(keys('currentSortType = "title"'), ["film:42", "series:42", "season:42:2"]);
  assert.deepEqual(keys("isCollectionPage = true; collectionOrder = {42:true}"), ["film:42"]);
});

test("franchise and series precede the newest or oldest visible member", () => {
  const { keys, series } = catalog();
  series.standaloneSeasons = { 1: true, 2: true };
  assert.deepEqual(keys(`
    allFilms.push({id: 43, title: "Сиквел", year: 2018});
    catalogCollections.push({ id:"f", name:"Ф", type:"franchise", films:{42:true,43:true}, showOnHome:true });
  `), ["collection:f","film:43","series:42","season:42:2","film:42","season:42:1"]);
  assert.deepEqual(keys('currentSortType="year"; sortDirection="asc"'),
    ["series:42","season:42:1","collection:f","film:42","season:42:2","film:43"]);
});

test("guest can cancel or confirm removing one season from a whole favorite", async () => {
  const { context, cards, keys } = catalog();
  const marks = vm.runInContext("seriesMarks", context);
  let saved;
  context.localStorage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };
  context.firebase = { auth: () => ({ currentUser: null, onAuthStateChanged: fn => fn(null) }) };
  marks.connect(() => {});
  const list = cards('filteredFilms=[]; yearFrom="2000"');
  const toggle = n => marks.toggle("seriesFavorites", list.find(c => c.season?.seasonNumber === n), list, () => {});
  await toggle(1);
  await toggle();
  assert.deepEqual(keys('yearFrom=""; showOnlyFavorites=true'), ["series:42"]);
  let prompts = 0;
  context.confirm = () => ++prompts === 2;
  await toggle(1);
  assert.deepEqual(keys(), ["series:42"]);
  await toggle(1);
  assert.equal(prompts, 2);
  assert.deepEqual(keys(), ["season:42:2"]);
});

test("season artwork, independent scores and safe text survive sparse Firebase values", () => {
  const { context, series, seasons, cards } = catalog();
  seasons[0] = null;
  series.title = "<test>";
  series.showOnHome = false;
  series.standaloneSeasons = { 1: true, 2: true };
  const [second, first] = cards("filteredFilms=[]");
  assert.match(second.poster, /\/chosen\.jpg$/);
  assert.match(first.poster, /\/first\.jpg$/);
  seasons[1].tmdbPosterPath = "/manual.jpg";
  assert.match(cards()[1].poster, /\/manual\.jpg$/);
  const html = context.createSeriesCard(second);
  assert.match(html, /&lt;test&gt;/);
  assert.match(html, /Новый поворот/);
  assert.match(html, /Ноа Хоули/);
  assert.match(html, /data-catalog-rating-id="season:42:2"/);
  assert.doesNotMatch(html, /<test>|data-film-id|rating-circle|data-watch-id/);
});

test("mixed collection collapses seasons, cancellation preserves the whole and splitting inherits visibility", () => {
  const { context, keys } = catalog();
  const available = [42, "series:42", "season:42:0", "season:42:1", "season:42:2"];
  const flags = new Map([["season:42:1", false]]);
  const toggle = (ids, key, checked) => Array.from(context.changeCollectionItems(ids, flags, key, checked, available));
  const whole = toggle(["season:42:1", 42, "season:42:2"], "series:42", true);
  assert.deepEqual(whole, ["series:42", 42]);
  context.confirm = () => false;
  assert.deepEqual(toggle(whole, "season:42:1", false), whole);
  context.confirm = () => true;
  const split = toggle(whole, "season:42:1", false);
  assert.deepEqual(split, ["season:42:0", "season:42:2", 42]);
  const record = context.serializeCollectionItems(split, flags);
  assert.equal(record.seriesItems[42].seasons[0].standalone, false);
  context.record = record;
  assert.deepEqual(keys("isCollectionPage=true; collectionOrder=collectionItems(record).order"), [...split.slice(0,2),"film:42"]);
  assert.deepEqual(keys('isCollectionPage=false; catalogCollections.push({...record,id:"mixed",type:"franchise",showOnHome:true})'),
    ["collection:mixed","film:42","series:42","season:42:1"]);
});

test("a hidden franchise anchor does not move the series away from its premiere", () => {
  const { series, keys } = catalog();
  series.standaloneSeasons = {};
  assert.deepEqual(keys('catalogCollections.push({ id:"f", type:"franchise", showOnHome:true, seriesItems:{42:{seasons:{2:{order:0,standalone:false}}}} })'),
    ["collection:f", "film:42", "series:42"]);
});

test("released episodes determine completion, gaps, resets and continuation", () => {
  const { context: api } = catalog();
  const day = "2026-04-10";
  const ep = (episodeNumber, airDate = day) => ({episodeNumber, airDate});
  const list = api.progressEpisodes({
    0: [null, ep(1)], 1: [null, ep(2), ep(1)], 2: [ep(1), ep(2,"2026-04-11"), ep(3,"")],
  });
  const progress = (record, season) => api.seriesProgress(record, list, season, day);
  const update = (record, season, number, value) => api.changeProgress(record, list, season, number, value, day);
  const gap = update(null, 1, 2, true);
  assert.equal(progress(gap).next.episodeNumber, 1);
  assert.equal(progress(gap).total, 3);
  assert.equal(progress(gap).seen, 1);
  const first = update(gap, 1, 1, true);
  assert.equal(progress(first, 1).complete, true);
  assert.equal(progress(first).next.seasonNumber, 2);
  const whole = update(first, undefined, undefined, true);
  assert.equal(progress(whole).complete, true);
  assert.equal(progress(whole, 0).complete, false);
  assert.equal(api.seriesProgress(whole, list, undefined, "2026-04-11").complete, false);
  assert.equal(progress(update(whole, 1, 1, false)).complete, false);
  assert.equal(progress(update({whole:true}, undefined, undefined, false), 0).complete, true);
  assert.equal(update(null, 2, 2, true), null);
  assert.equal(api.seriesProgress(null, []).complete, false);
});

test("legacy whole does not cover premieres after the transition", () => {
  const { context: api } = catalog();
  const episodes = api.progressEpisodes({1: [
    { episodeNumber: 1, airDate: "2026-12-25" },
    { episodeNumber: 2, airDate: "2026-12-26" },
  ]});
  const result = api.seriesProgress({whole:true}, episodes, undefined, "2026-12-26");
  assert.equal(result.seen, 1);
  assert.equal(result.next.episodeNumber, 2);
});
