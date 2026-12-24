// Избранное и старые отметки просмотра хранятся на уровне сериала или сезона.
function seriesIsMarked(record, number) {
  return record?.whole === true || (number !== undefined && record?.seasons?.[number] === true);
}

function changeSeriesMark(record, number, checked, seasonNumbers) {
  if (number === undefined) return checked ? { whole: true } : null;
  if (record?.whole && checked) return record;
  const seasons = { ...record?.seasons };
  if (record?.whole) for (const n of seasonNumbers) seasons[n] = true;
  if (checked) seasons[number] = true;
  else delete seasons[number];
  return Object.values(seasons).some(value => value === true) ? { seasons } : null;
}

// В Firebase плотные числовые ключи могут прийти массивами с пропусками.
function progressEpisodes(data) {
  return Object.entries(data || {}).flatMap(([season, episodes]) =>
    Object.values(episodes || {}).filter(Boolean).map(ep => ({
      seasonNumber: Number(season), episodeNumber: ep.episodeNumber, airDate: ep.airDate,
    }))).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
}

function progressDay() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// У прежних отметок whole/seasons нет даты создания. Не распространяем их на новые премьеры.
const legacyWatchThrough = "2026-12-25";

function episodeSeen(record, ep) {
  return record?.episodes?.[ep.seasonNumber]?.[ep.episodeNumber] === true ||
    ((!ep.airDate || ep.airDate <= legacyWatchThrough) && seriesIsMarked(record, ep.seasonNumber));
}

function inProgressScope(ep, season) {
  return season === undefined ? ep.seasonNumber > 0 : ep.seasonNumber === season;
}

function seriesProgress(record, episodes, season, today = progressDay()) {
  const released = episodes.filter(ep => inProgressScope(ep, season) && ep.airDate && ep.airDate <= today);
  const missing = released.filter(ep => !episodeSeen(record, ep));
  const total = released.length;
  return { total, seen: total - missing.length, complete: total > 0 && !missing.length, next: missing[0] };
}

function changeProgress(record, episodes, season, number, checked, today = progressDay()) {
  // При первой ручной правке фиксируем старые отметки по номерам вышедших серий.
  const result = {};
  // Сохраняем отметки, добавленные с другого устройства для ещё не загруженных здесь серий.
  for (const [n, entries] of Object.entries(record?.episodes || {})) {
    if (entries) result[n] = { ...entries };
  }
  for (const ep of episodes) {
    if (ep.airDate > today) continue;
    const targeted = inProgressScope(ep, season) &&
      (number === undefined ? Boolean(ep.airDate) || !checked : ep.episodeNumber === number);
    const keep = targeted ? checked : episodeSeen(record, ep);
    if (keep) (result[ep.seasonNumber] ??= {})[ep.episodeNumber] = true;
    else if (targeted && result[ep.seasonNumber]) {
      delete result[ep.seasonNumber][ep.episodeNumber];
    }
  }
  for (const n of Object.keys(result)) {
    if (!Object.values(result[n]).some(Boolean)) delete result[n];
  }
  return Object.keys(result).length ? { episodes: result } : null;
}

