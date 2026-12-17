const adminSeries = (() => {
  const el = (name) => document.getElementById("series-" + name);
  const controls = el("controls");
  const editor = el("editor");
  const status = el("status");
  let session = 0;
  let catalog = {};
  let candidates = [];
  let draft = null;
  let ready = false;

  function message(text, style = "admin-muted") {
    status.className = style;
    status.textContent = text;
  }

  async function run(label, action) {
    if (firebase.auth().currentUser?.uid !== ADMIN_UID) return;
    const active = session;
    const current = () => active === session && firebase.auth().currentUser?.uid === ADMIN_UID;
    controls.disabled = true;
    el("retry").hidden = true;
    message(label);
    try {
      await action(current);
    } catch (error) {
      if (!current()) return;
      const reason = error.code === "PERMISSION_DENIED"
        ? "Firebase отклонил операцию. Проверьте права и правила для сериалов."
        : /^[А-ЯЁ]/.test(error.message) ? error.message : "Не удалось выполнить запрос. Попробуйте ещё раз.";
      message(reason, "admin-error");
      el("retry").hidden = ready;
    } finally {
      if (current()) controls.disabled = !ready;
    }
  }

  async function read(path) {
    const snapshot = await firebase.database().ref(path).once("value");
    return snapshot.val() || {};
  }

  function load() {
    return run("Загружаем сериалы…", async (current) => {
      const records = await read("series");
      if (!current()) return;
      catalog = records;
      ready = true;
      renderList();
      message("");
    });
  }

  function setAccess(allowed) {
    session++;
    controls.disabled = true;
    ready = false;
    catalog = {};
    el("filter").value = "";
    closeEditor();
    clearSearch();
    renderList();
    if (allowed) load();
  }

  const art = (item) => item.tmdbPosterPath || item.poster;
  function poster(path, large = false) {
    const image = path
      ? `<img loading="lazy" src="${escapeHtml(TMDB_IMAGE_BASE_URL + path)}" alt="">`
      : '<span class="poster-placeholder" aria-hidden="true">—</span>';
    return `<span class="admin-poster${large ? " admin-poster-large" : ""}">${image}</span>`;
  }

  function title(series) {
    const year = series.firstAirDate?.slice(0, 4);
    return series.title + (year ? ` (${year})` : "");
  }

  function findId(records, tmdbId) {
    return Object.keys(records).find((key) => records[key]?.tmdbId === tmdbId);
  }

  function homeCount(series) {
    return Number(series.showOnHome) + seriesRecords(series.standaloneSeasons).length;
  }

  function row(series, id, result = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "candidate-item admin-row";
    const note = result ? series.description || series.originalTitle :
      `Сезонов: ${series.seasonCount} · Карточек на главной: ${homeCount(series)}`;
    button.innerHTML = `${poster(art(series))}
      <span class="admin-row-info">
        <span class="admin-row-title">${escapeHtml(title(series))}</span>
        <span class="admin-meta admin-candidate-summary">${escapeHtml(note)}</span>
      </span>
      <span class="admin-meta">${result ? id ? "Уже в каталоге · Открыть" : "Выбрать →" : "Изменить"}</span>`;
    button.addEventListener("click", () => openEditor(id, series.tmdbId));
    return button;
  }

  function renderList() {
    const items = Object.entries(catalog).filter(([, item]) => item);
    el("count").textContent = items.length;
    const query = el("filter").value.toLowerCase().trim();
    const matches = items.filter(([, item]) => matchesSearch(item, query))
      .sort(([, a], [, b]) => a.title.localeCompare(b.title, "ru"));
    el("list").replaceChildren(...matches.map(([id, series]) => row(series, id)));
    if (!matches.length) el("list").textContent = items.length ? "Совпадений нет." : "В каталоге пока нет сериалов.";
  }

  function renderSearch() {
    el("results").hidden = false;
    el("candidates").replaceChildren(...candidates.map((item) => row(item, findId(catalog, item.tmdbId), true)));
    if (!candidates.length) el("candidates").textContent = "Ничего не найдено. Попробуйте другое название или уберите год.";
  }

  function clearSearch() {
    candidates = [];
    el("search").reset();
    el("results").hidden = true;
    el("candidates").replaceChildren();
    message("");
  }

  el("search").addEventListener("submit", (event) => {
    event.preventDefault();
    const query = el("title").value.trim();
    if (!query) return el("title").focus();
    el("results").hidden = true;
    run("Ищем в TMDB…", async (current) => {
      const results = await SeriesTMDB.search(query, el("year").value);
      if (!current()) return;
      candidates = results;
      renderSearch();
      message("");
    });
  });

  function openEditor(id, tmdbId) {
    run("Загружаем сведения о сериале…", async (current) => {
      let original;
      let preview;
      if (id) {
        const [series, seasons] = await Promise.all([read(`series/${id}`), read(`seriesSeasons/${id}`)]);
        if (series.tmdbId !== tmdbId) throw new Error("Запись изменилась. Перезагрузите страницу.");
        original = { series, seasons };
        preview = structuredClone(original);
      } else {
        preview = await SeriesTMDB.details(tmdbId);
      }
      if (!current()) return;
      draft = { id, original, preview, refresh: false };
      el("browser").hidden = true;
      editor.hidden = false;
      el("refresh").hidden = !id;
      el("home").checked = preview.series.showOnHome ?? true;
      renderEditor(preview.series.standaloneSeasons || {});
      message("");
      editor.scrollIntoView({ block: "nearest" });
    });
  }

  function closeEditor() {
    draft = null;
    editor.hidden = true;
    el("browser").hidden = false;
    el("preview").replaceChildren();
    el("seasons").replaceChildren();
    message("");
  }

  function choosePoster(item, button) {
    const { preview } = draft;
    const label = item === preview.series ? item.title : `${preview.series.title} · ${item.title}`;
    openAdminPosterPicker({ ...item, title: label }, (path) => {
      item.tmdbPosterPath = path || null;
    }, () => {
      if (draft?.preview !== preview) return;
      renderEditor(selectionMap());
      document.getElementById(button.id).focus();
    }, () => SeriesTMDB.posters(preview.series.tmdbId, item.seasonNumber));
  }

  function posterButton(container, item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme-button theme-button--glass";
    button.id = "series-poster-" + (item.seasonNumber ?? "main");
    button.textContent = item.tmdbPosterPath ? "Сменить постер" : "Выбрать постер";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => choosePoster(item, button));
    container.append(button);
  }

  function renderEditor(selected) {
    el("sources").hidden = !draft.id;
    if (draft.id) el("sources").href = contentLink({ type: "series", id: draft.id });
    const { series, seasons } = draft.preview;
    const preview = el("preview");
    const stats = [`Сезонов: ${series.seasonCount}`, `Эпизодов: ${series.episodeCount}`];
    if (series.rating) stats.push(`TMDB: ${series.rating.toFixed(1)}`);
    preview.innerHTML = `${poster(art(series), true)}
      <div class="admin-row-info">
        <h3>${escapeHtml(title(series))}</h3>
        <p class="admin-meta">${escapeHtml([series.originalTitle, series.genres?.join(", ")].filter(Boolean).join(" · "))}</p>
        <p>${stats.join(" · ")}</p>
        <p class="admin-preview-description">${escapeHtml(series.description)}</p>
        <div class="admin-actions"></div>
      </div>`;
    posterButton(preview.querySelector(".admin-actions"), series);
    const rows = seriesRecords(seasons).map((season) => {
      const n = season.seasonNumber;
      const label = n ? `Сезон ${n}` : "Спецвыпуски";
      const details = [season.title !== label && season.title, season.airDate?.slice(0, 4), `Серий: ${season.episodeCount}`];
      const line = document.createElement("div");
      line.className = "admin-row";
      line.innerHTML = `${poster(art(season) || art(series))}
        <div class="admin-row-info">
          <strong>${label}${draft.refresh && !draft.original.seasons[n] ? " · Новый" : ""}</strong>
          <span class="admin-meta">${escapeHtml(details.filter(Boolean).join(" · "))}</span>
        </div>
        <div class="series-season-actions">
          <label class="series-check"><input type="checkbox" name="season" value="${n}" aria-label="${label} отдельно" /> Отдельно</label>
        </div>`;
      line.querySelector("input").checked = Boolean(selected[n]);
      posterButton(line.querySelector(".series-season-actions"), season);
      return line;
    });
    el("seasons").replaceChildren(...rows);
    if (!rows.length) el("seasons").textContent = "У сериала пока нет сезонов.";
    el("all").disabled = el("none").disabled = !rows.length;
    el("save").textContent = !draft.id ? "Добавить сериал" : draft.refresh ? "Сохранить обновление" : "Сохранить настройки";
    countSelected();
  }

  function selectionMap() {
    return Object.fromEntries([...editor.querySelectorAll("[name=season]:checked")].map((box) => [box.value, true]));
  }

  function countSelected() {
    const count = Number(el("home").checked) + Object.keys(selectionMap()).length;
    el("total").textContent = `Карточек: ${count}`;
    el("warning").hidden = count > 0;
  }

  function refresh() {
    run("Проверяем обновления в TMDB…", async (current) => {
      const incoming = await SeriesTMDB.details(draft.preview.series.tmdbId);
      if (!current()) return;
      draft.preview = seriesRefreshPreview(draft.preview, incoming);
      draft.refresh = true;
      renderEditor(selectionMap());
      message("Предпросмотр обновлён. При сохранении будут проверены и загружены эпизоды всех сезонов.");
    });
  }

  async function save(current) {
    const { id, original, preview } = draft;
    const db = firebase.database();
    const key = id || db.ref("series").push().key;
    const options = {
      showOnHome: el("home").checked,
      standaloneSeasons: Object.keys(selectionMap()),
      onProgress(index, count) {
        if (!current()) throw new Error("Сеанс завершён.");
        message(`Загружаем эпизоды… Сезон ${index} из ${count}`);
      },
    };
    let updates;
    if (!id) {
      updates = await prepareNewSeriesImport(key, preview, options);
    } else if (draft.refresh) {
      const episodes = await read(`seriesEpisodes/${id}`);
      updates = await prepareSeriesRefresh(id, { ...original, episodes }, preview, options);
    } else {
      updates = prepareSeriesSettings(id, preview, options);
    }
    if (!current()) return;
    message("Проверяем каталог…");
    const [latest, seasons] = await Promise.all([read("series"), id && read(`seriesSeasons/${id}`)]);
    if (!current()) return;
    catalog = latest;
    renderList();
    loadAdminCollections();
    if (candidates.length) renderSearch();
    const duplicate = findId(latest, preview.series.tmdbId);
    if (duplicate && duplicate !== id) throw new Error("Сериал уже добавлен. Вернитесь к списку и откройте его.");
    if (id && (JSON.stringify(original.series) !== JSON.stringify(latest[id]) ||
        JSON.stringify(original.seasons) !== JSON.stringify(seasons))) {
      throw new Error("Запись изменилась. Вернитесь к списку и откройте сериал заново.");
    }
    message("Сохраняем…");
    await db.ref().update(updates);
    if (!current()) return;
    catalog[key] = updates[`series/${key}`] || {
      ...preview.series, ...seriesCardSelection(key, preview.seasons, options),
    };
    closeEditor();
    clearSearch();
    el("filter").value = "";
    renderList();
    message(`«${preview.series.title}» — ${id ? "изменения сохранены" : "сериал добавлен"}.`, "admin-success");
  }

  editor.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!el("warning").hidden && !confirm("Скрыть все карточки этого сериала с главной?")) return;
    run("Готовим данные…", save);
  });
  editor.addEventListener("change", countSelected);
  for (const action of ["all", "none"]) {
    el(action).addEventListener("click", () => {
      for (const box of editor.querySelectorAll("[name=season]")) box.checked = action === "all";
      countSelected();
    });
  }
  el("retry").addEventListener("click", load);
  el("refresh").addEventListener("click", refresh);
  el("filter").addEventListener("input", renderList);
  el("clear").addEventListener("click", clearSearch);
  el("back").addEventListener("click", closeEditor);
  el("cancel").addEventListener("click", closeEditor);
  return { setAccess };
})();
