const profileSections = { showcase: "Витрина", favorites: "Избранное", ratings: "Оценки", reviews: "Отзывы", lists: "Списки", marathons: "Марафоны", common: "Общие фильмы" };
const profileShowcaseLabels = { films: "Фильмы", people: "Персоналии", lists: "Списки" };
const profilePickerLabels = { picks: "Добавить любимый фильм", favorites: "Добавить в избранное", lists: "Добавить список" };
const profileDefaultListId = "favorite-films";
const profileDefaultList = { name: "Любимые фильмы", shared: false };
const profileDateFormat = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" });
const profileContent = document.getElementById("profile-content");
const profileSkeleton = document.getElementById("profile-skeleton");
const profileStatus = document.getElementById("profile-status");
const profileSection = document.getElementById("profile-section");
const profileActivity = document.getElementById("profile-activity");
const profileShare = document.getElementById("profile-share");
const profileHandle = document.getElementById("profile-handle");
const profileShareFallback = document.getElementById("profile-share-fallback");
const profileShareInput = document.getElementById("profile-share-url");

let profileState;
let profileLoad = 0;
let activeListId = null;
let showcaseFilmTab = "picks";
let showcaseListTab = "lists";
let showcaseEditing = false;
let showcasePicker = "";
let showcaseQuery = "";
let showcaseSaving = false;
let sectionDestination = "";
let disposeFavoritesTrack;
let profilePicksSortable;

firebase.auth().onAuthStateChanged(openProfile);
window.addEventListener("hashchange", () => {
  if (!profileState) return;
  renderProfilePage();
  if (sectionDestination === location.hash) scrollToProfileSection();
  sectionDestination = "";
});
profileContent.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-profile-section-jump]");
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  if (link.hash === location.hash) {
    event.preventDefault();
    scrollToProfileSection();
  } else sectionDestination = link.hash;
});
document.getElementById("profile-sign-in").addEventListener("click", signInWithGoogle);
profileShare.addEventListener("click", copyProfileLink);
profileHandle.addEventListener("click", copyProfileLink);

async function copyProfileLink() {
  const state = profileState;
  if (!state) return;
  const url = new URL(state.shareLink, location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    if (profileState === state) {
      profileShareFallback.hidden = true;
      showProfileToast("Ссылка на профиль скопирована.");
    }
  } catch {
    if (profileState !== state) return;
    profileShareInput.value = url;
    profileShareFallback.hidden = false;
    profileShareInput.focus();
    profileShareInput.select();
  }
}

async function openProfile(viewer) {
  const load = ++profileLoad;
  const signIn = document.getElementById("profile-sign-in");
  profileState = null;
  disposeFavoritesTrack?.();
  disposeFavoritesTrack = null;
  profileContent.hidden = true;
  profileShareFallback.hidden = true;
  profileSkeleton.hidden = !viewer;
  if (profileCrop.open) profileCrop.close();
  signIn.hidden = Boolean(viewer);
  setProfileStatus(viewer ? "" : "Войди, чтобы открыть профиль.");
  if (!viewer) return;

  const params = new URLSearchParams(location.search);
  const byHandle = params.has("nick");
  const requestedHandle = normalizeProfileHandle(params.get("nick"));
  const db = firebase.database();

  try {
    const uid = byHandle
      ? requestedHandle && await readProfileValue(db.ref(`profileHandles/${requestedHandle}`))
      : params.get("user") || viewer.uid;
    if (load !== profileLoad) return;
    if (typeof uid !== "string" || !/^[\w-]{1,128}$/.test(uid)) {
      showProfileNotFound();
      return;
    }
    const own = viewer.uid === uid;
    const listsRef = db.ref(`profileLists/${uid}`);
    const listQuery = own ? listsRef : listsRef.orderByChild("shared").equalTo(true);
    const [profile, catalog, activity, lists, banner, posters, collections, marathons, viewerActivity] = await Promise.all([
      readProfile(uid),
      loadAllFilmsFromFirebase(),
      readProfileActivity(db, uid),
      readProfileValue(listQuery),
      readProfileValue(db.ref(`profileBanners/${uid}`)),
      readProfileValue(db.ref(`profilePosters/${uid}`)),
      readProfileValue(db.ref("collections")),
      readProfileValue(db.ref("marathons")),
      own ? null : readProfileActivity(db, viewer.uid).catch((error) => {
        console.error("Не удалось загрузить данные для общих фильмов.", error);
        return null;
      }),
    ]);
    if (load !== profileLoad) return;
    if (byHandle && requestedHandle !== profile.handle) {
      showProfileNotFound();
      return;
    }
    const handle = normalizeProfileHandle(profile.handle);
    const verifiedHandle = byHandle || (handle &&
      await readProfileValue(db.ref(`profileHandles/${handle}`)).catch(() => null) === uid);
    const favorites = own || profile.shareFavorites
      ? await readProfileValue(db.ref(`users/${uid}/favorites`))
      : null;
    if (load !== profileLoad) return;

    const films = new Map(catalog.filter((film) => film?.title).map((film) => [String(film.id), film]));
    const [cards, marks] = await Promise.all([
      collectionSeriesCards(db).catch(() => []),
      own ? readProfileValue(db.ref(`users/${uid}/seriesFavorites`)) : null,
    ]);
    if (load !== profileLoad) return;
    const seriesTitles = activityTitles(cards);
    const seriesFavorites = cards.filter(({ ref }) => {
      const flags = marks?.[ref.id];
      return flags?.whole ? ref.type === "series" : flags?.seasons?.[ref.seasonNumber] === true;
    }).map(card => card.key);
    const { ratings, comments } = activity;
    profileState = {
      uid, own, profile, banner, seriesTitles, seriesFavorites, posters: posters || {}, ratings, films,
      shareLink: verifiedHandle ? profileHandleLink(handle) : profileLink(uid),
      collections: collections || {}, marathons: marathons || {}, favorites: normalizeProfileFavorites(favorites),
      comments: Object.entries(comments).map(([id, entry]) => ({ ...entry, id }))
        .sort((a, b) => b.createdAt - a.createdAt),
      commonFilms: viewerActivity ? findCommonProfileFilms(activity, viewerActivity, films) : null,
      lists: lists || {}, filmToAdd: params.get("film"),
    };
    activeListId = null;
    showcaseFilmTab = "picks";
    showcaseListTab = "lists";
    showcaseEditing = false;
    showcasePicker = "";
    renderProfilePage();
    setProfileStatus("");
    profileSkeleton.hidden = true;
    profileContent.hidden = false;
  } catch (error) {
    if (load !== profileLoad) return;
    profileSkeleton.hidden = true;
    setProfileStatus("Не удалось загрузить профиль. Попробуй обновить страницу.");
    console.error(error);
  }
}

function showProfileNotFound() {
  profileSkeleton.hidden = true;
  setProfileStatus("Профиль не найден.");
}

function readProfileValue(ref) {
  return ref.once("value").then((snapshot) => snapshot.val());
}