const seriesMarks = (() => {
  const guestKey = "seriesFavorites";
  const kinds = ["seriesFavorites", "seriesWatched"];
  let state = null;
  const episodes = new Map();
  const requests = new Map();

  function register(id, data) {
    episodes.set(id, progressEpisodes(data));
  }

  function loadEpisodes(id) {
    if (episodes.has(id)) return Promise.resolve();
    if (!requests.has(id)) {
      requests.set(id, firebase.database().ref("seriesEpisodes/" + id).once("value")
        .then(snap => register(id, snap.val())).finally(() => requests.delete(id)));
    }
    return requests.get(id);
  }

  function progress(id, season) {
    if (!state?.values.seriesWatched || !episodes.has(id)) return null;
    return seriesProgress(state.values.seriesWatched[id], episodes.get(id), season);
  }

  function seen(id, season, number) {
    const ep = episodes.get(id)?.find(item => item.seasonNumber === season && item.episodeNumber === number);
    return Boolean(ep && episodeSeen(state?.values.seriesWatched?.[id], ep));
  }
  const guestData = () => {
    try { return JSON.parse(localStorage.getItem(guestKey)) || {}; }
    catch { return {}; }
  };

  function connect(redraw) {
    let day = progressDay();
    function checkDate() {
      if (day === progressDay()) return;
      day = progressDay();
      if (state?.uid) redraw();
    }
    window.setInterval?.(checkDate, 60000);
    document.addEventListener("visibilitychange", checkDate);
    firebase.auth().onAuthStateChanged(user => {
      state?.stops.forEach(stop => stop());
      const active = { uid: user?.uid, values: {}, busy: new Set(), stops: [] };
      state = active;
      if (!user) active.values.seriesFavorites = guestData();
      redraw();
      if (!user) return;
      for (const kind of kinds) {
        const ref = firebase.database().ref(`users/${user.uid}/${kind}`);
        const listener = snap => {
          if (state !== active) return;
          active.values[kind] = snap.val() || {};
          if (kind === "seriesWatched") {
            const ids = Object.keys(active.values[kind]).filter(id => !episodes.has(id));
            if (ids.length) Promise.allSettled(ids.map(loadEpisodes)).then(() => {
              if (state === active) redraw();
            });
          }
          redraw();
        };
        ref.on("value", listener, () => {
          if (state !== active) return;
          delete active.values[kind];
          redraw();
        });
        active.stops.push(() => ref.off("value", listener));
      }
    });
    window.addEventListener("storage", event => {
      if (state && !state.uid && (event.key === guestKey || event.key === null)) {
        state.values.seriesFavorites = guestData();
        redraw();
      }
    });
  }

  function marked(kind, card, wholeOnly = false) {
    if (kind === "seriesWatched") {
      const status = progress(card.ref.id, card.ref.seasonNumber);
      if (status) return status.complete;
    }
    return seriesIsMarked(state?.values[kind]?.[card.ref.id], wholeOnly ? undefined : card.ref.seasonNumber);
  }

  function enabled(kind, id) {
    return Boolean(state?.values[kind]) && !state.busy.has(kind + id);
  }

  async function toggle(kind, card, cards, redraw, number, reset = false) {
    const active = state;
    const { id, seasonNumber } = card.ref;
    if (!enabled(kind, id) || firebase.auth().currentUser?.uid !== active.uid) return;
    if (kind === "seriesWatched") {
      const busyKey = kind + id;
      active.busy.add(busyKey);
      redraw();
      try {
        await loadEpisodes(id);
        if (state !== active || firebase.auth().currentUser?.uid !== active.uid) return;
        const list = episodes.get(id);
        const today = progressDay();
        const ep = list.find(item => item.seasonNumber === seasonNumber && item.episodeNumber === number);
        const status = progress(id, seasonNumber);
        if (!status || (number !== undefined && (!ep || ep.airDate > today))) return;
        if (!ep && !status.total && !reset) {
          alert("Нет вышедших серий с известной датой.");
          return;
        }
        const checked = !reset && !(ep ? seen(id, seasonNumber, number) : status.complete);
        if (!checked && !ep && !confirm(seasonNumber === undefined
          ? "Сбросить просмотр всех обычных сезонов? Спецвыпуски сохранятся."
          : "Сбросить отметки всех эпизодов этого сезона?")) return;
        const ref = firebase.database().ref(`users/${active.uid}/seriesWatched/${id}`);
        await ref.transaction(previous => changeProgress(previous, list, seasonNumber, number, checked, today), undefined, false);
      } catch {
        if (state === active) alert("Не удалось сохранить прогресс. Попробуйте ещё раз.");
      } finally {
        active.busy.delete(busyKey);
        if (state === active) redraw();
      }
      return;
    }
    const checked = !marked(kind, card);
    const breaksWhole = !checked && seasonNumber !== undefined && marked(kind, card, true);
    if (kind === guestKey && breaksWhole &&
        !confirm("Убрать сезон из избранного? Карточка сериала целиком пропадёт из избранного. Остальные сезоны останутся.")) return;
    const numbers = cards.filter(entry => entry.ref.id === id && entry.season).map(entry => entry.ref.seasonNumber);
    function update(previous) {
      // Другое окно могло выбрать весь сериал после открытия карточки.
      if (kind === guestKey && previous?.whole && !checked && seasonNumber !== undefined && !breaksWhole) return;
      return changeSeriesMark(previous, seasonNumber, checked, numbers);
    }
    active.busy.add(kind + id);
    redraw();
    try {
      if (active.uid) {
        const ref = firebase.database().ref(`users/${active.uid}/${kind}/${id}`);
        const result = await ref.transaction(update, undefined, false);
        if (!result.committed && state === active) alert("Избранное изменилось в другом окне. Проверьте отметку и повторите действие.");
      } else {
        const values = guestData();
        const next = update(values[id]);
        if (next === undefined) return;
        if (next) values[id] = next;
        else delete values[id];
        localStorage.setItem(guestKey, JSON.stringify(values));
        active.values[kind] = values;
      }
    } catch {
      if (state === active) alert("Не удалось сохранить отметку. Попробуйте ещё раз.");
    } finally {
      active.busy.delete(kind + id);
      if (state === active) redraw();
    }
  }
  return { connect, marked, enabled, toggle, register, progress, seen };
})();
