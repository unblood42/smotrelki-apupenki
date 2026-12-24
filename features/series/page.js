// Ссылки загружаем отдельно. Ошибка чтения не должна открыть пустой редактор поверх сохранённых данных.
document.addEventListener("DOMContentLoaded", async () => {
  const root = document.getElementById("series-detail");
  const player = document.getElementById("series-player");
  const params = new URLSearchParams(location.search);
  const esc = escapeHtml;
  const db = firebase.database();
  const read = async path => (await db.ref(path).once("value")).val();
  let ref;
  try {
    ref = contentRef(params.has("season")
      ? { type: "season", id: params.get("id"), seasonNumber: params.get("season") }
      : { type: "series", id: params.get("id") });
  } catch {
    root.textContent = "Некорректная ссылка на сериал.";
    return;
  }
  const { id, seasonNumber: n } = ref;
  root.setAttribute("aria-busy", "true");
  root.innerHTML = detailSkeleton() + (n === undefined
    ? '<div class="season-grid"></div>'
    : '<div class="skeleton-line episode-placeholder"></div>'.repeat(5));
  if (n === undefined) renderSkeletons(root.querySelector(".season-grid"), 4);
  const home = contentLink({ type: "series", id });
  const sourcePath = "seriesSources/" + id + "/";
  const button = "theme-button theme-button--glass";
  const values = data => Object.values(data || {}).filter(Boolean);
  function image(url, kind) {
    if (!url) return '<div class="poster-placeholder"><i class="fas fa-tv" aria-hidden="true"></i></div>';
    return `<div class="series-image skeleton-poster ${kind}"><img loading="lazy" src="${esc(url)}" alt=""></div>`;
  }
  root.addEventListener("load", event => {
    const frame = event.target.closest(".series-image");
    if (frame) frame.classList.remove("skeleton-poster");
  }, true);
  root.addEventListener("error", event => {
    const frame = event.target.closest(".series-image");
    if (!frame) return;
    if (frame.classList.contains("series-still")) frame.remove();
    else frame.outerHTML = image("");
  }, true);
  const poster = card => image(card.poster, "series-art");
  const sources = new Map();
  let isAdmin = false;
  function renderSource(block) {
    const { path, fallback } = block.dataset;
    const record = sources.get(path);
    const links = values(record?.links).map(filmSourceInfo).filter(Boolean);
    const recording = filmRecordingUrl(record?.recording);
    const main = !path.startsWith("episodes/");
    const actions = main ? [] : links.map(({ name, href, embedUrl }) => `
      ${embedUrl ? `<button type="button" class="${button}" data-player="${esc(embedUrl)}">▶ ${esc(name)}</button>` : ""}
      <a class="${button}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${embedUrl ? "Открыть в " : ""}${esc(name)} ↗</a>`);
    if (main) {
      root.querySelector("#film-sources")?.remove();
      if (links.length) {
        actions.push(`<button type="button" class="theme-button theme-button--capsule theme-button--primary" id="film-show-sources" aria-controls="film-sources" aria-expanded="false"><i class="fas fa-play" aria-hidden="true"></i> Смотреть ${n === undefined ? "сериал" : "сезон"}</button>`);
        root.querySelector(".series-hero").insertAdjacentHTML("afterend", renderFilmSources(links));
      }
    }
    if (!links.length && fallback) actions.push(fallback === "season"
      ? '<a class="theme-button theme-button--glass" href="#watch">Открыть сезон</a>'
      : `<a class="${button}" href="${home}#watch">Открыть сериал</a>`);
    if (recording) actions.push(`<a class="${button}" href="${esc(recording)}" target="_blank" rel="noopener noreferrer"><i class="fab fa-telegram" aria-hidden="true"></i> Запись нашего просмотра</a>`);
    block.innerHTML = `<div class="series-actions film-viewing-actions">${actions.join("") || "<span>Источников пока нет</span>"}</div>`;
    if (main) setupFilmSources(root);
    if (!isAdmin) return;
    block.insertAdjacentHTML("beforeend", sourceEditor(values(record?.links), recording));
  }

  root.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const block = form.closest("[data-path]");
    if (!block || firebase.auth().currentUser?.uid !== ADMIN_UID) return;
    const status = form.querySelector('[role="status"]');
    const path = block.dataset.path;
    const parsed = readSourceEditor(form, status);
    if (!parsed) return;
    const { links, recording } = parsed;
    const value = { ...(links.length && { links }), ...(recording && { recording }) };
    if (!links.length && !recording && sources.get(path) && !confirm("Удалить источники просмотра этой карточки?")) return;
    const submit = form.querySelector("button");
    submit.disabled = true;
    status.textContent = "Сохранение…";
    try {
      await db.ref(sourcePath + path).set(Object.keys(value).length ? value : null);
      sources.set(path, value);
      if (path === "seasons/" + n) {
        for (const other of root.querySelectorAll('[data-path^="episodes/"]')) {
          other.dataset.fallback = links.length ? "season" : "series";
          const fallback = other.querySelector('.series-actions a:not([target])[href$="#watch"]');
          if (fallback) {
            fallback.href = links.length ? "#watch" : home + "#watch";
            fallback.textContent = links.length ? "Открыть сезон" : "Открыть сериал";
          }
        }
      }
      renderSource(block);
      block.insertAdjacentHTML("beforeend", '<span role="status">Сохранено</span>');
    } catch {
      status.textContent = "Сохранить не удалось. Проверьте подключение и права доступа.";
      submit.disabled = false;
    }
  });

  player.addEventListener("close", () => player.querySelector("iframe")?.remove());
  root.addEventListener("click", event => {
    const embed = filmEmbedInfo(event.target.closest("[data-player]")?.dataset.player);
    if (!embed) return;
    const frame = document.createElement("iframe");
    frame.src = embed.embedUrl;
    frame.title = "Видеоплеер";
    frame.allowFullscreen = true;
    player.append(frame);
    player.showModal();
  });

  try {
    const level = n === undefined ? "main" : "seasons/" + n;
    const [show, seasons, episodeData, sourceData] = await Promise.all([
      read("series/" + id), read("seriesSeasons/" + id),
      read(`seriesEpisodes/${id}`),
      Promise.all([read(sourcePath + level), n === undefined ? null : read(sourcePath + "episodes/" + n)]).catch(() => null),
    ]);
    if (!show || (n !== undefined && !seasons?.[n])) {
      root.innerHTML = `<p>${show ? "Сезон не найден" : "Сериал не найден"}</p><a class="text-link" href="${show ? home : "index.html"}">${show ? "К сериалу" : "В каталог"}</a>`;
      return;
    }
    const cards = buildSeriesCards({ [id]: show }, { [id]: seasons });
    const current = cards.find(card => card.key === contentKey(ref));
    const { label, years, countText, subtitle } = seriesCardFacts(current);
    const title = show.title + (current.season ? " · " + label : "");
    document.title = title + " · Смотрелки-апупенки";
    const list = cards.slice(1).sort((a,b) => a.season.seasonNumber - b.season.seasonNumber);
    const hasSeasonLinks = values(sourceData?.[0]?.links).some(filmSourceInfo);
    seriesMarks.register(id, episodeData);
    const items = values(episodeData?.[n]).sort((a,b) => a.episodeNumber - b.episodeNumber);
    sources.set(level, sourceData?.[0]);
    const controls = (path, fallback) => sourceData
      ? `<div data-path="${path}" data-fallback="${fallback}"></div>`
      : "<p>Не удалось загрузить источники. Обновите страницу.</p>";
    const seasonLinks = list.map(card => {
      const facts = seriesCardFacts(card);
      return `<a class="season-link ${current.season ? button : ""}" data-season="${card.ref.seasonNumber}" href="${contentLink(card.ref)}" ${current === card ? 'aria-current="page"' : ""}>
        ${current.season ? "" : poster(card)}<strong>${facts.label}</strong>
        ${current.season ? "" : `<span>${esc(facts.subtitle || "")}</span><small>${facts.years} · ${facts.countText}</small>`}
      </a>`;
    }).join("");
    root.innerHTML = `
      <section class="film-detail-card series-hero">
        <div class="film-poster-column">
          <div class="film-detail-poster">${poster(current)}</div>
          <a class="theme-button theme-button--glass film-poster-gallery-trigger" href="${current.season ? home : "index.html"}"><span class="button-back-arrow" aria-hidden="true"></span>${current.season ? "Все сезоны" : "В каталог"}</a>
        </div>
        <div class="film-detail-info">
          <h2>${esc(title)}</h2>
          <p class="film-detail-meta">${esc([years, countText, subtitle].filter(Boolean).join(" · "))}</p>
          ${show.creators?.length ? `<p><strong>${show.creators.length === 1 ? "Создатель" : "Создатели"}:</strong> ${esc(show.creators.join(", "))}</p>` : ""}
          <div class="film-genres">${values(show.genres).map(genre => `<span class="film-genre">${esc(genre)}</span>`).join("")}</div>
          ${(current.season || show).rating ? `<p class="film-tmdb-rating"><strong>Рейтинг TMDB:</strong> <span class="rating-circle rating-circle--tmdb">${esc(String((current.season || show).rating))}</span></p>` : ""}
          <div id="film-friends-rating-inline" class="film-friends-rating-inline" style="display:none"></div>
          <p class="film-description">${esc(current.season?.description || show.description || "")}</p>
          <div id="watch">${controls(level, current.season ? "series" : "")}</div>
          <div id="series-progress" aria-live="polite"></div>
          <div id="series-marks" class="film-viewing-actions"></div>
        </div>
      </section>
      <h3>Сезоны</h3>
      <div class="${current.season ? "glass-button-group" : "season-grid"}">${seasonLinks || "Сезонов пока нет"}</div>`;
    if (current.season) {
      root.insertAdjacentHTML("beforeend", "<h3>Эпизоды</h3>" + (items.length ? "" : "<p>Эпизодов пока нет</p>") +
        items.map(ep => {
          const number = ep.episodeNumber;
          const path = `episodes/${n}/${number}`;
          sources.set(path, sourceData?.[1]?.[number]);
          const facts = [ep.airDate, ep.durationMinutes && ep.durationMinutes + " мин"].filter(Boolean);
          return `<div class="episode-row">
            <button type="button" class="film-watch-toggle" data-episode="${number}" hidden
              aria-label="Просмотрено · серия ${number}">${filmWatchEye}</button>
            <details class="series-episode film-sources" id="episode-${number}">
            <summary>${number}. ${esc(ep.title)} <small>${esc(facts.join(" · "))}</small></summary>
            ${ep.still ? image(TMDB_IMAGE_BASE_URL + ep.still, "series-still") : ""}
            <p>${esc(ep.description || "Описания пока нет.")}</p>
            ${controls(path, hasSeasonLinks ? "season" : "series")}
          </details></div>`;
        }).join(""));
    }
    root.insertAdjacentHTML("beforeend", reviewSections(current.season ? "сезон" : "сериал"));
    const marks = root.querySelector("#series-marks");
    const panel = root.querySelector("#series-progress");
    function refreshProgress() {
      const status = seriesMarks.progress(id, n);
      const ready = seriesMarks.enabled("seriesWatched", id);
      panel.replaceChildren();
      for (const link of root.querySelectorAll(".season-grid [data-season]")) {
        const part = seriesMarks.progress(id, Number(link.dataset.season));
        link.querySelector(".season-count")?.remove();
        if (part?.total) link.insertAdjacentHTML("beforeend",
          `<small class="season-count">Просмотрено ${part.seen} из ${part.total}</small>`);
      }
      for (const eye of root.querySelectorAll("[data-episode]")) {
        const number = Number(eye.dataset.episode);
        const date = episodeData[n][number].airDate;
        const future = date > progressDay();
        eye.hidden = !status;
        eye.disabled = !ready || future;
        eye.title = future ? "Серия ещё не вышла" : "Отметка просмотра";
        eye.setAttribute("aria-pressed", String(!future && seriesMarks.seen(id, n, number)));
      }
      if (!status?.total) return;
      const { total, seen, next } = status;
      const percent = seen === total ? 100 : Math.floor(100 * seen / total);
      panel.innerHTML = `
        <span>Просмотрено ${seen} из ${total} · ${percent}%</span>
        <progress value="${seen}" max="${total}" aria-label="Прогресс просмотра"></progress>
        <div class="film-viewing-actions">
          ${next ? `<a class="${button}" href="${current.season ? `#episode-${next.episodeNumber}` : contentLink({ type: "episode", id, ...next })}" data-resume>
            ${seen ? "Продолжить" : "Начать просмотр"} · ${next.seasonNumber ? "Сезон " + next.seasonNumber : "Спецвыпуски"}, серия ${next.episodeNumber}</a>` : ""}
          ${seen && next ? `<button class="${button}" type="button" data-reset ${ready ? "" : "disabled"}>Сбросить прогресс</button>` : ""}
        </div>`;
    }
    function refreshMarks() {
      refreshProgress();
      const heart = seriesMarks.marked("seriesFavorites", current);
      const watched = seriesMarks.marked("seriesWatched", current);
      marks.innerHTML = `
        <button type="button" class="film-watch-toggle theme-button theme-button--glass" data-mark="seriesWatched"
          aria-pressed="${watched}" ${seriesMarks.enabled("seriesWatched", id) ? "" : "disabled"}>
          ${filmWatchEye} Просмотрено
        </button>
        <button type="button" class="theme-button theme-button--glass" data-mark="seriesFavorites"
          aria-pressed="${heart}" ${seriesMarks.enabled("seriesFavorites", id) ? "" : "disabled"}>
          <i class="${heart ? "fas" : "far"} fa-heart" aria-hidden="true"></i> ${heart ? "В избранном" : "В избранное"}
        </button>`;
    }
    seriesMarks.connect(refreshMarks);
    root.addEventListener("click", event => {
      const eye = event.target.closest("[data-episode]");
      if (eye) seriesMarks.toggle("seriesWatched", current, cards, refreshMarks, Number(eye.dataset.episode));
      if (event.target.closest("[data-reset]")) seriesMarks.toggle("seriesWatched", current, cards, refreshMarks, undefined, true);
      const resume = event.target.closest("[data-resume]");
      if (resume && resume.hash === location.hash) openAnchor();
    });
    marks.addEventListener("click", event => {
      const mark = event.target.closest("[data-mark]");
      if (mark) seriesMarks.toggle(mark.dataset.mark, current, cards, refreshMarks);
    });
    initRatingSystem(current.key);
    initFriendsRatings(current.key);
    initCommentsForFilm(current.key);
    const blocks = root.querySelectorAll("[data-path]");
    blocks.forEach(renderSource);
    firebase.auth().onAuthStateChanged(user => {
      if (isAdmin === (user?.uid === ADMIN_UID)) return;
      isAdmin = user?.uid === ADMIN_UID;
      blocks.forEach(renderSource);
    });
    function openAnchor() {
      const target = document.getElementById(location.hash.slice(1));
      if (target?.classList.contains("series-episode")) target.open = true;
      if (target) target.scrollIntoView();
    }
    window.addEventListener("hashchange", openAnchor);
    openAnchor();
  } catch {
    root.textContent = "Не удалось загрузить данные сериала. Попробуйте обновить страницу.";
  } finally {
    root.removeAttribute("aria-busy");
  }
});