async function readProfileActivity(db, uid) {
  const [ratings, comments, summaries, reviews] = await Promise.all([
    readProfileValue(db.ref(`users/${uid}/ratings`)),
    readProfileValue(db.ref("comments").orderByChild("uid").equalTo(uid)),
    readProfileValue(db.ref("seriesRatings")).catch(() => null),
    readProfileValue(db.ref("seriesComments").orderByChild("uid").equalTo(uid)).catch(() => null),
  ]);
  const current = {};
  for (const [key, index] of Object.entries(summaries || {})) {
    if (index?.[uid]) current[key] = index[uid];
  }
  return { ratings: { ...ratings, ...current }, comments: { ...comments, ...reviews } };
}

function profileActivityFilmIds({ ratings, comments }) {
  const fromComments = Object.values(comments)
    .filter((entry) => entry?.ratingSnapshot || (typeof entry?.text === "string" && entry.text.trim()))
    .map((entry) => String(entry.contentKey || entry.filmId));
  return new Set([...Object.keys(ratings), ...fromComments].filter((id) => /^\d+$/.test(id)));
}

function findCommonProfileFilms(activity, viewerActivity, films) {
  const viewerFilms = profileActivityFilmIds(viewerActivity);
  const title = (id) => films.get(id)?.title || id;
  return [...profileActivityFilmIds(activity)].filter((id) => viewerFilms.has(id))
    .sort((a, b) => title(a).localeCompare(title(b), "ru", { numeric: true }));
}

function normalizeProfileFavorites(favorites) {
  return [...new Set(Object.values(favorites || {}).filter((id) => /^\d+$/.test(String(id))).map(String))];
}

function setProfileStatus(message) {
  profileStatus.hidden = !message;
  profileStatus.textContent = message;
}

function scrollToProfileSection() {
  profileSection.focus({ preventScroll: true });
  profileSection.scrollIntoView({ block: "start" });
}

function renderProfilePage() {
  const { uid, own, profile, banner, commonFilms } = profileState;
  const { name } = getUserDisplayInfo(uid, profile);
  document.getElementById("profile-name").textContent = name;
  profileHandle.textContent = profile.handle ? `@${profile.handle}` : "";
  profileHandle.setAttribute("aria-label", `Скопировать ссылку на профиль ${profileHandle.textContent}`.trim());
  profileHandle.hidden = !profile.handle;
  profileShare.hidden = Boolean(profile.handle);
  const phrase = document.getElementById("profile-phrase");
  phrase.textContent = profile.phrase || "";
  phrase.hidden = !profile.phrase;
  document.getElementById("profile-edit").hidden = !own;
  renderProfileAvatar(document.getElementById("profile-avatar"), uid, profile);
  const bannerElement = document.getElementById("profile-banner");
  bannerElement.classList.toggle("profile-banner-empty", !banner);
  if (banner) {
    if (bannerElement.firstElementChild?.getAttribute("src") !== banner) {
      const image = document.createElement("img");
      image.alt = "";
      image.addEventListener("load", () => {
        image.classList.toggle("profile-banner-panoramic", image.naturalWidth >= image.naturalHeight * 4);
      }, { once: true });
      image.src = banner;
      bannerElement.replaceChildren(image);
    }
  } else bannerElement.replaceChildren();
  document.title = `${name} · Смотрелки-Апупенки`;
  const allowed = Object.keys(profileSections).filter((key) => {
    if (key === "favorites") return own || profile.shareFavorites;
    return key !== "common" || commonFilms !== null;
  });
  const [hash, listId] = location.hash.slice(1).split("/");
  const active = allowed.includes(hash) ? hash : "showcase";
  const commonLink = document.getElementById("profile-common-link");
  commonLink.hidden = commonFilms === null;
  document.getElementById("profile-common-count").textContent = commonFilms?.length ?? "";
  if (active === "common") commonLink.setAttribute("aria-current", "page");
  else commonLink.removeAttribute("aria-current");
  if (active !== "showcase") {
    showcaseEditing = false;
    showcasePicker = "";
  }
  renderProfileSidebar();
  if (active === "lists") activeListId = listId || null;
  document.getElementById("profile-nav").innerHTML = allowed.filter((key) => key !== "common").map((key) =>
    `<a href="#${key}" class="theme-button theme-button--glass"${key === active ? ' aria-current="page"' : ""}>${profileSections[key]}</a>`).join("");
  renderProfileSection(active);
}

function renderProfileSection(active) {
  profilePicksSortable?.destroy();
  profilePicksSortable = null;
  const oldTrack = profileSection.querySelector("#profile-favorites-track");
  const oldOffset = oldTrack?.scrollLeft || 0;
  disposeFavoritesTrack?.();
  disposeFavoritesTrack = null;
  profileSection.classList.toggle("profile-showcase", active === "showcase");
  profileSection.innerHTML =
    active === "showcase" ? renderProfileShowcase()
      : `<h2>${profileSections[active]}</h2>${renderProfileBlock(active)}`;
  if (active === "lists" && profileState.own) updateListFilmOptions();
  if (active === "showcase") updateShowcaseSearch();
  const track = profileSection.querySelector("#profile-favorites-track");
  if (track) {
    track.scrollLeft = oldOffset;
    disposeFavoritesTrack = setupCardTrack(track, profileSection.querySelector(".profile-favorites-controls"), ".profile-film");
  }
  const picksGrid = profileSection.querySelector(".profile-grid-top-five");
  if (picksGrid?.querySelector(".profile-pick-handle") && window.Sortable) {
    const original = profilePickIds(profileState.lists[profileDefaultListId]);
    profilePicksSortable = window.Sortable.create(picksGrid, {
      draggable: "[data-pick-id]",
      handle: ".profile-pick-handle",
      dataIdAttr: "data-pick-id",
      animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150,
      forceFallback: true,
      fallbackTolerance: 4,
      ghostClass: "profile-pick-sort-target",
      onEnd(event) {
        if (event.oldDraggableIndex === event.newDraggableIndex) return;
        const order = profilePicksSortable.toArray();
        changeShowcase("showcase-reorder-picks", { original, order });
      },
    });
  }
}

function renderProfileShowcase() {
  const { own } = profileState;
  return `<header class="profile-showcase-header">
    <h2>Витрина</h2>
    ${own ? `<button type="button" class="theme-button theme-button--glass" data-action="toggle-showcase" aria-pressed="${showcaseEditing}">
      <i class="fas ${showcaseEditing ? "fa-check" : "fa-pen"}" aria-hidden="true"></i> ${showcaseEditing ? "Готово" : "Редактировать витрину"}</button>` : ""}
  </header>
  ${canShowProfileSegment("films") ? renderShowcaseFilms() : ""}
  ${canShowProfileSegment("people") ? renderShowcasePeople() : ""}
  ${canShowProfileSegment("lists") ? renderShowcaseLists() : ""}`;
}

function canShowProfileSegment(key) {
  return profileState.own || !profileState.profile.showcaseHidden?.[key];
}

function renderSegmentEye(key) {
  if (!showcaseEditing || !profileState.own) return "";
  const hidden = Boolean(profileState.profile.showcaseHidden?.[key]);
  const label = `${hidden ? "Показать" : "Скрыть"} для других: ${profileShowcaseLabels[key]}`;
  return `<button type="button" class="theme-button profile-icon-button" data-action="toggle-segment" data-segment="${key}"
    aria-label="${label}" title="${label}"><i class="fas fa-eye${hidden ? "-slash" : ""}" aria-hidden="true"></i></button>`;
}

