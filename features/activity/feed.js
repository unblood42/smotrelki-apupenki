let feedSeriesTitles = new Map();
// feed.js
// Лента оценок и комментариев всех пользователей.
// Объединяет публикации о фильмах и сериалах, показывает фильтры «Все / Только мои / По автору».

let feedAllItems = []; // все публикации, отсортированные по createdAt
let feedCurrentUser = null;
let feedFilterMode = "all"; // "all" | "mine"
let feedAuthorFilter = ""; // uid или "" (все)
let feedAuthResolved = false;
let feedLoadFailed = false;
let feedLoaded = false; // true — когда данные из Firebase пришли (пусть даже пустые)

// ---------- Утилиты ----------
function feedFormatDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    sameYear;

  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return `Сегодня, ${time}`;

  const months = [
    "янв",
    "фев",
    "мар",
    "апр",
    "мая",
    "июн",
    "июл",
    "авг",
    "сен",
    "окт",
    "ноя",
    "дек",
  ];
  const day = d.getDate();
  const month = months[d.getMonth()];
  if (sameYear) return `${day} ${month}, ${time}`;
  return `${day} ${month} ${d.getFullYear()}`;
}

// ---------- Рендер одной записи ----------
function renderFeedItem(item) {
  const { name: author, initials } = getUserDisplayInfo(item.uid);
  const dateStr = feedFormatDate(item.createdAt);

  // Ищем фильм в allFilms (загружены из shared.js)
  const film = item.contentKey ? feedSeriesTitles.get(item.contentKey) : (allFilms || []).find((f) => f.id == item.filmId);

  const filmTitle = film ? film.title : item.contentKey ? "Сериал" : `Фильм #${item.filmId}`;
  const filmYear = film && film.year ? film.year : "";
  const filmPoster = film && film.poster ? film.poster : "";

  const posterHtml = filmPoster
    ? `<img src="${escapeHtml(filmPoster)}" alt="" loading="lazy">`
    : `<div class="feed-item-poster-ph"><i class="fas fa-film" aria-hidden="true"></i></div>`;

  // Плашка оценки:
  //  - есть текст → компактная плашка с итогом
  //  - только оценка без текста → разбивка по критериям
  let ratingHtml = "";
  if (item.ratingSnapshot) {
    if (item.text) {
      const pair = getScoreColor(item.ratingSnapshot.total);
      const breakdown = [
        `Сценарий: ${item.ratingSnapshot.s1}`,
        `Режиссура: ${item.ratingSnapshot.s2}`,
        `Визуал: ${item.ratingSnapshot.s3}`,
        `Актёры: ${item.ratingSnapshot.s4}`,
        `Жанр: ${item.ratingSnapshot.s5}`,
        `Впечатление: ${item.ratingSnapshot.m}`,
      ].join("\n");

      ratingHtml = `
        <div class="comment-rating-badge has-tooltip" data-tooltip="${escapeHtml(breakdown)}">
          <span class="rating-circle comment-rating-score"
            style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
          >${item.ratingSnapshot.total}</span>
        </div>
      `;
    } else {
      ratingHtml = renderRatingBreakdown(item.ratingSnapshot);
    }
  }

  // Текст
  const textHtml = item.text
    ? `<div class="feed-item-text">${escapeHtml(item.text).replace(/\n/g, "<br>")}</div>`
    : "";

  // Метка «поставил оценку» если нет текста
  const actionLabel =
    !item.text && item.ratingSnapshot
      ? `<span class="comment-action-label">поставил оценку</span>`
      : "";

  return `
    <a class="feed-item" href="${contentLink(item.contentKey || item.filmId, { entryId: item.id })}" draggable="false" ${profileIdentity(item.uid)}>
      <div class="feed-item-header">
        <div class="comment-avatar" data-profile-avatar aria-hidden="true">${escapeHtml(initials)}</div>
        <div class="feed-item-author-info">
          <span class="comment-author" data-profile-name>${escapeHtml(author)}</span>
          ${actionLabel}
        </div>
        <span class="comment-date">${escapeHtml(dateStr)}</span>
      </div>

      <div class="feed-item-body">
        <div class="feed-item-poster">${posterHtml}</div>
        <div class="feed-item-content">
          <div class="feed-item-film">
            <span class="feed-item-film-title">${escapeHtml(filmTitle)}</span>
            ${filmYear ? `<span class="feed-item-film-year">${escapeHtml(String(filmYear))}</span>` : ""}
          </div>
          ${ratingHtml}
          ${textHtml}
        </div>
      </div>
    </a>
  `;
}

// ---------- Фильтрация ----------
function getFilteredFeed() {
  let items = [...feedAllItems];

  if (feedFilterMode === "mine") {
    if (!feedCurrentUser) return [];
    items = items.filter((it) => it.uid === feedCurrentUser.uid);
  }

  if (feedAuthorFilter) {
    items = items.filter((it) => it.uid === feedAuthorFilter);
  }

  return items;
}

