// comments.js
// Отзывы о фильмах, сериалах и сезонах. Форма публикации — в shared/reviews.js.

let commentsFilmId = null;
let commentsCurrentUser = null;
let stopComments = null;
let revealedFilmHash;

function revealFilmEntry(prefix, fallback) {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  if (!id.startsWith(prefix)) return;
  const entry = document.getElementById(id);
  const target = entry || fallback;
  if (!target || target.hidden || !target.getClientRects().length) return;
  if (entry) entry.classList.add("film-entry-target");
  if (revealedFilmHash === location.hash) return;
  revealedFilmHash = location.hash;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}

window.addEventListener("hashchange", () => {
  revealedFilmHash = null;
  document.querySelectorAll(".film-entry-target").forEach((entry) => entry.classList.remove("film-entry-target"));
  revealFilmEntry("film-comment-");
  revealFilmEntry("film-rating-");
});

function initCommentsForFilm(filmId) {
  if (commentsFilmId === filmId) return;
  stopComments?.();
  commentsFilmId = filmId;

  const list = document.getElementById("comments-list");
  if (!list) return;
  const count = document.getElementById("comments-count");
  const query = isSeriesKey(filmId)
    ? firebase.database().ref("seriesComments").orderByChild("contentKey").equalTo(filmId)
    : firebase.database().ref("comments").orderByChild("filmId").equalTo(filmId);

  stopComments = observeSignedInQuery(query, {
    onSession(user) {
      commentsCurrentUser = user;
      if (count) count.textContent = "";
      list.textContent = user
        ? "Загрузка комментариев…"
        : "Войдите в аккаунт, чтобы увидеть комментарии.";
    },
    onValue(snapshot) {
      const items = Object.entries(snapshot.val() || {})
        .map(([id, comment]) => ({ ...comment, id }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      renderCommentsList(items);
      revealFilmEntry("film-comment-", list.closest(".comments-section"));
    },
    onError(error) {
      console.error(error);
      list.textContent = "Не удалось загрузить комментарии.";
    },
  });
}

// ---------- Рендер списка ----------
function renderCommentsList(list) {
  const container = document.getElementById("comments-list");
  const countEl = document.getElementById("comments-count");
  if (!container) return;

  if (countEl) countEl.textContent = `(${list.length})`;

  if (list.length === 0) {
    container.innerHTML = `
      <p class="film-state">
        Пока никто не оставил комментарий. Будьте первым!
      </p>
    `;
    return;
  }

  container.innerHTML = list.map((c) => renderCommentItem(c)).join("");

  container.querySelectorAll("[data-edit-comment]").forEach((btn) => {
    btn.addEventListener("click", () =>
      startEditComment(btn.dataset.editComment),
    );
  });
  container.querySelectorAll("[data-delete-comment]").forEach((btn) => {
    btn.addEventListener("click", () =>
      deleteComment(btn.dataset.deleteComment, btn.dataset.keepRating === "true"),
    );
  });
  container.querySelectorAll("[data-save-edit]").forEach((btn) => {
    btn.addEventListener("click", () => saveEditComment(btn.dataset.saveEdit));
  });
  container.querySelectorAll("[data-cancel-edit]").forEach((btn) => {
    btn.addEventListener("click", () =>
      cancelEditComment(btn.dataset.cancelEdit),
    );
  });
}

function renderCommentItem(c) {
  const user = commentsCurrentUser;
  const isOwner = user && user.uid === c.uid;
  const isAdmin =
    user && typeof ADMIN_UID !== "undefined" && user.uid === ADMIN_UID;
  const canEdit = isOwner || isAdmin;

  const hasText = !!(c.text && c.text.trim().length > 0);
  const hasRating = !!c.ratingSnapshot;

  const { name: authorName, initials } = getUserDisplayInfo(c.uid);
  const author = c.uid
    ? `<a class="comment-author text-link" data-profile-name href="${profileLink(c.uid)}">${escapeHtml(authorName)}</a>`
    : `<span class="comment-author">${escapeHtml(authorName)}</span>`;
  const dateStr = c.createdAt ? formatCommentDate(c.createdAt) : "Дата неизвестна";
  const editedStr =
    c.updatedAt && c.updatedAt > c.createdAt ? " · изменено" : "";

  // Заголовок: если нет текста, но есть оценка — «поставил оценку»
  const headerLabel = hasText
    ? author
    : `${author}
       <span class="comment-action-label">поставил оценку</span>`;

  // Плашка оценки:
  //  - если есть текст → компактная плашка с итогом
  //  - если только оценка без текста → разбивка по критериям
  let ratingBadgeHtml = "";
  if (hasRating) {
    if (hasText) {
      ratingBadgeHtml = renderRatingBadge(c.ratingSnapshot);
    } else {
      ratingBadgeHtml = renderRatingBreakdown(c.ratingSnapshot);
    }
  }

  // Текст комментария — только если есть
  const textHtml = hasText
    ? `<div class="comment-text" data-comment-text="${c.id}">${escapeHtml(c.text).replace(/\n/g, "<br>")}</div>`
    : "";

  const editBtnHtml = canEdit && hasText
    ? `<button type="button" class="theme-button theme-button--glass" data-edit-comment="${c.id}">Редактировать</button>`
    : "";
  const deleteBtnHtml = canEdit && hasText
    ? `<button type="button" class="theme-button theme-button--capsule theme-button--danger" data-delete-comment="${c.id}" data-keep-rating="${hasRating}">Удалить отзыв</button>`
    : "";

  const actionsHtml =
    editBtnHtml || deleteBtnHtml
      ? `
      <div class="film-comment-actions">
        ${editBtnHtml}
        ${deleteBtnHtml}
      </div>
    `
      : "";

  // Форма редактирования — только если есть текст
  const editFormHtml = canEdit && hasText
    ? `
      <div class="comment-edit-form" data-comment-edit-form="${c.id}" style="display:none;">
        <textarea class="theme-field film-comment-editor" aria-label="Редактировать комментарий" data-comment-edit-textarea="${c.id}">${escapeHtml(c.text)}</textarea>
        <div class="film-comment-actions">
          <button type="button" class="theme-button theme-button--capsule theme-button--primary" data-save-edit="${c.id}">
            Сохранить
          </button>
          <button type="button" class="theme-button theme-button--glass" data-cancel-edit="${c.id}">
            Отмена
          </button>
        </div>
      </div>
    `
    : "";

  return `
    <div class="comment-item" id="film-comment-${escapeHtml(c.id)}" data-comment-id="${escapeHtml(c.id)}" ${profileIdentity(c.uid)}>
      <div class="comment-avatar" data-profile-avatar aria-hidden="true">${escapeHtml(initials)}</div>
      <div class="comment-body">
        <div class="comment-header">
          ${headerLabel}
          <span class="comment-date">${escapeHtml(dateStr)}${editedStr}</span>
        </div>
        ${ratingBadgeHtml}
        ${textHtml}
        ${editFormHtml}
        ${actionsHtml}
      </div>
    </div>
  `;
}

// ---------- Плашка оценки в записи ----------
function renderRatingBadge(snap) {
  const breakdown = [
    `Сценарий: ${snap.s1}`,
    `Режиссура: ${snap.s2}`,
    `Визуал + музыка: ${snap.s3}`,
    `Актёрский состав: ${snap.s4}`,
    `Хорош в рамках жанра: ${snap.s5}`,
    `Общее впечатление: ${snap.m}`,
  ].join("\n");

  const pair = getScoreColor(snap.total);

  return `
    <div class="comment-rating-badge has-tooltip" data-tooltip="${escapeHtml(breakdown)}">
      <span class="rating-circle comment-rating-score"
        style="--rating-color: ${pair.bg}; --rating-border: ${pair.border};"
      >${snap.total}</span>
    </div>
  `;
}

// ---------- Хелперы ----------
function getInitials(name) {
  if (!name) return "?";
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatCommentDate(ts) {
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
  return `${day} ${month} ${d.getFullYear()}, ${time}`;
}

// ---------- Редактирование ----------
function startEditComment(commentId) {
  const textEl = document.querySelector(`[data-comment-text="${commentId}"]`);
  const formEl = document.querySelector(
    `[data-comment-edit-form="${commentId}"]`,
  );
  if (!textEl || !formEl) return;
  textEl.style.display = "none";
  formEl.style.display = "block";
  const ta = formEl.querySelector("textarea");
  if (ta) ta.focus();
}

function cancelEditComment(commentId) {
  const textEl = document.querySelector(`[data-comment-text="${commentId}"]`);
  const formEl = document.querySelector(
    `[data-comment-edit-form="${commentId}"]`,
  );
  if (!textEl || !formEl) return;
  textEl.style.display = "block";
  formEl.style.display = "none";
}

async function saveEditComment(commentId) {
  const formEl = document.querySelector(
    `[data-comment-edit-form="${commentId}"]`,
  );
  if (!formEl) return;
  const ta = formEl.querySelector("textarea");
  if (!ta) return;

  const newText = ta.value.trim();
  if (!newText) return alert("Комментарий не может быть пустым");
  if (newText.length > 1000)
    return alert("Слишком длинный комментарий (макс. 1000)");

  const btn = formEl.querySelector("[data-save-edit]");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
  }

  try {
    await firebase.database().ref(`${isSeriesKey(commentsFilmId) ? "seriesComments" : "comments"}/${commentId}`).update({
      text: newText,
      updatedAt: Date.now(),
    });
  } catch (e) {
    console.error(e);
    alert("Ошибка: " + e.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Сохранить";
    }
  }
}

// ---------- Удаление ----------
async function deleteComment(commentId, keepRating) {
  const message = keepRating ? "Удалить текст отзыва? Оценка останется в истории." : "Удалить отзыв?";
  if (!confirm(message)) return;
  try {
    const ref = firebase.database().ref(`${isSeriesKey(commentsFilmId) ? "seriesComments" : "comments"}/${commentId}`);
    if (keepRating) await ref.update({ text: null, updatedAt: Date.now() });
    else await ref.remove();
  } catch (e) {
    console.error(e);
    alert("Ошибка удаления: " + e.message);
  }
}