function renderShowcasePeople() {
  return `<section class="profile-module profile-showcase-people">
    <div class="profile-module-heading"><h3>Персоналии</h3>${renderSegmentEye("people")}</div>
    <section class="profile-person-section"><h4>Любимые режиссёры</h4><p class="profile-muted">Раздел появится вместе со страницами персон.</p></section>
    <section class="profile-person-section"><h4>Любимые актёры</h4><p class="profile-muted">Раздел появится вместе со страницами персон.</p></section>
  </section>`;
}

function renderProfileBlock(key) {
  if (key === "ratings") return renderProfileRatings();
  if (key === "reviews") return renderProfileReviews();
  if (key === "favorites") return renderProfileFilms([...profileState.favorites, ...profileState.seriesFavorites], profileState.own ? "remove-favorite" : "");
  if (key === "marathons") return renderProfileMarathonCards(profileParticipantMarathons());
  if (key === "common") return profileState.commonFilms.length ? renderProfileFilms(profileState.commonFilms)
    : '<p class="profile-muted">У вас пока нет общих фильмов.</p>';
  return renderProfileLists();
}

function profilePickIds(list) {
  const ids = list?.picksVersion === 1 ? Object.values(list.picks || {}) : profileListFilmIds(list?.films);
  return [...new Set(ids.filter((id) => typeof id === "string" && /^\d+$/.test(id)))].slice(0, 5);
}

function profileListFilmIds(films) {
  return Object.entries(films || {}).filter(([, value]) => value != null && value !== false).map(([id]) => id);
}

function renderProfileSwitch(action, label, options, selected) {
  if (options.length === 1) return `<h3>${options[0][1]}</h3>`;
  return `<div class="profile-text-switch" role="group" aria-label="${label}">${options.map(([id, name]) =>
    `<button data-action="${action}" data-tab="${id}" type="button" aria-pressed="${id === selected}">
      ${name}${id === selected ? '<span class="profile-switch-indicator" aria-hidden="true"></span>' : ""}
    </button>`
  ).join('<span aria-hidden="true">/</span>')}</div>`;
}

