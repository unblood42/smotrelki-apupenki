const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const namespace = "demo-smotrelki-order-default-rtdb";

async function createUser() {
  const response = await fetch(
    "http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ returnSecureToken: true }),
    },
  );
  assert.ok(response.ok, "Cannot create a user in the local Auth emulator");
  const { localId: uid, idToken } = await response.json();
  assert.ok(uid && idToken);
  return { uid, idToken };
}

async function database(method, location, user, value, expectedStatus = 200, query = {}) {
  const url = new URL("http://127.0.0.1:19000/" + location + ".json");
  url.searchParams.set("ns", namespace);
  if (user && user.idToken !== "owner") url.searchParams.set("auth", user.idToken);
  for (const [key, option] of Object.entries(query)) url.searchParams.set(key, JSON.stringify(option));
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(user?.idToken === "owner" ? { Authorization: "Bearer owner" } : {}),
    },
    body: JSON.stringify(value),
  });
  const body = await response.json();
  assert.equal(response.status, expectedStatus, method + " " + location + " " + JSON.stringify(body));
  return body;
}

async function signInAsAdmin() {
  const rules = require("../database.rules.json").rules;
  const uid = rules.films[".write"].match(/auth\.uid === '([^']+)'/)[1];
  // The local Auth emulator accepts a JSON payload as a fake custom token.
  const token = JSON.stringify({ uid });
  const response = await fetch(
    "http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, returnSecureToken: true }),
    },
  );
  assert.ok(response.ok, "Cannot sign in as the configured administrator in the Auth emulator");
  const { idToken } = await response.json();
  return { idToken };
}

test("catalog and collections are public, with administrator-only writes", async () => {
  const admin = await signInAsAdmin();
  const viewer = await createUser();
  const franchise = "collections/test-franchise";
  const theme = "collections/test-theme";
  const record = { name: "Test franchise", type: "franchise", films: { 501: true } };
  await database("PUT", "films/501", admin, { id: 501, title: "Test film", year: 2000 });
  const links = {
    watchRecordingUrl: "https://t.me/demo_channel/123",
    watchSources: [
      "https://www.kinopoisk.ru/film/1/",
      { url: "https://vkvideo.ru/video-1_1", embedUrl: "https://vk.ru/video_ext.php?oid=-1&id=1" },
    ],
  };
  await database("PATCH", "films/501", viewer, links, 401);
  await database("PATCH", "films/501", admin, links);
  const linkedFilm = await database("GET", "films/501", null);
  assert.equal(linkedFilm.title, "Test film");
  assert.equal(linkedFilm.watchRecordingUrl, links.watchRecordingUrl);
  assert.deepEqual(linkedFilm.watchSources, links.watchSources);
  await database("PATCH", "films/501", admin, { watchSources: null });
  const recordingOnly = await database("GET", "films/501", null);
  assert.equal(recordingOnly.watchSources, undefined);
  assert.equal(recordingOnly.watchRecordingUrl, links.watchRecordingUrl);
  await database("PUT", franchise, null, record, 401);
  await database("PUT", franchise, viewer, record, 401);
  await database("PUT", franchise, admin, record);
  await database("PUT", theme, admin, { ...record, name: "Test theme", type: "theme" });
  assert.deepEqual(await database("GET", franchise, null), record);
  const iconUrl = "https://res.cloudinary.com/demo/image/upload/collections/logo.png";
  await database("PATCH", franchise, admin, { iconUrl, "films/501": 0 });
  assert.deepEqual(await database("GET", franchise, null), { ...record, iconUrl, films: { 501: 0 } });
  await database("PATCH", franchise, viewer, { iconUrl, "films/501": 1 }, 401);
  await database("PATCH", franchise, admin, { iconUrl: "https://example.test/logo.png" }, 401);
  await database("PATCH", franchise, admin, { iconUrl: null });
  assert.equal(await database("GET", `${franchise}/iconUrl`, null), null);
  const description = "First line\nSecond line";
  await database("PATCH", franchise, viewer, { description }, 401);
  await database("PATCH", franchise, admin, { description });
  assert.equal(await database("GET", `${franchise}/description`, null), description);
  await database("PATCH", franchise, admin, { description: 123 }, 401);
  await database("PATCH", franchise, admin, { description: "x".repeat(1601) }, 401);
  await database("PATCH", franchise, admin, { description: null });
  await database("PATCH", franchise, viewer, { homePosition: 1 }, 401);
  await database("PATCH", franchise, admin, { homePosition: 2 });
  assert.equal(await database("GET", `${franchise}/homePosition`, null), 2);
  await database("PATCH", franchise, admin, { homePosition: 0 }, 401);
  await database("PATCH", franchise, admin, { homePosition: 1.5 }, 401);
  await database("PATCH", franchise, admin, { homePosition: null });
  const coverUrl = "https://res.cloudinary.com/demo/image/upload/collections/cover.webp";
  await database("PATCH", franchise, viewer, { coverUrl, showOnHome: true }, 401);
  await database("PATCH", franchise, admin, { coverUrl, showOnHome: true });
  assert.equal(await database("GET", `${franchise}/coverUrl`, null), coverUrl);
  assert.equal(await database("GET", `${franchise}/showOnHome`, null), true);
  await database("PATCH", franchise, admin, { coverUrl: "https://example.test/cover.webp" }, 401);
  await database("PATCH", franchise, admin, { showOnHome: "true" }, 401);
  await database("PATCH", franchise, admin, { coverUrl: null, showOnHome: false });
  await database("PATCH", franchise, viewer, { "standaloneFilms/501": true }, 401);
  await database("PATCH", franchise, admin, { "standaloneFilms/999": true }, 401);
  await database("PATCH", franchise, admin, { "standaloneFilms/501": "yes" }, 401);
  await database("PATCH", franchise, admin, { "standaloneFilms/501": false });
  assert.equal(await database("GET", `${franchise}/standaloneFilms/501`, null), false);
  await database("PATCH", theme, admin, { "standaloneFilms/501": true });
  await database("PATCH", franchise, admin, { "films/501": -1 }, 401);
  await database("PATCH", franchise, admin, { "films/501": 0.5 }, 401);
  await database("PATCH", franchise, admin, { name: "" }, 401);
  await database("PATCH", franchise, admin, { type: "unknown" }, 401);
  await database("PATCH", franchise, admin, { "films/999": true }, 401);
  await database("PATCH", franchise, admin, { "films/501": false }, 401);
  await database("PATCH", franchise, admin, { films: true }, 401);
  await database("PATCH", franchise, admin, { extra: true }, 401);
  await database("PATCH", "", admin, {
    "films/501": null,
    [`${franchise}/films/501`]: null,
    [`${theme}/films/501`]: null,
    [`${franchise}/standaloneFilms/501`]: null,
    [`${theme}/standaloneFilms/501`]: null,
  });
  await database("PUT", "films/501", admin, { id: 501, title: "Different film", year: 2020 });
  assert.equal(await database("GET", `${franchise}/films`, null), null);
  assert.equal(await database("GET", `${theme}/films`, null), null);
  assert.equal(await database("GET", `${theme}/standaloneFilms`, null), null);
});

