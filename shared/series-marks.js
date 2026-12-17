// Одна запись на сериал. whole включает и будущие сезоны. При снятии одной
// отметки разворачиваем её в отдельные отметки оставшихся сезонов.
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

const seriesMarks = (() => {
  const guestKey = "seriesFavorites";
  const kinds = ["seriesFavorites", "seriesWatched"];
  let state = null;
  const guestData = () => {
    try { return JSON.parse(localStorage.getItem(guestKey)) || {}; }
    catch { return {}; }
  };

  function connect(redraw) {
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
    return seriesIsMarked(state?.values[kind]?.[card.ref.id], wholeOnly ? undefined : card.ref.seasonNumber);
  }

  function enabled(kind, id) {
    return Boolean(state?.values[kind]) && !state.busy.has(kind + id);
  }

  async function toggle(kind, card, cards, redraw) {
    const active = state;
    const { id, seasonNumber } = card.ref;
    if (!enabled(kind, id) || firebase.auth().currentUser?.uid !== active.uid) return;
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
  return { connect, marked, enabled, toggle };
})();