function animateProfileSwitchIndicator(from, indicator) {
  if (!from || !indicator?.animate) return;
  const to = indicator.getBoundingClientRect();
  if (!from.width || !to.width) return;

  // When the labels wrap across rows, reveal the line under the new label in place.
  const start = Math.abs(from.top - to.top) > 8
    ? { transform: "scaleX(0.25)", opacity: 0.4 }
    : { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` };
  indicator.animate([start, { transform: "none", opacity: 1 }], {
    duration: 230,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
}

function renderShowcaseFilms() {
  const { own, lists, profile, favorites } = profileState;
  const picks = lists[profileDefaultListId];
  const canSeePicks = own || picks?.shared;
  const canSeeFavorites = own || profile.shareFavorites;
  if (!canSeePicks && !canSeeFavorites) return "";
  const showFavorites = canSeeFavorites && (showcaseFilmTab === "favorites" || !canSeePicks);
  const kind = showFavorites ? "favorites" : "picks";
  const ids = showFavorites ? favorites.slice(0, 10) : profilePickIds(picks);
  const editing = showcaseEditing && own;
  const options = [["picks", "Любимые фильмы"], ["favorites", "Избранное"]]
    .filter(([id]) => id === "picks" ? canSeePicks : canSeeFavorites);
  const picker = renderProfileSwitch("showcase-films", "Фильмы на витрине", options, kind);
  return `<section class="profile-module profile-film-module profile-segment" aria-label="${showFavorites ? "Избранное" : "Любимые фильмы"}">
    <div class="profile-module-heading">${picker}<div class="profile-actions">
    ${showFavorites && ids.length ? `<div class="profile-actions profile-favorites-controls" hidden>
      <button class="theme-button profile-icon-button step-button" type="button" data-card-step="-1" aria-controls="profile-favorites-track" aria-label="Предыдущий фильм"></button>
      <button class="theme-button profile-icon-button step-button" type="button" data-card-step="1" aria-controls="profile-favorites-track" aria-label="Следующий фильм"></button>
    </div>` : ""}
    ${renderSegmentEye("films")}</div></div>
    ${editing && showFavorites ? renderShowcaseAdd("favorites") : ""}
    ${renderProfileFilms(ids, editing ? `showcase-remove-${kind}` : "", showFavorites ? "profile-grid-scroll" : "profile-grid-top-five",
      showFavorites && ids.length ? renderFavoriteCollectionCard() : editing && !showFavorites && ids.length < 5 ? renderAddPickCard() : "")}
    ${editing ? `<div class="profile-actions">
      <label class="profile-check">
        <span class="theme-switch">
          <input type="checkbox" role="switch" data-action="${showFavorites ? "share-favorites" : "share-picks"}"
            ${(showFavorites ? profile.shareFavorites : picks?.shared) ? "checked" : ""} />
          <span class="theme-switch-track" aria-hidden="true"></span>
        </span>
        ${showFavorites ? "Открыть избранное вошедшим" : "Открыть любимые фильмы вошедшим"}
      </label>
      ${kind === "picks" && Object.keys(picks?.films || {}).length > ids.length ? '<a href="#lists/favorite-films" class="theme-button theme-button--glass">Прежний список</a>' : ""}
    </div>` : ""}
    ${renderShowcasePicker(kind)}
  </section>`;
}

function renderFavoriteCollectionCard() {
  return `<li class="profile-film profile-action-card"><a class="profile-film-link" href="#favorites">
    <span class="profile-poster"><i class="fas fa-heart" aria-hidden="true"></i></span>
    <span class="profile-card-caption"><strong>Всё избранное</strong></span>
  </a></li>`;
}

function renderAddPickCard() {
  return `<li class="profile-film profile-action-card">
    <button class="profile-film-link" type="button" data-action="open-showcase-picker" data-kind="picks"
      aria-expanded="${showcasePicker === "picks"}">
      <span class="profile-poster"><i class="fas fa-plus" aria-hidden="true"></i></span>
      <span class="profile-card-caption"><strong>Добавить фильм</strong></span>
    </button>
  </li>`;
}

function profileParticipantMarathons() {
  const { uid, marathons } = profileState;
  return Object.entries(marathons)
    .filter(([, item]) => item.createdBy === uid || Object.hasOwn(item.members || {}, uid))
    .sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0));
}

function renderProfileSidebar() {
  const { profile, ratings, comments } = profileState;
  const reviews = comments.filter((entry) => entry.text?.trim());
  const stats = [
    ["ratings", Object.keys(ratings).length],
    ["reviews", reviews.length],
    ["marathons", profileParticipantMarathons().length],
  ];
  document.getElementById("profile-stats").innerHTML = stats.map(([section, count]) =>
    `<a class="text-link" href="#${section}"><strong>${count}</strong><span>${profileSections[section]}</span></a>`).join("");
  const mode = profile.activityMode || "all";
  const filmsWithHistory = new Set(comments.filter((entry) => entry.ratingSnapshot).map((entry) => String(entry.contentKey || entry.filmId)));
  const filmsWithRatings = new Set([...Object.keys(ratings), ...filmsWithHistory]);
  const filmsWithReviews = new Set(reviews.map((entry) => String(entry.contentKey || entry.filmId)));
  const activity = comments.filter((entry) => entry.ratingSnapshot || entry.text?.trim());
  for (const [filmId, rating] of Object.entries(ratings)) {
    if (!filmsWithHistory.has(filmId)) activity.push({ filmId, createdAt: rating.updatedAt || rating.createdAt, ratingSnapshot: makeRatingSnapshot(rating) });
  }
  const entries = activity.filter((entry) => {
    const filmId = String(entry.contentKey || entry.filmId);
    if (mode === "ratings") return entry.ratingSnapshot && !filmsWithReviews.has(filmId);
    if (mode === "reviews") return entry.text?.trim() && !filmsWithRatings.has(filmId);
    return true;
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const title = mode === "reviews" ? "Последние отзывы" : mode === "ratings" ? "Последние оценки" : "Последняя активность";
  profileActivity.innerHTML = `<h2>${title}</h2>
    ${profileState.own && showcaseEditing ? `<div class="profile-inline-field"><label for="profile-activity-mode">Что показывать</label>
      <select id="profile-activity-mode" class="theme-field" data-action="activity-mode">
        ${Object.entries({all: "Оценки и отзывы", ratings: "Только оценки", reviews: "Только отзывы"}).map(([value, name]) =>
          `<option value="${value}" ${value === mode ? "selected" : ""}>${name}</option>`).join("")}
      </select>
    </div>` : ""}
    ${entries.slice(0, 5).map((entry) => `<a class="profile-activity-entry profile-card-link" href="${profileEntryLink(entry)}"
      aria-label="${entry.text?.trim() ? "Открыть отзыв" : "Открыть оценку"} · ${escapeHtml(profileFilmName(entry.contentKey || entry.filmId))}">
      <span class="profile-activity-poster">${renderProfilePoster(profileFilmPoster(entry.contentKey || entry.filmId))}</span>
      <div class="profile-activity-copy">
        <strong>${escapeHtml(profileFilmName(entry.contentKey || entry.filmId))}</strong>
        <time>${profileDate(entry.createdAt)}</time>
        ${mode !== "reviews" ? profileScore(entry.ratingSnapshot, false) : ""}
        ${mode !== "ratings" && entry.text?.trim() ? `<p>${escapeHtml(entry.text)}</p>` : ""}
      </div>
    </a>`).join("") || '<p class="profile-muted">Пока здесь пусто.</p>'}
    <div class="profile-actions">
      ${mode !== "reviews" ? '<a class="theme-button theme-button--glass" data-profile-section-jump href="#ratings">Все оценки</a>' : ""}
      ${mode !== "ratings" ? '<a class="theme-button theme-button--glass" data-profile-section-jump href="#reviews">Все отзывы</a>' : ""}
    </div>`;
}

function profileFilmName(id) {
  if (isSeriesKey(id)) return profileState.seriesTitles.get(id)?.title || "Сериал";
  return profileState.films.get(String(id))?.title || "Фильм из каталога";
}

function profileFilmPoster(id) {
  if (isSeriesKey(id)) return profileState.seriesTitles.get(id)?.poster || "";
  const path = profileState.posters[String(id)];
  if (typeof path === "string" && /^\/[a-z\d_-]+\.(?:jpg|jpeg|png|webp)$/i.test(path)) return TMDB_IMAGE_BASE_URL + path;
  return profileState.films.get(String(id))?.poster || "";
}

function renderProfilePoster(url, icon = "film") {
  return url ? `<img class="profile-poster" src="${escapeHtml(url)}" loading="lazy" alt="" />`
    : `<span class="profile-poster" aria-hidden="true"><i class="fas fa-${icon}"></i></span>`;
}

function profileFilmLink(id) {
  return contentLink(id);
}

function profileEntryLink(entry) {
  return contentLink(entry.contentKey || entry.filmId, { entryId: entry.id, uid: profileState.uid });
}

function profileDate(date) {
  const value = Number(date);
  return value && Number.isFinite(new Date(value).getTime()) ? profileDateFormat.format(value) : "Дата неизвестна";
}

function profileScore(snapshot, focusable = true) {
  const value = snapshot?.total;
  if (!Number.isFinite(value)) return "";
  const { bg, border } = getScoreColor(value);
  const criteria = formatRatingTooltip(snapshot);
  return `<span class="rating-circle profile-score has-tooltip" data-tooltip="${escapeHtml(criteria)}"
    ${focusable ? `tabindex="0" aria-label="${value}. ${escapeHtml(criteria.replaceAll("\n", ". "))}"` : ""}
    style="--rating-color:${bg};--rating-border:${border}">${value}</span>`;
}

function renderProfileRatings() {
  const { ratings, comments } = profileState;
  const history = new Map();
  for (const comment of comments) {
    if (!comment.ratingSnapshot) continue;
    const id = String(comment.contentKey || comment.filmId);
    if (!history.has(id)) history.set(id, []);
    history.get(id).push(comment);
  }
  const films = [...new Set([...Object.keys(ratings), ...history.keys()])].sort((a, b) => {
    const date = (id) => ratings[id]?.updatedAt || history.get(id)?.[0]?.createdAt || 0;
    return date(b) - date(a);
  });
  if (!films.length) return '<p class="profile-muted">Оценок пока нет.</p>';
  return `<div class="profile-ratings-grid">${films.map((id) => {
    const current = ratings[id];
    const entries = history.get(id) || [];
    const currentDate = current?.updatedAt || current?.createdAt;
    const currentEntry = current && (entries.find((entry) => current.historyId
      ? entry.id === current.historyId
      : Math.abs((entry.ratingSnapshot.savedAt ?? entry.createdAt) - currentDate) <= 1000 &&
        ["s1", "s2", "s3", "s4", "s5", "m"].every((key) => entry.ratingSnapshot[key] === current[key]))
      || { filmId: id, createdAt: currentDate, ratingSnapshot: makeRatingSnapshot(current) });
    const latest = currentEntry || entries[0];
    const timeline = currentEntry && !entries.includes(currentEntry) ? [currentEntry, ...entries] : entries;
    const href = profileEntryLink(latest);
    return `<article class="profile-entry profile-record">
      <a class="profile-record-link profile-card-link" href="${href}" aria-label="Открыть оценку · ${escapeHtml(profileFilmName(id))}">
        <span class="profile-record-poster">${renderProfilePoster(profileFilmPoster(id))}</span>
        <div class="profile-record-body">
          <h3>${escapeHtml(profileFilmName(id))}</h3>
          <div class="profile-record-meta">
            ${profileScore(latest.ratingSnapshot, false)} <time>${profileDate(latest.createdAt)}</time>
          </div>
          ${!current ? '<span class="profile-muted">Оценка снята</span>' : ""}
        </div>
      </a>
        ${timeline.length > 1 ? `<details class="profile-record-history"><summary>История оценок (${timeline.length})</summary><ol>${timeline.map((entry) =>
          `<li><a class="text-link profile-record-meta" href="${profileEntryLink(entry)}">
            ${profileScore(entry.ratingSnapshot, false)} <time>${profileDate(entry.createdAt)}</time>
          </a></li>`).join("")}</ol></details>` : ""}
    </article>`;
  }).join("")}</div>`;
}

function renderProfileReviews() {
  const reviews = profileState.comments.filter((entry) => entry.text?.trim());
  if (!reviews.length) return '<p class="profile-muted">Отзывов пока нет.</p>';
  return `<div class="profile-reviews-grid">${reviews.map((entry) =>
    `<a class="profile-entry profile-record profile-record-link profile-review-record profile-card-link"
      href="${profileEntryLink(entry)}" aria-label="Открыть отзыв · ${escapeHtml(profileFilmName(entry.contentKey || entry.filmId))}">
      <span class="profile-record-poster">${renderProfilePoster(profileFilmPoster(entry.contentKey || entry.filmId))}</span>
      <div class="profile-record-body">
        <h3>${escapeHtml(profileFilmName(entry.contentKey || entry.filmId))}</h3>
        <div class="profile-record-meta">${profileScore(entry.ratingSnapshot, false)} <time>${profileDate(entry.createdAt)}</time></div>
      </div>
      <p>${escapeHtml(entry.text)}</p>
    </a>`).join("")}</div>`;
}

function renderProfileFilms(ids, removeAction = "", gridClass = "", actionCard = "") {
  if (!ids.length && !actionCard) return '<p class="profile-muted">Здесь пока пусто.</p>';
  const trackId = gridClass === "profile-grid-scroll" ? ' id="profile-favorites-track"' : "";
  const sortablePicks = removeAction === "showcase-remove-picks" && ids.length > 1;
  return `<ul class="profile-card-grid ${gridClass}"${trackId}>${ids.map((id) => {
    const film = profileState.seriesTitles.get(id) || profileState.films.get(String(id));
    return `<li class="profile-film"${sortablePicks ? ` data-pick-id="${escapeHtml(id)}"` : ""}><a class="profile-film-link" href="${profileFilmLink(id)}">
      ${renderProfilePoster(profileFilmPoster(id))}
      <span class="profile-card-caption"><strong>${escapeHtml(profileFilmName(id))}</strong>${film?.year ? ` <span class="profile-muted">${escapeHtml(String(film.year))}</span>` : ""}</span>
    </a>${sortablePicks ? `<button type="button" class="theme-button profile-pick-handle" aria-label="Перетащить «${escapeHtml(profileFilmName(id))}»">
      <i class="fas fa-grip-vertical" aria-hidden="true"></i></button>` : ""}${removeAction.startsWith("showcase-") ? renderShowcaseRemove(removeAction, id, profileFilmName(id))
      : removeAction ? `<button class="theme-button theme-button--glass" type="button" data-action="${removeAction}" data-film="${escapeHtml(id)}">Убрать</button>` : ""}</li>`;
  }).join("")}${actionCard}</ul>`;
}

function listSourceItem(source) {
  if (!source) return null;
  const directory = source.type === "collection" ? profileState.collections : profileState.marathons;
  return Object.hasOwn(directory, source.id) ? directory[source.id] : null;
}

function profileSourceFilmIds(source, item) {
  const ids = profileListFilmIds(item?.films);
  if (source.type === "marathon") return getMarathonFilmIds(Object.fromEntries(ids.map((id) => [id, item.films[id]])));
  return ids;
}

function profileListTitle(list) {
  return listSourceItem(list.source)?.name || list.name;
}

function profileListCover(list) {
  if (list.coverImage) return list.coverImage;
  if (list.coverFilmId) return profileFilmPoster(list.coverFilmId);
  const source = listSourceItem(list.source);
  if (source?.coverUrl) return source.coverUrl;
  const ids = source ? profileSourceFilmIds(list.source, source)
    : list.picksVersion === 1 ? profilePickIds(list) : profileListFilmIds(list.films);
  return ids.length ? profileFilmPoster(ids[0]) : "";
}

function renderListCards(entries, editing = false) {
  if (!entries.length) return '<p class="profile-muted">Списков пока нет.</p>';
  return `<ul class="profile-card-grid profile-list-grid">${entries.map(([id, list]) => {
    const kind = { collection: "Коллекция", marathon: "Марафон" }[list.source?.type] || "Список фильмов";
    return `<li class="profile-film"><a class="profile-film-link" href="#lists/${encodeURIComponent(id)}">
      ${renderProfilePoster(profileListCover(list), "layer-group")}
      <span class="profile-card-caption"><strong>${escapeHtml(profileListTitle(list))}</strong><span class="profile-muted">${kind}</span></span>
    </a>${editing ? renderShowcaseRemove("showcase-remove-list", id, profileListTitle(list)) : ""}</li>`;
  }).join("")}</ul>`;
}

function renderProfileMarathonCards(entries, preview = false) {
  if (!entries.length) return '<p class="profile-muted">Марафонов пока нет.</p>';
  return `<ul class="profile-card-grid${preview ? " profile-list-grid" : ""}">${entries.map(([id, marathon]) => {
    const { total, watched, percent } = getMarathonWatchProgress(marathon.films, profileState.uid);
    const first = profileSourceFilmIds({type: "marathon"}, marathon)[0];
    return `<li class="profile-film"><a class="profile-film-link" href="marathon.html?id=${encodeURIComponent(id)}">
      ${renderProfilePoster(marathon.coverUrl || (first ? profileFilmPoster(first) : ""), "film")}
      <span class="profile-card-caption"><strong>${escapeHtml(marathon.name)}</strong>
        <span class="profile-muted">${watched} из ${total} просмотрено</span>
        <progress value="${percent}" max="100" aria-label="Прогресс участника"></progress>
      </span>
    </a></li>`;
  }).join("")}</ul>`;
}

function renderShowcaseLists() {
  const isMarathons = showcaseListTab === "marathons";
  const editing = showcaseEditing && profileState.own && !isMarathons;
  const entries = Object.entries(profileState.lists).filter(([id, list]) => id !== profileDefaultListId
    && list.source?.type !== "marathon" && list.featured && (profileState.own || list.shared));
  const limit = profileState.profile.featuredLimit || 3;
  const picker = renderProfileSwitch("showcase-lists", "Списки и марафоны на витрине",
    [["lists", "Списки"], ["marathons", "Марафоны"]], showcaseListTab);
  return `<section class="profile-module profile-showcase-lists profile-segment${editing ? " is-editing" : ""}">
    <div class="profile-module-heading">${picker}<div class="profile-actions">
      ${renderSegmentEye("lists")}
    </div></div>
    ${editing && entries.length ? `<div class="profile-segment-action">${renderShowcaseAdd("lists")}</div>` : ""}
    ${isMarathons ? renderProfileMarathonCards(profileParticipantMarathons().slice(0, limit), true)
      : entries.length ? renderListCards(editing ? entries : entries.slice(0, limit), editing)
        : editing ? renderShowcaseAdd("lists") : '<p class="profile-muted">Списков пока нет.</p>'}
    ${isMarathons ? '<a class="theme-button theme-button--glass" href="#marathons"><span class="button-back-arrow" aria-hidden="true"></span> К списку марафонов</a>' : '<a class="theme-button theme-button--glass" href="#lists"><span class="button-back-arrow" aria-hidden="true"></span> К спискам</a>'}
    ${renderShowcasePicker("lists")}
    ${editing ? `<label class="profile-inline-field">Карточек на витрине
      <select class="theme-field" data-action="featured-limit">${[1, 2, 3, 4, 5, 6].map((number) =>
        `<option value="${number}" ${number === limit ? "selected" : ""}>${number}</option>`).join("")}</select></label>` : ""}
  </section>`;
}

function renderShowcaseAdd(kind) {
  return `<button type="button" class="theme-button theme-button--glass profile-showcase-add" data-action="open-showcase-picker" data-kind="${kind}"
    aria-expanded="${showcasePicker === kind}">
    <i class="fas fa-plus" aria-hidden="true"></i> ${profilePickerLabels[kind]}</button>`;
}

function renderShowcaseRemove(action, value, title) {
  return `<button type="button" class="theme-button profile-card-remove" data-action="${action}"
    data-film="${escapeHtml(value)}" aria-label="Убрать «${escapeHtml(title)}»" title="Убрать с витрины">
    <i class="fas fa-times" aria-hidden="true"></i></button>`;
}

function renderShowcasePicker(kind) {
  if (!showcaseEditing || showcasePicker !== kind) return "";
  return `<div class="profile-showcase-picker">
    <label for="profile-showcase-search">${kind === "lists" ? "Название списка" : "Название фильма"}</label>
    <input id="profile-showcase-search" class="theme-field" type="search" autocomplete="off" value="${escapeHtml(showcaseQuery)}" />
    <div class="profile-search-results" id="profile-showcase-results"></div>
    ${kind === "lists" ? '<a href="#lists" class="theme-button theme-button--glass">Создать список</a>' : ""}
  </div>`;
}

function updateShowcaseSearch() {
  const search = document.getElementById("profile-showcase-search");
  if (!search) return;
  const query = search.value.trim().toLocaleLowerCase("ru");
  const { lists, favorites, films, collections } = profileState;
  const alreadyLinked = new Set();
  const options = [];
  if (showcasePicker === "lists") {
    for (const [id, list] of Object.entries(lists)) {
      if (list.source) alreadyLinked.add(`${list.source.type}:${list.source.id}`);
      if (id !== profileDefaultListId && list.source?.type !== "marathon" && !list.featured) {
        options.push([`list:${id}`, profileListTitle(list), list.shared ? "" : "Только тебе"]);
      }
    }
    for (const [id, item] of Object.entries(collections)) {
      const key = `collection:${id}`;
      if (!alreadyLinked.has(key)) options.push([key, item.name, "Коллекция"]);
    }
  } else {
    const excluded = new Set(showcasePicker === "picks" ? profilePickIds(lists[profileDefaultListId]) : favorites);
    for (const [id, film] of films) {
      if (!excluded.has(id)) options.push([id, film.title, String(film.year || "")]);
    }
  }
  const results = document.getElementById("profile-showcase-results");
  results.innerHTML = options.filter(([, name, note]) => `${name} ${note}`.toLocaleLowerCase("ru").includes(query))
    .slice(0, 12).map(([id, name, note]) =>
      `<button class="theme-button theme-button--glass" type="button" data-action="showcase-choose" data-film="${escapeHtml(id)}">
      ${escapeHtml(name)} ${note ? `<small>${escapeHtml(note)}</small>` : ""}</button>`).join("") || '<p class="profile-muted">Ничего не найдено.</p>';
}

function renderProfileLists() {
  const { own, lists, filmToAdd, films } = profileState;
  const allLists = own ? { [profileDefaultListId]: profileDefaultList, ...lists } : lists;
  const list = Object.hasOwn(allLists, activeListId) ? allLists[activeListId] : null;
  const selectedFilm = films.get(filmToAdd);
  if (!list) return `
    ${own && selectedFilm ? `<p>Выбери список для фильма «${escapeHtml(selectedFilm.title)}».</p>` : ""}
    ${renderListCards(Object.entries(allLists))}
    ${own ? `<form class="profile-list-editor" data-action="create-list">
      <label for="profile-list-title">Название нового списка</label>
      <div class="profile-actions"><input class="theme-field" id="profile-list-title" name="name" maxlength="80" required />
        <button class="theme-button theme-button--glass" type="submit">Создать список</button></div>
    </form>${renderLinkListForm()}` : ""}`;

  const isPicks = activeListId === profileDefaultListId;
  const ids = isPicks ? profilePickIds(list) : profileListFilmIds(list.films);
  const source = listSourceItem(list.source);
  const legacyIds = isPicks && own ? profileListFilmIds(list.films).filter((id) => !ids.includes(id)) : [];
  return `
      <a class="theme-button theme-button--glass" href="#lists"><span class="button-back-arrow" aria-hidden="true"></span> К спискам</a>
      <h3 class="profile-list-title">${escapeHtml(profileListTitle(list))}</h3>
      ${own ? `<div class="profile-actions">
        <label class="profile-check">
          <span class="theme-switch">
            <input type="checkbox" role="switch" data-action="share-list" ${list.shared ? "checked" : ""} />
            <span class="theme-switch-track" aria-hidden="true"></span>
          </span>
          Открыть список вошедшим участникам
        </label>
        ${isPicks ? "" : `${list.source?.type !== "marathon" ? `<button class="theme-button theme-button--glass" type="button"
          data-action="feature-list" aria-pressed="${Boolean(list.featured)}">На витрине</button>` : ""}
          <button class="theme-button theme-button--capsule theme-button--danger" type="button" data-action="delete-list">${list.source ? "Убрать из моих списков" : "Удалить список"}</button>`}
      </div>
      ${!isPicks && !list.source ? `<form class="profile-list-editor" data-action="rename-list">
        <label for="profile-list-rename">Название списка</label><div class="profile-actions">
        <input class="theme-field" id="profile-list-rename" name="name" maxlength="80" required value="${escapeHtml(list.name)}" />
        <button class="theme-button theme-button--glass" type="submit">Переименовать</button></div>
      </form>` : ""}
      ${!isPicks ? renderListCoverEditor(list) : ""}
      ${isPicks ? `<p class="profile-muted">Выбрано ${ids.length} из 5 фильмов.</p>` : ""}
      ${!list.source && (!isPicks || ids.length < 5) ? `<form class="profile-list-editor" data-action="add-film">
        <label for="profile-list-search">Найти фильм в каталоге</label>
        <input class="theme-field" type="search" id="profile-list-search" value="${selectedFilm ? escapeHtml(selectedFilm.title) : ""}" />
        <div class="profile-actions">
          <select class="theme-field" name="film" aria-label="Фильм для списка" required></select>
          <button class="theme-button theme-button--capsule theme-button--primary" type="submit">Добавить фильм</button>
        </div>
      </form>` : ""}` : ""}
      ${list.source ? renderListSourceLink(list.source, source) : renderProfileFilms(ids, own ? "remove-film" : "")}
      ${legacyIds.length ? `<details class="profile-entry"><summary>Фильмы из прежнего списка (${legacyIds.length})</summary>${renderProfileFilms(legacyIds)}</details>` : ""}`;
}

function renderLinkListForm() {
  const selected = new Set(Object.values(profileState.lists).filter((list) => list.source).map(({ source }) => `${source.type}:${source.id}`));
  const options = Object.entries(profileState.collections).filter(([id]) => !selected.has(`collection:${id}`))
    .map(([id, item]) => `<option value="collection:${escapeHtml(id)}">${escapeHtml(item.name)}</option>`).join("");
  if (!options) return "";
  return `<form class="profile-list-editor" data-action="link-list">
    <label for="profile-list-source">Добавить коллекцию</label>
    <div class="profile-actions"><select class="theme-field" id="profile-list-source" name="source" required>
      <option value="">Выбрать</option>${options}
    </select><button class="theme-button theme-button--glass" type="submit">Добавить в мои списки</button></div>
  </form>`;
}

function renderListSourceLink(source, item) {
  if (!item) return '<p class="profile-muted">Этот список больше недоступен.</p>';
  const collection = source.type === "collection";
  return `<p><a class="theme-button theme-button--glass" href="${collection ? "collection" : "marathon"}.html?id=${encodeURIComponent(source.id)}">${collection ? "Открыть коллекцию" : "Открыть марафон"}</a></p>
    ${renderProfileFilms(profileSourceFilmIds(source, item))}`;
}

function renderListCoverEditor(list) {
  const options = [...profileState.films].filter(([id]) => profileFilmPoster(id)).map(([id, film]) =>
    `<option value="${escapeHtml(id)}"${id === list.coverFilmId ? " selected" : ""}>${escapeHtml(film.title)}</option>`).join("");
  return `<section class="profile-list-editor">
    <h4>Обложка списка</h4>
    <div class="profile-cover-edit">
      ${renderProfilePoster(profileListCover(list), "layer-group")}
      <div>
        <div class="profile-actions">
          <input type="file" id="profile-list-cover-file" accept="image/*" hidden />
          <button class="theme-button theme-button--glass" type="button" data-action="upload-cover">Загрузить обложку</button>
          ${list.coverImage || list.coverFilmId ? '<button class="theme-button theme-button--glass" type="button" data-action="reset-cover">Сбросить обложку</button>' : ""}
        </div>
        <form class="profile-cover-form" data-action="cover-film">
          <label for="profile-list-cover-film">Постер фильма</label>
          <select class="theme-field" id="profile-list-cover-film" name="film" required>
            <option value="">Выбрать фильм</option>${options}
          </select>
          <button class="theme-button theme-button--glass" type="submit">Использовать постер</button>
        </form>
      </div>
    </div>
  </section>`;
}

function updateListFilmOptions() {
  const form = profileSection.querySelector('[data-action="add-film"]');
  if (!form) return;
  const list = profileState.lists[activeListId];
  const excluded = new Set(activeListId === profileDefaultListId ? profilePickIds(list) : profileListFilmIds(list?.films));
  const search = form.querySelector('input[type="search"]').value.trim().toLocaleLowerCase("ru");
  const select = form.elements.film;
  const items = [...profileState.films.values()].filter((film) =>
    !excluded.has(String(film.id)) && [film.title, film.originalTitle, film.year].some((value) =>
      String(value || "").toLocaleLowerCase("ru").includes(search))).slice(0, 60);
  select.replaceChildren(...items.map((film) => new Option(
    `${film.title}${film.year ? ` (${film.year})` : ""}`, String(film.id))));
  if (items.some((film) => String(film.id) === profileState.filmToAdd)) select.value = profileState.filmToAdd;
  select.disabled = !items.length;
  form.querySelector('button[type="submit"]').disabled = !items.length;
}

profileSection.addEventListener("input", (event) => {
  if (event.target.id === "profile-list-search") updateListFilmOptions();
  if (event.target.id === "profile-showcase-search") {
    showcaseQuery = event.target.value;
    updateShowcaseSearch();
  }
});
profileSection.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || !profileState) return;
  const { action, film, tab } = button.dataset;
  if (action === "showcase-films" || action === "showcase-lists") {
    const shouldAnimate = button.getAttribute("aria-pressed") !== "true" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = shouldAnimate
      ? button.closest(".profile-text-switch")?.querySelector(".profile-switch-indicator")?.getBoundingClientRect()
      : null;
    if (action === "showcase-films") showcaseFilmTab = tab;
    else showcaseListTab = tab;
    showcasePicker = showcaseQuery = "";
    renderProfileSection("showcase");
    const current = profileSection.querySelector(`[data-action="${action}"][aria-pressed="true"]`);
    animateProfileSwitchIndicator(from, current?.querySelector(".profile-switch-indicator"));
    current?.focus({ preventScroll: true });
    return;
  }
  if (action === "toggle-showcase" && profileState.own) {
    showcaseEditing = !showcaseEditing;
    showcasePicker = showcaseQuery = "";
    renderProfilePage();
    profileSection.querySelector('[data-action="toggle-showcase"]')?.focus({ preventScroll: true });
    return;
  }
  if (action === "open-showcase-picker" && showcaseEditing) {
    showcasePicker = showcasePicker === button.dataset.kind ? "" : button.dataset.kind;
    showcaseQuery = "";
    renderProfileSection("showcase");
    const target = document.getElementById("profile-showcase-search") || profileSection.querySelector(`[data-kind="${button.dataset.kind}"]`);
    target?.focus({ preventScroll: true });
    return;
  }
  if (action === "toggle-segment" || action.startsWith("showcase-")) {
    changeShowcase(action, action === "toggle-segment" ? button.dataset.segment : film);
    return;
  }
  if (action === "upload-cover") {
    profileSection.querySelector("#profile-list-cover-file").click();
    return;
  }
  if (action === "delete-list") {
    const linked = profileState.lists[activeListId]?.source;
    if (!confirm(linked ? "Убрать ссылку из моих списков?" : "Удалить этот список?")) return;
  }
  changeProfileData(action, action === "feature-list" ? button.getAttribute("aria-pressed") !== "true" : film);
});
profileSection.addEventListener("submit", (event) => {
  event.preventDefault();
  const { action } = event.target.dataset;
  const { elements } = event.target;
  const value = elements.name?.value.trim() || elements.film?.value || elements.source?.value;
  if (value) changeProfileData(action, value);
});
profileSection.addEventListener("change", (event) => {
  const { action } = event.target.dataset;
  if (action === "share-list") changeProfileData(action, event.target.checked);
  if (action === "share-favorites" || action === "share-picks") changeShowcase(action, event.target.checked);
  if (action === "featured-limit") changeShowcase(action, Number(event.target.value));
  if (event.target.id === "profile-list-cover-file") {
    const file = takeProfileImage(event.target, setProfileStatus);
    if (file) openProfileCrop({ url: URL.createObjectURL(file), revoke: true }, "cover", (image) => changeProfileData("cover-image", image));
  }
});
profileActivity.addEventListener("change", (event) => {
  if (event.target.dataset.action === "activity-mode") changeShowcase("activity-mode", event.target.value);
});

async function changeShowcase(action, value) {
  const state = profileState;
  if (!state?.own || !showcaseEditing || showcaseSaving) return;
  const picker = showcasePicker;
  const db = firebase.database();
  const profileRef = db.ref(`profiles/${state.uid}`);
  const listsRef = db.ref(`profileLists/${state.uid}`);
  const picksRef = listsRef.child(profileDefaultListId);
  let refreshLists = false;
  showcaseSaving = true;
  profileSection.inert = true;
  try {
    if (action === "toggle-segment") {
      const hidden = { ...state.profile.showcaseHidden, [value]: !state.profile.showcaseHidden?.[value] };
      await profileRef.child("showcaseHidden").child(value).set(hidden[value] || null);
      state.profile.showcaseHidden = hidden;
    } else if (action === "activity-mode" || action === "featured-limit" || action === "share-favorites") {
      const field = { "activity-mode": "activityMode", "featured-limit": "featuredLimit", "share-favorites": "shareFavorites" }[action];
      await profileRef.child(field).set(value);
      state.profile[field] = value;
    } else if (action === "share-picks") {
      await picksRef.update({ name: profileDefaultList.name, shared: value });
      refreshLists = true;
    } else if (action === "showcase-reorder-picks") {
      const { original, order } = value;
      const result = await picksRef.transaction((list) => {
        if (!list) return null;
        const current = profilePickIds(list);
        if (current.length !== original.length || !current.every((id, index) => id === original[index])) return;
        return { ...list, picksVersion: 1, picks: order };
      });
      if (!result.committed || !result.snapshot.exists()) throw new Error("Порядок любимых фильмов изменился.");
      refreshLists = true;
    } else if (action === "showcase-remove-picks" || (action === "showcase-choose" && picker === "picks")) {
      await changeFavoritePicks(picksRef, action === "showcase-choose" ? "add-film" : "remove-film", value);
      refreshLists = true;
    } else if (action === "showcase-remove-favorites" || (action === "showcase-choose" && picker === "favorites")) {
      const result = await db.ref(`users/${state.uid}/favorites`).transaction((previous) => {
        const remaining = normalizeProfileFavorites(previous).filter((id) => id !== value);
        if (action === "showcase-choose") remaining.unshift(value);
        return remaining.map(Number);
      });
      state.favorites = normalizeProfileFavorites(result.snapshot.val());
      if (profileState === state) window.userFavorites = state.favorites.map(Number);
    } else if (action === "showcase-remove-list") {
      await listsRef.child(value).child("featured").set(false);
      refreshLists = true;
    } else if (action === "showcase-choose" && picker === "lists") {
      const [type, id] = value.split(":");
      if (type === "list") {
        if (state.lists[id]?.source?.type === "marathon") return;
        await listsRef.child(id).child("featured").set(true);
      } else {
        if (type !== "collection") return;
        const source = { type, id };
        const item = listSourceItem(source);
        if (!item) return;
        await listsRef.child(`${type}-${id}`).transaction((previous) =>
          previous ? { ...previous, featured: true } : { name: item.name, shared: true, featured: true, source });
      }
      refreshLists = true;
    }
    if (refreshLists) state.lists = await readProfileValue(listsRef) || {};
    if (showcasePicker === "picks" && profilePickIds(state.lists[profileDefaultListId]).length >= 5) showcasePicker = showcaseQuery = "";
    if (profileState === state) cacheProfile(state.uid, state.profile);
  } catch (error) {
    console.error(error);
    if (profileState === state) showProfileToast("Не удалось сохранить изменение.");
  } finally {
    showcaseSaving = false;
    profileSection.inert = false;
    if (profileState === state) {
      renderProfilePage();
      if (action === "showcase-choose") document.getElementById("profile-showcase-search")?.focus({ preventScroll: true });
    }
  }
}

async function changeProfileData(action, value) {
  const state = profileState;
  if (!state?.own || profileSection.inert) return;
  profileSection.inert = true;
  profileSection.setAttribute("aria-busy", "true");
  setProfileStatus("");
  const db = firebase.database();
  const lists = db.ref(`profileLists/${state.uid}`);
  const currentListId = activeListId;
  const listRef = currentListId && /^[\w-]+$/.test(currentListId) ? lists.child(currentListId) : null;
  let nextListId = activeListId;
  const previousHash = location.hash;
  try {
    if (action === "remove-favorite" && isSeriesKey(value)) {
      const { id, seasonNumber } = contentRef(value);
      const result = await db.ref(`users/${state.uid}/seriesFavorites/${id}`).transaction(previous => {
        if (previous?.whole) return seasonNumber === undefined ? null : undefined;
        if (seasonNumber === undefined) return;
        const seasons = { ...previous?.seasons };
        delete seasons[seasonNumber];
        return Object.values(seasons).some(Boolean) ? { seasons } : null;
      });
      if (!result.committed) throw new Error("Состав избранного изменился. Обновите страницу.");
      state.seriesFavorites = state.seriesFavorites.filter(key => key !== value);
      if (profileState === state) renderProfileSection("favorites");
      return;
    }
    if (action === "remove-favorite") {
      const result = await db.ref(`users/${state.uid}/favorites`).transaction((previous) =>
        Object.values(previous || {}).filter((id) => String(id) !== value));
      state.favorites = normalizeProfileFavorites(result.snapshot.val());
      if (profileState === state) {
        window.userFavorites = Object.values(result.snapshot.val() || {});
        renderProfileSection("favorites");
      }
      return;
    }

    if (action === "create-list") {
      const ref = lists.push();
      await ref.set({ name: value, shared: false });
      nextListId = ref.key;
    } else if (action === "link-list") {
      const [type, id] = value.split(":");
      if (type !== "collection") return;
      const source = { type, id };
      const item = listSourceItem(source);
      if (!item) return;
      nextListId = `${type}-${id}`;
      await lists.child(nextListId).transaction((previous) => previous || { name: item.name, shared: false, source });
    } else if (!listRef) {
      return;
    } else if (action === "delete-list") {
      await listRef.remove();
      nextListId = null;
    } else if (action === "rename-list") {
      await listRef.child("name").set(value);
    } else if (action === "share-list") {
      const updates = { shared: value };
      if (currentListId === profileDefaultListId) updates.name = profileDefaultList.name;
      await listRef.update(updates);
    } else if (action === "feature-list") {
      await listRef.child("featured").set(value);
    } else if (action === "cover-film" || action === "cover-image" || action === "reset-cover") {
      await listRef.update({
        coverFilmId: action === "cover-film" ? value : null,
        coverImage: action === "cover-image" ? value : null,
      });
    } else if (action === "add-film" || action === "remove-film") {
      if (currentListId === profileDefaultListId) await changeFavoritePicks(listRef, action, value);
      else await listRef.child("films").child(value).set(action === "add-film" ? true : null);
    }
    state.lists = await readProfileValue(lists) || {};
    state.filmToAdd = null;
    if (profileState === state) {
      if (location.hash === previousHash && nextListId !== currentListId) {
        location.hash = nextListId ? `lists/${encodeURIComponent(nextListId)}` : "lists";
      }
      renderProfilePage();
    }
  } catch (error) {
    if (profileState === state) {
      renderProfilePage();
      setProfileStatus("Не удалось сохранить изменение. Попробуй ещё раз.");
    }
    console.error(error);
  } finally {
    profileSection.inert = false;
    profileSection.removeAttribute("aria-busy");
  }
}

async function changeFavoritePicks(ref, action, filmId) {
  const result = await ref.transaction((previous) => {
    if (!previous && action === "remove-film") return null;
    const list = previous || profileDefaultList;
    const ids = profilePickIds(list);
    if (action === "add-film") {
      if (ids.length >= 5 || ids.includes(filmId)) return;
      ids.push(filmId);
    } else {
      const position = ids.indexOf(filmId);
      if (position === -1) return;
      ids.splice(position, 1);
    }
    return { ...list, picksVersion: 1, picks: ids.length ? ids : null };
  });
  if (!result.committed) throw new Error("Список уже изменился");
}