test("series import is atomic, public to readers and restricted to the catalog administrator", async () => {
  const { seriesClient } = require("./series-fixture.cjs");
  const { tmdb, context } = seriesClient();
  const [admin, viewer] = await Promise.all([signInAsAdmin(), createUser()]);
  const preview = await tmdb.details(501);
  const updates = await context.prepareNewSeriesImport("501", preview, {
    showOnHome: false, standaloneSeasons: [1],
  });
  const series = "series/501";
  const season = "seriesSeasons/501/1";
  const episodes = "seriesEpisodes/501/1";
  const chosen = series + "/standaloneSeasons/1";
  const read = (location) => database("GET", location, null);
  const rejected = (changes) => database("PATCH", "", admin, changes, 401);

  // A single invalid episode must roll back the entire multi-location creation.
  const invalid = structuredClone(updates);
  invalid[episodes][1].episodeNumber = 2;
  await rejected(invalid);
  assert.equal(await read(series), null);
  assert.equal(await read(season), null);
  await rejected({ [season]: updates[season] });
  await rejected({ [episodes]: updates[episodes] });
  await database("PATCH", "", admin, updates);
  const source = "seriesSources/501/";
  const links = { links: ["https://example.org/watch"], recording: "https://t.me/c/123/34" };
  for (const path of ["main", "seasons/0", "episodes/1/1"]) {
    await database("PUT", source + path, viewer, links, 401);
    await database("PUT", source + path, admin, links);
    assert.deepEqual(await read(source + path), links);
    await database("PATCH", source + path, admin, { links: ["javascript:alert(1)"] }, 401);
    await database("PATCH", source + path, admin, { recording: "https://t.me.evil.org/channel/1" }, 401);
  }
  await database("PUT", source + "episodes/1/99", admin, links, 401);
  await database("PUT", source + "seasons/99", admin, links, 401);
  await database("DELETE", source + "main", viewer, null, 401);
  await database("DELETE", source + "main", admin);
  const mixed = "collections/mixed";
  const item = { order: 0, standalone: false };
  const group = "seriesItems/501";
  await database("PUT", "films/777", admin, { id: 777, title: "Тестовый фильм", year: 2020 });
  await database("PUT", mixed, admin, {
    name: "Подборка", type: "theme", films: { 777: 2 }, seriesItems: { 501: { whole: item } },
  });
  await database("PUT", mixed + "/seriesItems/missing", admin, { whole: item }, 401);
  await database("PUT", mixed + "/" + group + "/whole/order", admin, -1, 401);
  await database("PUT", mixed + "/" + group + "/seasons/1", admin, item, 401);
  await database("PUT", mixed + "/" + group, viewer, { seasons: {1:item} }, 401);
  await database("PUT", mixed + "/" + group, admin, { seasons: {99:item} }, 401);
  await database("PUT", mixed + "/" + group, admin, { seasons: {0:item,1:{...item,order:1}} });
  assert.equal((await read(mixed + "/" + group + "/seasons/0")).standalone, false);
  assert.equal(await read(mixed + "/films/777"), 2);
  assert.equal((await read(series)).showOnHome, false);
  assert.equal(await read(chosen), true);
  assert.equal(await read(series + "/standaloneSeasons/0"), null);
  assert.equal((await read(season)).title, "Начало");
  assert.equal((await read(episodes + "/1")).durationMinutes, 43);
  assert.equal((await read("seriesEpisodes/501/0/1")).title, "Спецвыпуск");
  for (const user of [null, viewer]) {
    for (const location of [series, season, episodes + "/1"]) {
      await database("PATCH", location, user, { title: "Not allowed" }, 401);
      await database("DELETE", location, user, undefined, 401);
    }
  }

  const settings = { series: await read(series), seasons: await read("seriesSeasons/501") };
  settings.series.tmdbPosterPath = "/user.jpg";
  settings.seasons[1].tmdbPosterPath = "/season.jpg";
  const config = context.prepareSeriesSettings("501", settings, { showOnHome: false, standaloneSeasons: [1] });
  await database("PATCH", "", viewer, config, 401);
  await database("PATCH", "", admin, config);
  await rejected({ [series + "/tmdbPosterPath"]: "https://example.test/invalid.jpg" });
  await rejected({ [season + "/tmdbPosterPath"]: "../bad.jpg" });
  const existing = {
    series: await read(series), seasons: await read("seriesSeasons/501"), episodes: await read("seriesEpisodes/501"),
  };
  assert.equal(existing.series.tmdbPosterPath, "/user.jpg");
  assert.equal(existing.seasons[1].tmdbPosterPath, "/season.jpg");
  preview.series.title = "Обновлённое название";
  const changes = await context.prepareSeriesRefresh("501", existing, preview);
  await database("PATCH", "", admin, changes);
  assert.equal((await read(series)).title, preview.series.title);
  assert.equal((await read(series)).tmdbPosterPath, "/user.jpg");
  assert.equal((await read(season)).tmdbPosterPath, "/season.jpg");
  assert.equal((await read(series)).showOnHome, false);
  assert.equal(await read(chosen), true);
  assert.deepEqual(await read("seriesEpisodes/501"), existing.episodes);
  assert.deepEqual(await read(source + "episodes/1/1"), links);
  await database("PATCH", "", admin, context.prepareSeriesSettings("501", preview, {
    showOnHome: true, standaloneSeasons: [1],
  }));
  assert.equal(await read(series + "/tmdbPosterPath"), null);
  assert.equal(await read(season + "/tmdbPosterPath"), null);
  assert.equal(await read(series + "/showOnHome"), true);

  await rejected({ [series + "/showOnHome"]: 1 });
  await rejected({ [series + "/standaloneSeasons/2"]: true });
  await rejected({ [chosen]: "true" });
  await rejected({ [series + "/poster"]: "https://example.test/cover.jpg" });
  await rejected({ [series + "/episodes"]: true });
  await rejected({ [season + "/seasonNumber"]: 0 });
  await rejected({ [season + "/episodeCount"]: -1 });
  await rejected({ [episodes + "/0"]: { ...updates[episodes][1], episodeNumber: 0 } });
  await rejected({ [episodes + "/1/durationMinutes"]: 0 });
  await rejected({ [series]: null });
  await rejected({ [season]: null, [episodes]: null });
  await rejected({ [season]: null, [chosen]: null });
  assert.equal(await read(chosen), true);
  await database("PATCH", series, admin, { showOnHome: true, "standaloneSeasons/1": null });
  assert.equal(await read(chosen), null);
  assert.equal((await read(season)).seasonNumber, 1);
  await database("PATCH", "", admin, Object.fromEntries(Object.keys(updates).map((key) => [key, null])));
  for (const key of Object.keys(updates)) assert.equal(await read(key), null);
});

