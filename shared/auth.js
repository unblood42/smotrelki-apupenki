// auth.js

let currentUser = null;
const profileRequests = new Map();

function readProfile(uid) {
  if (!profileRequests.has(uid)) {
    profileRequests.set(uid, firebase.database().ref(`profiles/${uid}`).once("value")
      .then((snapshot) => snapshot.val() || {})
      .catch((error) => {
        profileRequests.delete(uid);
        throw error;
      }));
  }
  return profileRequests.get(uid);
}

function cacheProfile(uid, profile) {
  profileRequests.set(uid, Promise.resolve(profile));
  document.querySelectorAll("[data-profile-uid]").forEach((element) => {
    if (element.dataset.profileUid === uid) fillProfileIdentity(element, profile);
  });
  if (currentUser?.uid === uid) updateUserInfo(currentUser, profile);
}

function loadProfileIdentities(element) {
  const load = (target) => {
    const viewer = currentUser;
    if (!viewer || target.dataset.profileLoading) return;
    target.dataset.profileLoading = "true";
    readProfile(target.dataset.profileUid).then((profile) => {
      if (currentUser === viewer && target.isConnected) fillProfileIdentity(target, profile);
    }).catch(() => { delete target.dataset.profileLoading; });
  };
  if (element.matches("[data-profile-uid]")) load(element);
  element.querySelectorAll("[data-profile-uid]").forEach(load);
}

function observeSignedInQuery(query, { onSession, onValue, onError }) {
  let stopQuery = () => {};
  const stopAuth = firebase.auth().onAuthStateChanged((user) => {
    stopQuery();
    onSession?.(user);
    if (!user) return;

    let active = true;
    const receive = (snapshot) => {
      if (active) onValue(snapshot, user);
    };
    stopQuery = () => {
      active = false;
      query.off("value", receive);
    };
    query.on("value", receive, (error) => {
      if (active) onError(error);
    });
  });
  return () => {
    stopAuth();
    stopQuery();
  };
}

function initAuth() {
  new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) loadProfileIdentities(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  firebase
    .auth()
    .getRedirectResult()
    .catch((error) => {
      console.error("Ошибка редиректа:", error);
    });

  firebase.auth().onAuthStateChanged(async (user) => {
    if (currentUser?.uid !== user?.uid) {
      profileRequests.clear();
      window.filmWatchStatus?.reset();
    }
    if (user) {
      currentUser = user;
      window.currentUser = user;
      try {
        localStorage.setItem(UID_CACHE_KEY, user.uid);
      } catch (e) {
        /* ignore */
      }
      document.body.classList.add("user-logged-in");
      updateAuthButton(user);
      updateUserInfo(user);
      loadProfileIdentities(document.body);
      readProfile(user.uid).then((profile) => {
        if (currentUser === user) updateUserInfo(user, profile);
      }).catch(() => {});
      updateAdminLink(user);
      await loadUserData(user.uid).catch((error) => {
        console.error("Не удалось загрузить настройки пользователя:", error);
      });
    } else {
      currentUser = null;
      window.currentUser = null;
      try {
        localStorage.removeItem(UID_CACHE_KEY);
      } catch (e) {
        /* ignore */
      }
      document.body.classList.remove("user-logged-in");
      updateAuthButton(null);
      updateUserInfo(null);
      updateAdminLink(null);
      clearUserData();
    }
  });
}

function updateAuthButton(user) {
  const btn = document.getElementById("auth-button");
  if (!btn) return;
  const accountMenu = document.querySelector(".header-profile-menu");
  if (accountMenu) {
    btn.hidden = Boolean(user);
    accountMenu.hidden = !user;
    if (!user) accountMenu.open = false;
    btn.innerHTML = '<i class="fas fa-sign-in-alt" aria-hidden="true"></i> Войти';
  } else if (user) {
    btn.innerHTML = '<i class="fas fa-sign-out-alt"></i> Выйти';
  } else {
    btn.innerHTML = '<i class="fas fa-sign-in-alt"></i> Войти';
  }
}

// UID администратора — должен совпадать с admin.js и Firebase Rules
const ADMIN_UID = "FCX08Xm9e0ZKhkwe3qESrtP0ey13";
const UID_CACHE_KEY = "smotrelki_last_uid";