// ---------- Скелетоны загрузки ленты ----------
function renderFeedSkeletons(count = 3) {
  const listEl = document.getElementById("feed-list");
  if (!listEl) return;

  listEl.innerHTML = Array.from({ length: count })
    .map(
      () => `
    <div class="feed-item feed-item-skeleton">
      <div class="feed-item-header">
        <div class="skeleton-avatar"></div>
        <div class="feed-item-author-info" style="flex: 1;">
          <div class="skeleton-line" style="height: 14px; width: 120px;"></div>
          <div class="skeleton-line" style="height: 12px; width: 80px; margin-left: auto;"></div>
        </div>
      </div>
      <div class="feed-item-body">
        <div class="feed-item-poster">
          <div class="skeleton-poster" style="border-radius: 8px;"></div>
        </div>
        <div class="feed-item-content" style="flex: 1;">
          <div class="skeleton-line" style="height: 16px; width: 60%; margin-bottom: 10px;"></div>
          <div class="skeleton-line rating-circle feed-rating-skeleton" aria-hidden="true"></div>
          <div class="skeleton-line" style="height: 12px; width: 100%; margin-bottom: 6px;"></div>
          <div class="skeleton-line" style="height: 12px; width: 78%;"></div>
        </div>
      </div>
    </div>
  `,
    )
    .join("");
}

// ---------- Рендер списка ----------
function renderFeed() {
  const listEl = document.getElementById("feed-list");
  if (!listEl) return;

  if (feedAuthResolved && (!feedCurrentUser || feedLoadFailed)) {
    listEl.innerHTML = feedCurrentUser
      ? '<div class="feed-empty"><p>Не удалось загрузить ленту.</p></div>'
      : '<div class="feed-empty"><p>Войдите в аккаунт, чтобы увидеть ленту.</p></div>';
    return;
  }

  // Данные ещё не пришли — показываем скелетоны
  if (!feedLoaded) {
    renderFeedSkeletons();
    return;
  }

  if (!feedAllItems || feedAllItems.length === 0) {
    listEl.innerHTML = `
      <div class="feed-empty">
        <p>Пока никто не оставил ни отзыва, ни оценки.</p>
        <a href="index.html" class="theme-button theme-button--glass">К фильмам</a>
      </div>
    `;
    return;
  }

  const filtered = getFilteredFeed();

  if (filtered.length === 0) {
    let msg = "Нет записей по этому фильтру.";
    if (feedFilterMode === "mine") {
      msg = "Вы пока не оставили ни отзыва, ни оценки.";
    } else if (feedAuthorFilter) {
      msg = "У этого автора пока нет записей.";
    }
    listEl.innerHTML = `
      <div class="feed-empty">
        <p>${msg}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered.map((item) => renderFeedItem(item)).join("");

}

// ---------- Обновление списка авторов в селекте ----------
async function renderAuthorSelect() {
  const select = document.getElementById("feed-author-select");
  if (!select) return;

  const items = feedAllItems;
  const uids = [...new Set(items.map((item) => item.uid).filter(Boolean))];
  const authors = await Promise.all(uids.map(async (uid) => {
    const profile = await readProfile(uid).catch(() => null);
    return [uid, getUserDisplayInfo(uid, profile).name];
  }));
  if (items !== feedAllItems) return;
  const currentValue = select.value;
  const options = [`<option value="">Все авторы</option>`];
  authors.sort((a, b) => a[1].localeCompare(b[1], "ru"))
    .forEach(([uid, name]) => {
      options.push(`<option value="${escapeHtml(uid)}">${escapeHtml(name)}</option>`);
    });

  select.innerHTML = options.join("");

  // Восстанавливаем выбор если возможно
  if (currentValue && uids.includes(currentValue)) {
    select.value = currentValue;
    feedAuthorFilter = currentValue;
  } else {
    feedAuthorFilter = "";
  }
}

// ---------- Подписка на comments ----------
function subscribeFeed() {
  observeContentActivity("comments", "seriesComments", {
    onSession(user) {
      feedCurrentUser = user;
      feedAuthResolved = true;
      feedLoadFailed = false;
      feedLoaded = false;
      feedAllItems = [];
      renderAuthorSelect();
      renderFeed();
    },
    onValue(snapshot) {
      feedAllItems = Object.entries(snapshot.val() || {})
        .map(([id, item]) => ({ ...item, id }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      feedLoaded = true;
      renderAuthorSelect();
      renderFeed();
    },
    onError(error) {
      console.error(error);
      feedLoadFailed = true;
      renderFeed();
    },
  });
}

// ---------- Инициализация ----------
document.addEventListener("DOMContentLoaded", () => {
  // Табы «Все / Только мои»
  document.querySelectorAll(".feed-filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".feed-filter-tab").forEach((t) => {
        t.setAttribute("aria-pressed", String(t === tab));
      });
      feedFilterMode = tab.dataset.filter;
      renderFeed();
    });
  });

  // Селект «По автору»
  const authorSelect = document.getElementById("feed-author-select");
  if (authorSelect) {
    authorSelect.addEventListener("change", (e) => {
      feedAuthorFilter = e.target.value;
      renderFeed();
    });
  }

  // Скелетоны сразу — пока грузятся данные
  renderFeedSkeletons();

  // Загружаем фильмы сами — на этой странице их никто другой не грузит.
  // Параллельно можно подписываться на comments — Firebase справится.
  loadAllFilmsFromFirebase()
    .then((films) => {
      allFilms = films;
      filteredFilms = [...allFilms];
      // Перерисовываем ленту, если она уже успела что-то отобразить
      renderFeed();
    })
    .catch((e) => {
      console.warn("Не удалось загрузить фильмы для ленты:", e);
    });

  collectionSeriesCards(firebase.database()).then(cards => {
    feedSeriesTitles = activityTitles(cards);
    renderFeed();
  }).catch(() => {});
  subscribeFeed();
});