test("marathon roles, version conflicts and preservation of viewing marks", async () => {
  const [owner, editor, viewer] = await Promise.all([createUser(), createUser(), createUser()]);
  const location = "marathons/test-order";
  const write = (user, value, status) => database("PATCH", location, user, value, status);
  await database("PUT", location, owner, {
    name: "Test marathon",
    createdBy: owner.uid,
    createdAt: 1,
    isEditableByAll: true,
    canAnyoneMarkWatched: true,
  });
  await database("GET", location, null, undefined, 401);
  await write(editor, {
    filmsRevision: 1,
    "films/3": { addedBy: editor.uid, addedAt: 2, order: 0 },
  });
  await write(owner, {
    filmsRevision: 2,
    "films/1": { addedBy: owner.uid, addedAt: 3, order: 1 },
  });
  await database("PUT", location + "/films/3/watchedBy/" + viewer.uid, viewer, true);
  await write(editor, { filmsRevision: 3, "films/3/order": 1, "films/1/order": 0 });
  await write(owner, { filmsRevision: 3, "films/3/order": 0 }, 401);
  await write(editor, { filmsRevision: 4, "films/99/order": 0 }, 401);
  await write(editor, { filmsRevision: 4, "films/1/order": 0.5 }, 401);
  await write(editor, { name: "Unauthorized name" }, 401);
  const stored = await database("GET", location, viewer);
  assert.deepEqual(stored.films[3], {
    addedBy: editor.uid,
    addedAt: 2,
    order: 1,
    watchedBy: { [viewer.uid]: true },
  });

  await write(owner, { isEditableByAll: false });
  await write(viewer, { filmsRevision: 4, "films/3/order": 0 }, 401);
  await write(viewer, {
    filmsRevision: 4,
    "films/2": { addedBy: viewer.uid, addedAt: 4, order: 2 },
  }, 401);
  await write(owner, { filmsRevision: 4, "films/1": null });
  await write(editor, { filmsRevision: 5, "films/3": null }, 401);
  await database("DELETE", location, editor, undefined, 401);
  await database("DELETE", location, owner);
});

