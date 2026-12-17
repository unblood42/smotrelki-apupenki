/* Личные отметки не меняют прогресс отдельных марафонов. */
window.filmWatchStatus = (() => {
  let session = null;

  function isWatched(id, data = session?.data) {
    const record = data?.film?.[id];
    return record?.manual?.value ?? Boolean(record?.automatic || data?.history?.film?.[id]);
  }

  // Первоначальный снимок хранится отдельно, чтобы не затронуть параллельные записи.
  function collectHistory(uid, ratings, comments, marathons) {
    const film = {};
    for (const marathon of Object.values(marathons || {})) {
      for (const [id, entry] of Object.entries(marathon?.films || {})) {
        if (entry?.watchedBy?.[uid] === true && /^\d+$/.test(id)) film[id] = "marathon";
      }
    }
    for (const comment of Object.values(comments || {})) {
      if (comment?.uid !== uid || !/^\d+$/.test(comment.filmId)) continue;
      if (comment.text) film[comment.filmId] = "review";
      if (comment.ratingSnapshot) film[comment.filmId] = "rating";
    }
    for (const id of Object.keys(ratings || {})) {
      if (/^\d+$/.test(id)) film[id] = "rating";
    }
    return film;
  }

  async function importHistory(active, ratings) {
    const db = firebase.database();
    const [comments, marathons] = await Promise.all([
      db.ref("comments").orderByChild("uid").equalTo(active.uid).once("value"),
      db.ref("marathons").once("value"),
    ]);
    if (session !== active) return;
    const film = collectHistory(active.uid, ratings, comments.val(), marathons.val());
    await active.ref.child("history").transaction((current) =>
      current ? undefined : { film, at: firebase.database.ServerValue.TIMESTAMP });
  }

  function action(seen) {
    return seen ? "Снять отметку о просмотре" : "Отметить просмотренным";
  }

  function button(film, withLabel = false) {
    if (!/^\d+$/.test(film.id)) return "";
    const seen = isWatched(film.id);
    return `<button type="button" class="film-watch-toggle${withLabel ? " theme-button theme-button--glass" : ""}"
      data-watch-id="${film.id}" title="${action(seen)}" aria-pressed="${seen}"
      aria-label="Просмотрено: ${escapeHtml(film.title)}" ${session?.ready && !session.pending.has(String(film.id)) ? "" : "disabled"}>
      ${filmWatchEye}
      ${withLabel ? "<span>Просмотрено</span>" : ""}
    </button>`;
  }

  function refresh() {
    for (const btn of document.querySelectorAll("[data-watch-id]")) {
      const id = btn.dataset.watchId;
      const seen = isWatched(id);
      btn.disabled = !session?.ready || session.pending.has(id);
      if (btn.getAttribute("aria-pressed") === String(seen)) continue;
      btn.setAttribute("aria-pressed", String(seen));
      btn.title = action(seen);
    }
  }

  function reset() {
    if (!session) return;
    session.ref.off("value", session.listener);
    session = null;
    refresh();
  }

  function connect(uid, userData) {
    reset();
    const ref = firebase.database().ref(`users/${uid}/watched`);
    const active = { uid, ref, pending: new Set(), data: userData.watched };
    session = active;
    active.listener = (snapshot) => {
      if (active !== session) return;
      active.data = snapshot.val();
      active.ready = true;
      refresh();
    };
    ref.on("value", active.listener, () => {
      if (active === session) reset();
    });
    if (!userData.watched?.history) {
      importHistory(active, userData.ratings).catch(() => {
        if (active === session) console.warn("История просмотров загрузится при следующем входе.");
      });
    }
  }

  document.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-watch-id]");
    const active = session;
    if (!btn || !active?.ready || firebase.auth().currentUser?.uid !== active.uid) return;
    const id = btn.dataset.watchId;
    if (active.pending.has(id)) return;
    active.pending.add(id);
    refresh();
    try {
      await active.ref.child(`film/${id}/manual`).set({
        value: !isWatched(id), at: firebase.database.ServerValue.TIMESTAMP,
      });
    } catch {
      if (session === active) alert("Не удалось сохранить отметку просмотра. Попробуйте ещё раз.");
    } finally {
      active.pending.delete(id);
      if (session === active) refresh();
    }
  });

  return { button, connect, reset, isWatched };
})();
