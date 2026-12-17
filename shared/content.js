// В старых записях число без типа всегда обозначает фильм, включая ID 0.
function contentRef(value) {
  let { type, id, seasonNumber, episodeNumber } = value ?? {};
  if (typeof value === "number" || typeof value === "string") {
    const parts = String(value).split(":");
    if (parts.length === 1) {
      type = "film";
      id = parts[0];
    } else {
      if (parts.length > 4) throw new TypeError("Лишние части ключа контента");
      [type, id, seasonNumber, episodeNumber] = parts;
    }
  }

  function numberPart(part, minimum) {
    const number = typeof part === "string" && /^(0|[1-9]\d*)$/.test(part) ? Number(part) : part;
    if (!Number.isSafeInteger(number) || number < minimum) {
      throw new TypeError("Некорректный номер в ссылке на контент");
    }
    return number;
  }

  if ((type !== "episode" && episodeNumber !== undefined) ||
      (type !== "season" && type !== "episode" && seasonNumber !== undefined)) {
    throw new TypeError("Лишние номера в ссылке на контент");
  }
  if (type === "film") return { type, id: String(numberPart(id, 0)) };
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
    throw new TypeError("Некорректный ID сериала");
  }
  if (type === "series") return { type, id };
  if (type === "season") return { type, id, seasonNumber: numberPart(seasonNumber, 0) };
  if (type === "episode") {
    return { type, id, seasonNumber: numberPart(seasonNumber, 0), episodeNumber: numberPart(episodeNumber, 1) };
  }
  throw new TypeError("Неизвестный тип контента");
}

function contentKey(value) {
  const { type, id, seasonNumber, episodeNumber } = contentRef(value);
  return [type, id, seasonNumber, episodeNumber].filter((part) => part !== undefined).join(":");
}

function contentLink(value, options = {}) {
  const ref = contentRef(value);
  if (ref.type === "film") return filmEntryLink(ref.id, options);
  const params = new URLSearchParams({ id: ref.id });
  if (ref.seasonNumber !== undefined) params.set("season", ref.seasonNumber);
  const anchor = ref.type === "episode" ? `#episode-${ref.episodeNumber}` :
    options.entryId ? `#film-comment-${encodeURIComponent(options.entryId)}` :
    options.uid ? `#film-rating-${encodeURIComponent(options.uid)}` : "";
  return `series.html?${params}${anchor}`;
}

// Контент определяет адресата оценки. Снимок и итог вычисляются так же, как у фильмов.
function makeContentRating(value, rating) {
  const ref = contentRef(value);
  if (ref.type === "episode") throw new TypeError("Оценки эпизодов пока не поддерживаются");
  return { contentKey: contentKey(ref), ratingSnapshot: makeRatingSnapshot(rating) };
}

function isSeriesKey(key) {
  return typeof key === "string" && /^(series|season):/.test(key);
}

async function saveSeriesReview(key, rating, text) {
  const { id, seasonNumber } = contentRef(key);
  if (!isSeriesKey(key)) throw new TypeError("Ожидается сериал или сезон");
  const uid = firebase.auth().currentUser.uid;
  const db = firebase.database();
  const historyId = db.ref("seriesComments").push().key;
  const target = { contentKey: key, seriesId: id, ...(seasonNumber !== undefined && { season: String(seasonNumber) }) };
  const entry = { ...target, uid, createdAt: rating?.updatedAt || Date.now(), ...(text && { text }) };
  const updates = { ["seriesComments/" + historyId]: entry };
  if (rating) {
    entry.ratingSnapshot = makeRatingSnapshot(rating);
    const { savedAt, ...scores } = entry.ratingSnapshot;
    updates[`users/${uid}/seriesRatings/${key}`] = { ...rating, historyId };
    updates[`seriesRatings/${key}/${uid}`] = { ...target, ...scores, updatedAt: savedAt, historyId };
  }
  await db.ref().update(updates);
  return updates[`users/${uid}/seriesRatings/${key}`];
}

async function deleteSeriesRating(key) {
  const uid = firebase.auth().currentUser.uid;
  await firebase.database().ref().update({
    [`users/${uid}/seriesRatings/${key}`]: null,
    [`seriesRatings/${key}/${uid}`]: null,
  });
}

// Для ленты и каталога сохраняем отдельные подписки. При выходе сбрасываем обе.
function observeContentActivity(filmsPath, showsPath, handlers) {
  const db = firebase.database();
  let records = [];
  let session;
  const stops = [filmsPath, showsPath].map((path, index) => observeSignedInQuery(db.ref(path), {
    onSession(user) {
      if (session === user) return;
      session = user;
      records = [];
      handlers.onSession?.(user);
    },
    onValue(snapshot) {
      records[index] = snapshot.val() || {};
      handlers.onValue({ val: () => ({ ...records[0], ...records[1] }) });
    },
    onError(error) {
      records[index] = {};
      if (records[1 - index]) handlers.onValue({ val: () => records[1 - index] });
      else handlers.onError(error);
    },
  }));
  return () => stops.forEach(stop => stop());
}

function activityTitles(cards) {
  return new Map(cards.map(card => [card.key, {
    ...card, title: card.title + (card.season ? " · " + seriesCardFacts(card).label : ""),
  }]));
}
