let recentSeriesTitles = new Map();
// recent-reviews.js
// Блок «Свежие отзывы» на главной странице.
// Показывает последние записи о фильмах, сериалах и сезонах.

const RECENT_LIMIT = 12;

let recentReviewsAll = [];
let recentReviewsStatus = null;
let recentReviewsLoading = true;
let recentReviewTemplate;

function fitRecentSkeletons(track) {
  if (!recentReviewsLoading || !recentReviewTemplate) return;
  if (!track.querySelector(".recent-card-skeleton")) {
    track.replaceChildren(recentReviewTemplate.cloneNode(true));
  }
  const width = track.firstElementChild.getBoundingClientRect().width;
  if (!width) return;
  const style = getComputedStyle(track);
  const gap = parseFloat(style.columnGap) || 0;
  const available = track.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const count = Math.min(RECENT_LIMIT, Math.max(1, Math.ceil(available / (width + gap))));
  while (track.childElementCount < count) track.append(recentReviewTemplate.cloneNode(true));
  while (track.childElementCount > count) track.lastElementChild.remove();
}

// ---------- Рендер ----------
function renderRecentReviews() {
  const block = document.getElementById("recent-reviews");
  const track = document.getElementById("recent-reviews-track");
  if (!block || !track) return;
  block.setAttribute("aria-busy", String(recentReviewsLoading));
  track.classList.toggle("recent-reviews-status", Boolean(recentReviewsStatus));

  if (recentReviewsLoading) {
    block.style.display = "block";
    fitRecentSkeletons(track);
    return;
  }

  if (recentReviewsStatus) {
    block.style.display = "block";
    track.textContent = recentReviewsStatus;
    return;
  }

  if (recentReviewsAll.length === 0) {
    track.textContent = "";
    block.style.display = "none";
    return;
  }

  const items = recentReviewsAll.slice(0, RECENT_LIMIT);
  block.style.display = "block";

  track.innerHTML = items.map((item) => renderRecentCard(item)).join("");

}

function renderRecentCard(item) {
  const film = item.contentKey ? recentSeriesTitles.get(item.contentKey) : (allFilms || []).find((f) => f.id == item.filmId);

  const filmTitle = film ? film.title : item.contentKey ? "Сериал" : `Фильм #${item.filmId}`;
  const filmYear = film && film.year ? film.year : "";
  const filmPoster = film && film.poster ? film.poster : "";

  const posterHtml = filmPoster
    ? `<img src="${escapeHtml(filmPoster)}" alt="" loading="lazy">`
    : `<div class="recent-card-poster-ph"><i class="fas fa-film"></i></div>`;

  const { name: author, initials } = getUserDisplayInfo(item.uid);
  const dateStr = recentFormatDate(item.createdAt);

  const rating = item.ratingSnapshot;
  const text = item.text?.trim();
  const criteria = [
    ["Сценарий", "s1"], ["Режиссура", "s2"], ["Визуал", "s3"],
    ["Актёры", "s4"], ["Жанр", "s5"], ["Впечатление", "m"],
  ];
  const ratingHtml = rating ? renderCatalogScore(rating.total, "Оценка пользователя", "users",
    criteria.map(([label, key]) => `${label}: ${rating[key]}`).join("\n")) : "";

  let textHtml = "";
  if (text) {
    textHtml = `<div class="recent-card-text">${escapeHtml(text)}</div>`;
  } else if (rating) {
    textHtml = `<div class="rating-breakdown-grid" role="group" aria-label="Оценка по критериям">
      ${criteria.map(([label, key]) => `
        <div class="rating-breakdown-cell rating-breakdown-cell-${key === "m" ? "subj" : "base"}">
          <span class="rating-breakdown-label">${label}</span>
          <span class="rating-circle rating-breakdown-value">${escapeHtml(String(rating[key] ?? "—"))}</span>
        </div>`).join("")}
    </div>`;
  }

  return `
    <a class="recent-card" draggable="false" href="${contentLink(item.contentKey || item.filmId, { entryId: item.id })}" ${profileIdentity(item.uid)}>
      <div class="recent-card-poster">${posterHtml}</div>
      <div class="recent-card-body">
        <div class="recent-card-film">
          <span class="recent-card-film-title" title="${escapeHtml(filmTitle)}">${escapeHtml(filmTitle)}</span>
          ${filmYear ? `<span class="recent-card-film-year">${escapeHtml(String(filmYear))}</span>` : ""}
          ${ratingHtml}
        </div>
        <div class="recent-card-author">
          <div class="recent-card-avatar" data-profile-avatar aria-hidden="true">${escapeHtml(initials)}</div>
          <span data-profile-name data-profile-short>${escapeHtml(author)}</span>
          <span class="recent-card-date">${dateStr.startsWith("сегодня, ")
            ? `<span class="recent-card-today">сегодня, </span>${escapeHtml(dateStr.slice(-5))}`
            : escapeHtml(dateStr)}</span>
        </div>
        ${textHtml}
      </div>
    </a>
  `;
}

// ---------- Утилиты ----------
function recentFormatDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    sameYear;

  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return `сегодня, ${time}`;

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
  if (sameYear) return `${day} ${month}`;
  return `${day} ${month} ${d.getFullYear()}`;
}

document.addEventListener("DOMContentLoaded", () => {
  const track = document.getElementById("recent-reviews-track");
  if (!track) return;
  recentReviewTemplate = track.querySelector(".recent-card-skeleton");
  fitRecentSkeletons(track);
  new ResizeObserver(() => fitRecentSkeletons(track)).observe(track);
  setupCardTrack(track, document.querySelector(".recent-reviews-controls"), "a.recent-card");
  observeContentActivity("comments", "seriesComments", {
    onSession(user) {
      recentReviewsAll = [];
      recentReviewsLoading = Boolean(user);
      recentReviewsStatus = user ? null : "Войдите в аккаунт, чтобы увидеть свежие отзывы.";
      renderRecentReviews();
    },
    onValue(snapshot) {
      recentReviewsLoading = false;
      recentReviewsAll = Object.entries(snapshot.val() || {})
        .map(([id, item]) => ({ ...item, id }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      recentReviewsStatus = null;
      renderRecentReviews();
    },
    onError(error) {
      console.error(error);
      recentReviewsLoading = false;
      recentReviewsStatus = "Не удалось загрузить свежие отзывы.";
      renderRecentReviews();
    },
  });

  window.addEventListener("films-enriched", renderRecentReviews);
  window.addEventListener("series-loaded", event => {
    recentSeriesTitles = activityTitles(event.detail);
    renderRecentReviews();
  });
});