// Показывает кнопку админки для администратора.
function updateAdminLink(user) {
  const existing = document.getElementById("admin-link");
  const isAdmin = user && user.uid === ADMIN_UID;

  // На служебных страницах кнопку не показываем — она там лишняя
  const path = window.location.pathname;
  const isServicePage = path.endsWith("admin.html");

  if (isAdmin && !existing && !isServicePage) {
    const link = document.createElement("a");
    link.href = "admin.html";
    link.id = "admin-link";
    link.title = "Админ-панель";
    link.setAttribute("aria-label", "Админ-панель");
    link.innerHTML = '<i class="fas fa-cog" aria-hidden="true"></i>';
    document.body.appendChild(link);
  } else if ((!isAdmin || isServicePage) && existing) {
    existing.remove();
  }
}

// Мгновенный показ ссылки из кеша — до того, как Firebase ответит.
// Работает потому, что предыдущая сессия записала UID в localStorage.
function initAdminLinkFromCache() {
  try {
    const path = window.location.pathname;
    const isServicePage = path.endsWith("admin.html");
    if (isServicePage) return;

    const cachedUid = localStorage.getItem(UID_CACHE_KEY);
    if (cachedUid === ADMIN_UID) {
      updateAdminLink({ uid: cachedUid });
    }
  } catch (e) {
    // ignore
  }
}

// Запускаем как можно раньше, чтобы кнопка появилась мгновенно
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAdminLinkFromCache);
} else {
  initAdminLinkFromCache();
}

function updateUserInfo(user, profile = {}) {
  const span = document.getElementById("user-email");
  if (!span) return;
  const name = user ? getUserDisplayInfo(user.uid, profile).name : "";
  span.textContent = name;
  const menu = span.closest(".header-profile-menu");
  if (menu) {
    menu.classList.toggle("is-long-name", name.length > 21);
    menu.querySelector("#header-profile-name").textContent = name;
    const handle = menu.querySelector("#header-profile-handle");
    handle.textContent = user && profile.handle ? `@${profile.handle}` : "";
    handle.hidden = !handle.textContent;
    menu.querySelectorAll(".header-avatar").forEach((avatar) => renderProfileAvatar(avatar, user?.uid, profile));
  }
}

function signInWithGoogle() {
  const provider = new firebase.auth.GoogleAuthProvider();
  // Всегда показывать выбор аккаунта Google — даже если браузер уже
  // "помнит" предыдущую сессию. Полезно для тестирования под разными
  // почтами и для общих устройств.
  provider.setCustomParameters({ prompt: "select_account" });
  firebase
    .auth()
    .signInWithPopup(provider)
    .then((result) => log("Успешный вход через popup", result.user))
    .catch((error) => {
      console.error("Ошибка входа через popup:", error);
      if (error.code === "auth/popup-blocked") {
        alert(
          "Вход не удался: браузер заблокировал всплывающее окно. Пожалуйста, разрешите всплывающие окна для этого сайта и попробуйте снова.",
        );
      } else if (error.code === "auth/unauthorized-domain") {
        alert(
          "Домен не авторизован. Добавьте " +
            window.location.hostname +
            " в консоли Firebase (Authentication → Sign-in method → Authorized domains).",
        );
      } else if (error.code === "auth/cancelled-popup-request") {
        // Пользователь закрыл окно выбора аккаунта — это нормально, молчим
      } else {
        alert("Ошибка входа: " + error.message);
      }
    });
}

function signOut() {
  firebase.auth().signOut();
}

async function loadUserData(uid) {
  const userRef = firebase.database().ref(`users/${uid}`);
  const snapshot = await userRef.once("value");
  if (firebase.auth().currentUser?.uid !== uid) return;
  const userData = snapshot.val() || {};

  window.filmWatchStatus?.connect(uid, userData);
  window.userFavorites = userData.favorites || [];
  window.userExcluded = new Set(userData.excluded || []);

  if (typeof excludedFilmIds !== "undefined") {
    excludedFilmIds = window.userExcluded;
  }
  window.dispatchEvent(new Event("user-filters-updated"));
}

function saveFavoritesToFirebase(favoritesArray) {
  const user = firebase.auth().currentUser;
  if (!user) return;
  firebase
    .database()
    .ref(`users/${user.uid}/favorites`)
    .set(favoritesArray)
    .then(() => log("✅ Избранное сохранено в Firebase"))
    .catch((error) =>
      console.error("❌ Ошибка сохранения избранного в Firebase:", error),
    );
  window.userFavorites = favoritesArray;
}

function saveExcludedToFirebase(excludedArray) {
  const user = firebase.auth().currentUser;
  if (!user) return;
  firebase
    .database()
    .ref(`users/${user.uid}/excluded`)
    .set(excludedArray)
    .then(() => log("✅ Исключённые сохранены в Firebase"))
    .catch((error) =>
      console.error("❌ Ошибка сохранения исключённых в Firebase:", error),
    );
  window.userExcluded = new Set(excludedArray);
}

