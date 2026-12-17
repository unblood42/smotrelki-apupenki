// При сетевом сбое RTDB повторяет подключение, не отклоняя ожидающие чтения.
// Не прерываем запросы: они завершатся сами, когда связь восстановится.
(() => {
  const connection = firebase.database().ref(".info/connected");
  let notice;
  const timeout = setTimeout(() => {
    // На страницах без запросов к базе соединение может ещё не понадобиться.
    // Проверяем только первое чтение, пока на экране есть загрузочная заглушка.
    const loading = document.querySelectorAll(
      ".skeleton-card, .film-detail-skeleton, .profile-skeleton, .feed-item-skeleton, " +
      ".marathon-loading, .wheel-stage-skeleton, .recent-card-skeleton, #collections-loading"
    );
    if (![...loading].some(node => node.getClientRects().length)) {
      connection.off("value", connected);
      return;
    }
    notice = document.createElement("div");
    notice.className = "database-notice";
    notice.setAttribute("role", "status");
    notice.textContent = "Нет связи с базой данных. Проверьте интернет или смените сервер VPN. Сайт продолжает подключаться.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "theme-button theme-button--glass";
    retry.textContent = "Обновить страницу";
    retry.addEventListener("click", () => location.reload());
    notice.append(retry);
    (document.querySelector("main") || document.body).prepend(notice);
    document.body.classList.add("database-pending");
  }, 12000);

  function connected(snapshot) {
    if (!snapshot.val()) return;
    clearTimeout(timeout);
    connection.off("value", connected);
    notice?.remove();
    document.body.classList.remove("database-pending");
  }
  connection.on("value", connected);
})();
