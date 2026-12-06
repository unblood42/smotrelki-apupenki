const settingsShell = document.getElementById("settings-shell");
const settingsForm = document.getElementById("settings-profile-form");
const settingsStatus = document.getElementById("settings-status");
const settingsNickname = document.getElementById("settings-nickname");
const settingsHandle = document.getElementById("settings-handle");
const settingsSignIn = document.getElementById("settings-sign-in");
let settingsDraft;
let settingsLoad = 0;

firebase.auth().onAuthStateChanged(async (user) => {
  const load = ++settingsLoad;
  settingsDraft = null;
  settingsShell.hidden = true;
  if (profileCrop.open) profileCrop.close();
  settingsSignIn.hidden = Boolean(user);
  setSettingsStatus(user ? "Загрузка настроек…" : "Войди, чтобы изменить профиль.");
  if (!user) return;
  try {
    const [profile, banner] = await Promise.all([
      readProfile(user.uid),
      firebase.database().ref(`profileBanners/${user.uid}`).once("value"),
    ]);
    if (load !== settingsLoad) return;
    settingsDraft = { uid: user.uid, profile, avatar: profile.avatar, banner: banner.val() };
    settingsNickname.value = profile.nickname || "";
    settingsHandle.value = profile.handle || "";
    settingsNickname.placeholder = getUserDisplayInfo(user.uid, profile).name;
    renderSettingsImages();
    renderSettingsSection();
    setSettingsStatus("");
    settingsShell.hidden = false;
  } catch {
    if (load === settingsLoad) setSettingsStatus("Не удалось загрузить настройки. Попробуй обновить страницу.");
  }
});

settingsSignIn.addEventListener("click", signInWithGoogle);
window.addEventListener("hashchange", renderSettingsSection);

function renderSettingsSection() {
  const panels = [...settingsShell.querySelectorAll("[data-settings-panel]")];
  const current = panels.find((panel) => `#${panel.dataset.settingsPanel}` === location.hash) || panels[0];
  for (const panel of panels) panel.hidden = panel !== current;
  for (const link of settingsShell.querySelectorAll("[data-settings-section]")) {
    const active = link.dataset.settingsSection === current.dataset.settingsPanel;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
    link.classList.toggle("theme-button--primary", active);
  }
}

function setSettingsStatus(message) {
  settingsStatus.textContent = message;
  settingsStatus.hidden = !message;
}

function renderSettingsImages() {
  const { uid, avatar, banner } = settingsDraft;
  renderProfileAvatar(document.getElementById("settings-avatar"), uid, { avatar, nickname: settingsNickname.value.trim() });
  const preview = document.getElementById("settings-banner");
  preview.replaceChildren();
  preview.classList.toggle("profile-banner-empty", !banner);
  if (banner) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = banner;
    preview.append(image);
  }
  for (const button of settingsForm.querySelectorAll('[data-image-action="remove"], [data-image-action="crop"]')) {
    button.hidden = !settingsDraft[button.dataset.kind];
  }
}

settingsForm.addEventListener("click", (event) => {
  const button = event.target.closest("[data-image-action]");
  if (!button || !settingsDraft) return;
  const { kind, imageAction } = button.dataset;
  if (imageAction === "upload") document.getElementById(`settings-${kind}-file`).click();
  if (imageAction === "crop") editSettingsImage(kind, { url: settingsDraft[kind] });
  if (imageAction === "remove") setSettingsImage(kind, null);
});

for (const kind of ["avatar", "banner"]) {
  document.getElementById(`settings-${kind}-file`).addEventListener("change", (event) => {
    const file = takeProfileImage(event.target, showProfileToast);
    if (file) editSettingsImage(kind, { url: URL.createObjectURL(file), revoke: true });
  });
}

function editSettingsImage(kind, image) {
  openProfileCrop(image, kind, (value) => setSettingsImage(kind, value));
}

function setSettingsImage(kind, value) {
  if (!settingsDraft) return;
  settingsDraft[kind] = value;
  renderSettingsImages();
}

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const draft = settingsDraft;
  if (!draft || settingsForm.inert) return;
  settingsForm.inert = true;
  const nickname = settingsNickname.value.trim() || null;
  const handle = settingsHandle.value.toLowerCase() || null;
  try {
    await firebase.database().ref().update({
      [`profiles/${draft.uid}/nickname`]: nickname,
      [`profiles/${draft.uid}/handle`]: handle,
      [`profiles/${draft.uid}/avatar`]: draft.avatar || null,
      [`profileBanners/${draft.uid}`]: draft.banner || null,
    });
    if (settingsDraft === draft) {
      cacheProfile(draft.uid, { ...draft.profile, nickname, handle, avatar: draft.avatar });
      showProfileToast("Профиль сохранён.");
    }
  } catch {
    if (settingsDraft === draft) showProfileToast("Не удалось сохранить профиль. Попробуй ещё раз.");
  } finally {
    settingsForm.inert = false;
  }
});