function makeRatingSnapshot(rating) {
  const { s1, s2, s3, s4, s5, m, updatedAt } = rating;
  return { s1, s2, s3, s4, s5, m, total: computeRatingTotal(s1, s2, s3, s4, s5, m), savedAt: updatedAt };
}

async function preserveLegacyRating(db, user, filmId, previousRating, updates) {
  if (!previousRating || previousRating.historyId) return;
  const scores = ["s1", "s2", "s3", "s4", "s5", "m"];
  if (!scores.every((key) => Number.isFinite(previousRating[key]))) return;
  const date = Number(previousRating.updatedAt || previousRating.createdAt) || 0;
  const previous = { ...previousRating, updatedAt: date };
  const ratingSnapshot = makeRatingSnapshot(previous);
  const existing = await db.ref("comments").orderByChild("filmId").equalTo(Number(filmId)).once("value");
  const alreadyPublished = Object.values(existing.val() || {}).some((item) => {
    const snapshot = item.ratingSnapshot;
    return item.uid === user.uid && snapshot &&
      Math.abs((snapshot.savedAt ?? item.createdAt) - date) <= 1000 &&
      scores.every((key) => snapshot[key] === ratingSnapshot[key]);
  });
  if (!alreadyPublished) {
    updates[`comments/legacy-rating-${user.uid}-${filmId}-${date}`] = {
      filmId: Number(filmId), uid: user.uid, createdAt: date, ratingSnapshot,
    };
  }
}

async function saveRatingToFirebase(filmId, ratingData, { text, previousRating } = {}) {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error("Сеанс завершён. Войдите в аккаунт снова.");
  const db = firebase.database();
  const updatedAt = ratingData.updatedAt || Date.now();
  const ratingSnapshot = makeRatingSnapshot({ ...ratingData, updatedAt });
  const { savedAt, ...filmRating } = ratingSnapshot;
  const historyId = db.ref("comments").push().key;
  const updates = {
    [`users/${user.uid}/ratings/${filmId}`]: { ...ratingData, updatedAt, historyId },
    [`filmRatings/${filmId}/${user.uid}`]: { ...filmRating, updatedAt },
    [`comments/${historyId}`]: {
      filmId: Number(filmId), uid: user.uid, createdAt: savedAt, ratingSnapshot,
      ...(text ? { text } : {}),
    },
  };
  await preserveLegacyRating(db, user, filmId, previousRating, updates);
  await saveWithFilmWatch(user.uid, filmId, "rating", updates);
  return updates[`users/${user.uid}/ratings/${filmId}`];
}

async function loadRatingFromFirebase(filmId) {
  const user = firebase.auth().currentUser;
  if (!user) {
    log("📥 loadRatingFromFirebase: пользователь не авторизован");
    return null;
  }
  const path = `users/${user.uid}/ratings/${filmId}`;
  log("📥 Загрузка из Firebase по пути:", path);
  try {
    const snapshot = await firebase.database().ref(path).once("value");
    const data = snapshot.val();
    log("📦 Получены данные из Firebase:", data);
    return data;
  } catch (error) {
    console.error("❌ Ошибка загрузки из Firebase:", error);
    return null;
  }
}

async function deleteRatingFromFirebase(filmId, previousRating) {
  const user = firebase.auth().currentUser;
  if (!user) return;
  try {
    const db = firebase.database();
    const updates = {
      [`users/${user.uid}/ratings/${filmId}`]: null,
      [`filmRatings/${filmId}/${user.uid}`]: null,
    };
    await preserveLegacyRating(db, user, filmId, previousRating, updates);
    await db.ref().update(updates);
    console.log("🗑️ Оценка удалена (users + filmRatings)");
  } catch (error) {
    console.error("❌ Ошибка удаления оценки:", error);
    throw error;
  }
}

function clearUserData() {
  window.userFavorites = [];
  window.userExcluded = new Set();
  if (typeof excludedFilmIds !== "undefined") {
    excludedFilmIds = new Set();
  }
  window.dispatchEvent(new Event("user-filters-updated"));
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#header-sign-out") && currentUser) {
    signOut();
  } else if (e.target.closest("#auth-button")) {
    if (currentUser) {
      signOut();
    } else {
      signInWithGoogle();
    }
  }
});

document.addEventListener("DOMContentLoaded", initAuth);