function loadRatingClient(user) {
  let updates = 0;
  let publication = 0;
  let expectedStatus = 200;
  const context = vm.createContext({
    document: { addEventListener() {} },
    console: { log() {}, error() {} },
    firebase: {
      auth: () => ({ currentUser: user }),
      database: () => ({
        ref(location) {
          if (location === "comments" || location === "seriesComments") {
            return {
              push: () => ({ key: `test-rating-${user.uid}-${++publication}` }),
              orderByChild: (field) => ({
                equalTo: (value) => ({
                  async once() {
                    const records = await database("GET", location, user, undefined, 200, { orderBy: field, equalTo: value });
                    return { val: () => records };
                  },
                }),
              }),
            };
          }
          assert.equal(location, undefined, "Rating updates must target the database root");
          return {
            async update(value) {
              updates++;
              await database("PATCH", "", user, value, expectedStatus);
              if (expectedStatus !== 200) throw new Error("Rating write denied");
            },
          };
        },
      }),
    },
  });
  for (const file of ["shared.js", "auth.js", "content.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "shared", file), "utf8"), context);
  }
  return {
    saveSeries: context.saveSeriesReview,
    removeSeries: context.deleteSeriesRating,
    save: context.saveRatingToFirebase,
    saveWithWatch: context.saveWithFilmWatch,
    remove: context.deleteRatingFromFirebase,
    updates: () => updates,
    expectStatus: (value) => { expectedStatus = value; },
  };
}

test("rating save, rejected update and deletion are atomic; publication remains", async () => {
  const [author, other] = await Promise.all([createUser(), createUser()]);
  const client = loadRatingClient(author);
  const filmId = 42;
  const personal = "users/" + author.uid + "/ratings/" + filmId;
  const index = "filmRatings/" + filmId + "/" + author.uid;
  const original = { s1: 5, s2: 5, s3: 5, s4: 5, s5: 5, m: 5, updatedAt: 1 };
  const edited = { ...original, s1: 10, updatedAt: 2 };
  const first = await client.save(filmId, original, { text: "First review" });
  const second = await client.save(filmId, edited, { previousRating: first });
  assert.equal(client.updates(), 2);
  assert.deepEqual(await database("GET", personal, author), { ...edited, historyId: second.historyId });
  const indexed = await database("GET", index, other);
  assert.equal(indexed.s1, 10);
  assert.equal(indexed.updatedAt, 2);
  await database("DELETE", index, other, undefined, 401);
  await database("GET", index, null, undefined, 401);

  client.expectStatus(401);
  await assert.rejects(client.save(filmId, { ...edited, s1: null }), /denied/);
  assert.deepEqual(await database("GET", personal, author), { ...edited, historyId: second.historyId });
  assert.deepEqual(await database("GET", index, other), indexed);
  client.expectStatus(200);
  await client.remove(filmId);
  assert.equal(client.updates(), 4);
  assert.equal(await database("GET", personal, author), null);
  assert.equal(await database("GET", index, other), null);
  const query = { orderBy: "filmId", equalTo: filmId };
  const history = await database("GET", "comments", other, undefined, 200, query);
  assert.deepEqual(Object.keys(history).sort(), [first.historyId, second.historyId].sort());
  assert.equal(history[first.historyId].ratingSnapshot.total, 5);
  assert.equal(history[first.historyId].text, "First review");
  assert.equal(history[second.historyId].ratingSnapshot.s1, 10);
  const firstPath = `comments/${first.historyId}`;
  await database("DELETE", firstPath, author, undefined, 401);
  await database("PATCH", firstPath, author, { "ratingSnapshot/s1": 8 }, 401);
  await database("PATCH", firstPath, author, { text: null });
  assert.equal((await database("GET", firstPath, other)).ratingSnapshot.total, 5);
  await database("GET", firstPath, null, undefined, 401);
});

test("the surviving legacy vote is included once when re-rating", async () => {
  const owner = await createUser();
  const client = loadRatingClient(owner);
  const filmId = 43;
  const previous = { s1: 5, s2: 5, s3: 5, s4: 5, s5: 5, m: 5, updatedAt: 1000 };
  await database("PUT", `users/${owner.uid}/ratings/${filmId}`, owner, previous);
  const next = await client.save(filmId, { ...previous, s1: 9, updatedAt: 3000 }, { previousRating: previous });
  await client.save(filmId, { ...previous, s1: 7, updatedAt: 4000 }, { previousRating: next });
  const query = { orderBy: "filmId", equalTo: filmId };
  const history = await database("GET", "comments", owner, undefined, 200, query);
  assert.deepEqual(Object.values(history).map((entry) => entry.ratingSnapshot.s1).sort(), [5, 7, 9]);
});

test("series favorites and watched flags are private and split independently", async () => {
  const [owner, other] = await Promise.all([createUser(), createUser()]);
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/series-marks.js"), "utf8"), context);
  for (const kind of ["seriesFavorites", "seriesWatched"]) {
    const location = `users/${owner.uid}/${kind}/example`;
    const whole = context.changeSeriesMark(null, undefined, true, [0, 1, 2]);
    await database("PUT", location, owner, whole);
    await database("GET", location, other, undefined, 401);
    await database("DELETE", location, other, undefined, 401);
    const stored = await database("GET", location, owner);
    for (const n of [0, 1, 2]) assert.ok(context.seriesIsMarked(stored, n));
    await database("PUT", location, owner, context.changeSeriesMark(stored, 1, false, [0, 1, 2]));
    const split = await database("GET", location, owner);
    assert.equal(context.seriesIsMarked(split), false);
    assert.equal(context.seriesIsMarked(split, 1), false);
    assert.ok(context.seriesIsMarked(split, 0) && context.seriesIsMarked(split, 2));
  }
});

test("profiles and opted-in data are readable only by signed-in users", async () => {
  const [owner, viewer] = await Promise.all([createUser(), createUser()]);
  const profile = `profiles/${owner.uid}`;
  const favorites = `users/${owner.uid}/favorites`;
  const lists = `profileLists/${owner.uid}`;
  const favoriteList = `${lists}/favorite-films`;
  const defaultList = { name: "Любимые фильмы", shared: true, picksVersion: 1, picks: ["501"] };
  await database("PUT", profile, viewer, { nickname: "Other" }, 401);
  await database("PUT", profile, owner, {
    nickname: "Tester", avatar: "data:image/jpeg;base64,AAAA", layout: "reviews,ratings", shareFavorites: false,
  });
  await database("PATCH", profile, owner, { layout: "" });
  await database("PATCH", profile, owner, { avatar: "https://example.test/avatar.jpg" }, 401);
  assert.equal((await database("GET", profile, viewer)).nickname, "Tester");
  const phrasePath = `${profile}/phrase`;
  await database("PUT", phrasePath, owner, "До встречи в кино 🍿");
  assert.equal(await database("GET", phrasePath, viewer), "До встречи в кино 🍿");
  await database("GET", phrasePath, null, undefined, 401);
  await database("PUT", phrasePath, viewer, "Чужая фраза", 401);
  await database("PUT", phrasePath, owner, "а".repeat(101), 401);
  await database("PUT", phrasePath, owner, 42, 401);
  await database("DELETE", phrasePath, owner);
  assert.equal(await database("GET", phrasePath, viewer), null);
  await database("GET", profile, null, undefined, 401);
  await database("GET", `${profile}/avatar`, null, undefined, 401);
  await database("PUT", favorites, owner, [501]);
  await database("GET", favorites, viewer, undefined, 401);
  await database("PATCH", profile, owner, { shareFavorites: true });
  assert.deepEqual(await database("GET", favorites, viewer), [501]);
  await database("GET", favorites, null, undefined, 401);
  await database("PATCH", profile, owner, { shareFavorites: false });
  await database("GET", favorites, viewer, undefined, 401);
  await database("GET", `users/${owner.uid}`, viewer, undefined, 401);
  await database("PUT", favoriteList, owner, defaultList);
  await database("PATCH", favoriteList, owner, { name: "Wrong name" }, 401);
  await database("PUT", `${lists}/private`, owner, { name: "Private", shared: false });
  await database("GET", lists, viewer, undefined, 401);
  await database("GET", `${lists}/private`, viewer, undefined, 401);
  await database("GET", favoriteList, null, undefined, 401);
  const query = { orderBy: "shared", equalTo: true };
  const published = await database("GET", lists, viewer, undefined, 200, query);
  assert.deepEqual(Object.keys(published), ["favorite-films"]);
  assert.deepEqual(Object.values(published["favorite-films"].picks), ["501"]);
  await database("PATCH", favoriteList, viewer, { shared: false }, 401);
  await database("PATCH", favoriteList, owner, { shared: false, featured: false });
  await database("GET", favoriteList, viewer, undefined, 401);
  assert.deepEqual(Object.keys(await database("GET", lists, viewer, undefined, 200, query) || {}), []);
});

test("profile showcase, qualified posters and five favorite slots are enforced", async () => {
  const [owner, viewer] = await Promise.all([createUser(), createUser()]);
  const profile = `profiles/${owner.uid}`;
  const banner = `profileBanners/${owner.uid}`;
  const poster = `profilePosters/${owner.uid}/501`;
  const picks = `profileLists/${owner.uid}/favorite-films`;
  const list = `profileLists/${owner.uid}/linked-example`;
  const jpeg = "data:image/jpeg;base64,AAAA";

  await database("PATCH", profile, owner, {
    showcaseOrder: "banner,films,directors,lists,actors", activityMode: "reviews", featuredLimit: 4,
  });
  await database("PATCH", "", owner, {
    [`${profile}/handle`]: "cine_42", "profileHandles/cine_42": owner.uid,
  });
  assert.equal(await database("GET", `${profile}/handle`, viewer), "cine_42");
  await database("PUT", `${profile}/handle`, owner, "кино42", 401);
  await database("PUT", `${profile}/handle`, owner, "ab", 401);
  await database("PUT", `${profile}/handle`, viewer, "another42", 401);
  await database("PUT", `${profile}/showcaseHidden/people`, owner, true);
  assert.equal(await database("GET", `${profile}/showcaseHidden/people`, viewer), true);
  await database("PUT", `${profile}/showcaseHidden/banner`, owner, true, 401);
  await database("PUT", `${profile}/showcaseHidden/people`, viewer, false, 401);
  await database("PATCH", profile, owner, { showcaseOrder: "ratings" }, 401);
  await database("PATCH", profile, owner, { featuredLimit: 7 }, 401);
  await database("PUT", banner, owner, jpeg);
  assert.equal(await database("GET", banner, viewer), jpeg);
  await database("GET", banner, null, undefined, 401);
  await database("PUT", banner, viewer, jpeg, 401);
  await database("PUT", poster, owner, "/my_poster-1.jpg");
  assert.equal(await database("GET", poster, viewer), "/my_poster-1.jpg");
  await database("GET", poster, null, undefined, 401);
  await database("PUT", poster, viewer, "/other.jpg", 401);
  await database("PUT", poster, owner, "https://example.test/other.jpg", 401);

  await database("PUT", picks, owner, {
    name: "Любимые фильмы", shared: false, picksVersion: 1, picks: ["501", "502", "503", "504", "505"],
  });
  await database("PUT", `${picks}/picks/5`, owner, "506", 401);
  await database("PUT", `${picks}/picks/4`, owner, "501", 401);
  await database("PUT", `${picks}/films/506`, owner, true, 401);
  await database("PUT", `${picks}/picks/4`, owner, "506");
  assert.deepEqual(Object.values(await database("GET", `${picks}/picks`, owner)), ["501", "502", "503", "504", "506"]);

  const legacy = { name: "Любимые фильмы", shared: false, films: { 501: true, 502: true, 503: true, 504: true, 505: true, 506: true } };
  await database("PUT", picks, { idToken: "owner" }, legacy);
  await database("PUT", picks, owner, { ...legacy, picksVersion: 1, picks: ["501", "502", "503", "504", "506"] });
  assert.deepEqual((await database("GET", picks, owner)).films, legacy.films);

  await database("PUT", list, owner, {
    name: "Example", shared: false, source: { type: "collection", id: "test-theme" }, coverFilmId: "501",
  });
  await database("GET", list, viewer, undefined, 401);
  await database("PUT", `${list}/coverImage`, owner, jpeg, 401);
  await database("PATCH", list, owner, { coverFilmId: null, coverImage: jpeg, shared: true });
  assert.equal((await database("GET", list, viewer)).coverImage, jpeg);

  const legacyMarathon = `profileLists/${owner.uid}/old-marathon`;
  const linkedMarathon = { name: "Old marathon", shared: true, source: { type: "marathon", id: "test-marathon" } };
  await database("PUT", legacyMarathon, owner, linkedMarathon, 401);
  await database("PUT", legacyMarathon, { idToken: "owner" }, linkedMarathon);
  await database("PATCH", legacyMarathon, owner, { shared: false });
  assert.equal((await database("GET", legacyMarathon, owner)).source.type, "marathon");
});

test("short profile links are uniquely reserved, renamed and released with the profile", async () => {
  const [owner, rival] = await Promise.all([createUser(), createUser()]);
  const uidPath = (user) => `profiles/${user.uid}/handle`;
  const handlePath = (handle) => `profileHandles/${handle}`;
  const reserve = (user, handle) => ({ [uidPath(user)]: handle, [handlePath(handle)]: user.uid });
  const alias = "unique_film_fan";

  await database("PUT", uidPath(owner), owner, alias, 401);
  await database("PUT", handlePath(alias), owner, owner.uid, 401);
  const race = await Promise.allSettled([owner, rival].map((user) => database("PATCH", "", user, reserve(user, alias))));
  assert.equal(race.filter(({ status }) => status === "fulfilled").length, 1);
  const winner = race[0].status === "fulfilled" ? owner : rival;
  const loser = winner === owner ? rival : owner;
  assert.equal(await database("GET", handlePath(alias), loser), winner.uid);
  assert.equal(await database("GET", uidPath(loser), loser), null);
  await database("GET", handlePath(alias), null, undefined, 401);
  await database("GET", "profileHandles", loser, undefined, 401);
  await database("PATCH", "", loser, reserve(loser, alias), 401);
  await database("DELETE", handlePath(alias), loser, undefined, 401);
  await database("DELETE", handlePath(alias), winner, undefined, 401);
  await database("DELETE", uidPath(winner), winner, undefined, 401);
  await database("DELETE", `profiles/${winner.uid}`, winner, undefined, 401);
  await database("PATCH", "", winner, reserve(winner, "new_film_fan"), 401);
  await database("PATCH", "", winner, { ...reserve(winner, "new_film_fan"), [handlePath(alias)]: null });
  assert.equal(await database("GET", handlePath(alias), loser), null);
  assert.equal(await database("GET", handlePath("new_film_fan"), loser), winner.uid);
  await database("PATCH", "", winner, { [uidPath(winner)]: null, [handlePath("new_film_fan")]: null });
  assert.equal(await database("GET", handlePath("new_film_fan"), loser), null);

  await database("PUT", uidPath(loser), { idToken: "owner" }, "legacy_fan");
  await database("PATCH", `profiles/${loser.uid}`, loser, { nickname: "Existing account" });
  await database("PATCH", "", loser, reserve(loser, "legacy_fan"));
  assert.equal(await database("GET", handlePath("legacy_fan"), winner), loser.uid);
});

test("watch status is private, automatic writes are atomic and manual choices win", async () => {
  const [user, other] = await Promise.all([createUser(), createUser()]);
  const client = loadRatingClient(user);
  const base = `users/${user.uid}/watched`;
  const film = base + "/film/77";
  const comment = "comments/watch-test";
  const rating = { s1: 5, s2: 5, s3: 5, s4: 5, s5: 5, m: 5 };
  await client.save(77, rating);
  await client.remove(77);
  const mark = await database("GET", film, user);
  assert.equal(mark.automatic.source, "rating");
  assert.ok(mark.automatic.at > 0);
  await database("GET", base, other, undefined, 401);
  await database("GET", film, null, undefined, 401);
  await database("PUT", film + "/manual", other, { value: false, at: 1 }, 401);
  await database("PUT", film + "/manual", user, { value: false, at: 1 });
  await client.saveWithWatch(user.uid, 77, "review", {
    [comment]: { uid: user.uid, filmId: 77, createdAt: 1, text: "Review" },
  });
  await database("DELETE", comment, user);
  const updated = await database("GET", film, user);
  assert.equal(updated.automatic.source, "review");
  assert.equal(updated.manual.value, false);
  const marathon = "marathons/watch-test";
  await database("PUT", marathon, user, { name: "Test", createdBy: user.uid, createdAt: 1 });
  await database("PATCH", marathon, user, {
    filmsRevision: 1, "films/78": { addedBy: user.uid, addedAt: 1, order: 0 },
  });
  const watchedBy = marathon + "/films/78/watchedBy/";
  await client.saveWithWatch(user.uid, 78, "marathon", { [watchedBy + user.uid]: true });
  await database("DELETE", watchedBy + user.uid, user);
  assert.equal((await database("GET", base + "/film/78/automatic", user)).source, "marathon");
  client.expectStatus(401);
  await assert.rejects(client.saveWithWatch(user.uid, 79, "marathon", { [watchedBy + other.uid]: true }));
  assert.equal(await database("GET", base + "/film/79", user), null);
  await database("DELETE", marathon, user);

  const context = vm.createContext({ window: {}, document: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/watched.js"), "utf8"), context);
  const { isWatched } = context.window.filmWatchStatus;
  const data = await database("GET", base, user);
  assert.equal(isWatched(77, data), false);
  assert.equal(isWatched(78, data), true);
  assert.equal(isWatched(79, data), false);
});

test("watch history imports only personal activity once, preserving manual choices", async () => {
  const snapshot = (data) => ({ val: () => data });
  const data = { film: { 12: { manual: { value: false } } } };
  let reads = 0;
  let notify;
  const watched = {
    on(event, listener) { notify = listener; notify(snapshot(data)); },
    off() {},
    child(key) {
      assert.equal(key, "history");
      return {
        transaction(update) {
          data.history = update(null);
          assert.equal(update(data.history), undefined);
          notify(snapshot(data));
        },
      };
    },
  };
  const db = {
    ref(location) {
      if (location === "users/me/watched") return watched;
      reads++;
      if (location === "comments") return {
        orderByChild: () => ({ equalTo: () => ({ once: () => snapshot([
          { uid: "me", filmId: 12, text: "Review" },
          { uid: "me", filmId: 13, ratingSnapshot: { total: 7 } },
          { uid: "other", filmId: 14, text: "Review" },
        ]) }) }),
      };
      assert.equal(location, "marathons");
      return { once: () => snapshot({ m: { films: {
        15: { watchedBy: { me: true } }, 16: { watchedBy: { other: true } },
      } } }) };
    },
  };
  const context = vm.createContext({
    window: {}, document: { addEventListener() {}, querySelectorAll: () => [] },
    firebase: { database: Object.assign(() => db, { ServerValue: { TIMESTAMP: 1 } }) },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/watched.js"), "utf8"), context);
  const api = context.window.filmWatchStatus;
  api.connect("me", { watched: data, ratings: { 11: { total: 8 } } });
  await new Promise(setImmediate);
  assert.deepEqual({ ...data.history.film }, { 11: "rating", 12: "review", 13: "rating", 15: "marathon" });
  assert.equal(api.isWatched(12), false);
  assert.equal(api.isWatched(15), true);
  api.connect("me", { watched: data });
  assert.equal(reads, 2);
  api.reset();
  assert.equal(api.isWatched(15), false);
});

test("series and season ratings stay independent, private and atomic, with immutable history", async () => {
  const [user, other, admin] = await Promise.all([createUser(), createUser(), signInAsAdmin()]);
  const { tmdb, context } = require("./series-fixture.cjs").seriesClient();
  await database("PATCH", "", admin, await context.prepareNewSeriesImport("show", await tmdb.details(501), {
    showOnHome: true, standaloneSeasons: [],
  }));
  const client = loadRatingClient(user);
  const a = { s1: 5, s2: 5, s3: 5, s4: 5, s5: 5, m: 5, updatedAt: 1 };
  const key = "season:show:0";
  const personal = "users/" + user.uid + "/seriesRatings/" + key;
  const summary = "seriesRatings/" + key + "/" + user.uid;
  const whole = await client.saveSeries("series:show", a, "Сериал");
  const first = await client.saveSeries(key, a, "Сезон");
  const post = "seriesComments/" + first.historyId;
  await database("GET", personal, other, undefined, 401);
  await database("GET", summary, null, undefined, 401);
  await database("GET", post, null, undefined, 401);
  assert.equal((await database("GET", post, other)).contentKey, key);
  await database("PATCH", post, other, { text: "Чужой" }, 401);
  await database("PATCH", post, user, { "ratingSnapshot/s1": 9 }, 401);
  await database("PATCH", post, user, { text: "Правка" });
  await database("DELETE", post, user, undefined, 401);
  const second = await client.saveSeries(key, { ...a, s1: 9, updatedAt: 2 });
  await client.saveSeries(key, null, "Только отзыв");
  client.expectStatus(401);
  await assert.rejects(client.saveSeries(key, a, "x".repeat(1001)));
  await assert.rejects(client.saveSeries("season:show:99", a));
  assert.equal((await database("GET", personal, user)).historyId, second.historyId);
  assert.equal((await database("GET", summary, other)).s1, 9);
  await database("PATCH", summary, user, { s1: 1 }, 401);
  await database("DELETE", summary, other, undefined, 401);
  await database("PATCH", post, user, { text: null, updatedAt: 4 });
  assert.equal((await database("GET", post, other)).text, undefined);
  client.expectStatus(200);
  await client.removeSeries(key);
  assert.equal(await database("GET", summary, other), null);
  assert.equal(await database("GET", personal, user), null);
  assert.equal((await database("GET", post, other)).ratingSnapshot.s1, 5);
  assert.equal((await database("GET", "seriesRatings/series:show/" + user.uid, other)).historyId, whole.historyId);
});

test("episode progress is private and a season reset retains other seasons", async () => {
  const [owner, other] = await Promise.all([createUser(), createUser()]);
  const api = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/series-marks.js"), "utf8"), api);
  const location = "users/" + owner.uid + "/seriesWatched/progress";
  const list = [0, 1, 2].map(seasonNumber => ({ seasonNumber, episodeNumber: 1, airDate: "2020-01-01" }));
  const next = api.changeProgress({ whole: true }, list, 1, undefined, false);
  await database("PUT", location, owner, next);
  for (const viewer of [null, other]) {
    await database("GET", location, viewer, undefined, 401);
    await database("PUT", location, viewer, next, 401);
    await database("DELETE", location, viewer, undefined, 401);
  }
  const stored = await database("GET", location, owner);
  assert.equal(api.seriesProgress(stored, list).next.seasonNumber, 1);
  assert.equal(api.seriesProgress(stored, list, 0).complete, true);
  assert.equal(api.seriesProgress(stored, list, 2).complete, true);
});
