const settingsShell = document.getElementById("settings-shell");
const settingsForm = document.getElementById("settings-profile-form");
const settingsStatus = document.getElementById("settings-status");
const settingsLoading = document.getElementById("settings-loading");
const settingsNickname = document.getElementById("settings-nickname");
const settingsPhrase = document.getElementById("settings-phrase");
const settingsHandle = document.getElementById("settings-handle");
const settingsSignIn = document.getElementById("settings-sign-in");
let settingsDraft;
let settingsLoad = 0;
const profileApply = settingsForm.querySelector(".settings-apply");
let savedProfile;

function updateApplyButton(button, changed, applied = false) {
  clearTimeout(button.hideTimer);
  button.hidden = !changed && !applied;
  button.disabled = !changed;
  button.classList.toggle("is-applied", applied);
  button.textContent = applied ? "✓ Применено" : "Применить";
  if (applied) button.hideTimer = setTimeout(() => { button.hidden = true; }, 1800);
}

function profileValues() {
  return [settingsNickname.value.trim(), normalizeProfileHandle(settingsHandle.value) || "",
    settingsPhrase.value.trim(), settingsDraft.avatar, settingsDraft.banner];
}

function profileChanged() {
  return settingsDraft && profileValues().some((value, index) => value !== savedProfile[index]);
}

function refreshProfileButton() {
  if (settingsDraft) updateApplyButton(profileApply, profileChanged());
}

settingsForm.addEventListener("input", refreshProfileButton);

document.addEventListener("DOMContentLoaded", () => {
  const panel = settingsShell.querySelector('[data-settings-panel="appearance"]');
  const button = panel.querySelector(".settings-apply");
  const controls = new Map([
    ["smotrelki-theme", panel.querySelector("[data-theme-control]")],
    ["smotrelki-winter", panel.querySelector("[data-winter-control]")],
    ["smotrelki-typing-motion", panel.querySelector("[data-typing-motion]")],
    ["smotrelki-typing-sound", panel.querySelector("[data-typing-sound]")],
    ["smotrelki-typing-volume", panel.querySelector("[data-typing-volume]")],
    ["smotrelki-spin-sound", panel.querySelector("[data-spin-sound]")],
    ["smotrelki-spin-volume", panel.querySelector("[data-spin-volume]")],
  ]);
  function valueOf(control) {
    if (control.type === "checkbox") return control.checked ? "on" : "off";
    return control.value;
  }
  const saved = new Map();
  for (const [key, control] of controls) saved.set(key, valueOf(control));
  function refresh() {
    const changed = [...controls].some(([key, control]) => saved.get(key) !== valueOf(control));
    updateApplyButton(button, changed);
  }
  panel.addEventListener("input", (event) => {
    if (event.target.id !== "settings-typing-preview") refresh();
  });
  panel.addEventListener("change", (event) => {
    if (event.target.id !== "settings-typing-preview") refresh();
  });
  document.addEventListener("theme-saved", (event) => {
    saved.set("smotrelki-theme", event.detail);
    refresh();
  });
  document.addEventListener("winter-saved", (event) => {
    saved.set("smotrelki-winter", event.detail);
    refresh();
  });
  button.addEventListener("click", () => {
    try {
      for (const [key, control] of controls) {
        const value = valueOf(control);
        if (saved.get(key) === value) continue;
        localStorage.setItem(key, value);
        saved.set(key, value);
      }
      updateApplyButton(button, false, true);
    } catch {
      refresh();
      showProfileToast("Не удалось сохранить оформление в браузере.");
    }
  });
});

firebase.auth().onAuthStateChanged(async (user) => {
  const load = ++settingsLoad;
  settingsDraft = null;
  settingsForm.hidden = true;
  if (profileCrop.open) profileCrop.close();
  settingsSignIn.hidden = Boolean(user);
  settingsLoading.hidden = !user;
  setSettingsStatus(user ? "" : "Войди, чтобы изменить профиль.");
  if (!user) return;
  try {
    const [profile, banner] = await Promise.all([
      readProfile(user.uid),
      firebase.database().ref(`profileBanners/${user.uid}`).once("value"),
    ]);
    if (load !== settingsLoad) return;
    settingsDraft = { uid: user.uid, profile, avatar: profile.avatar, banner: banner.val() };
    settingsNickname.value = profile.nickname || "";
    settingsPhrase.value = profile.phrase || "";
    settingsHandle.value = profile.handle || "";
    savedProfile = profileValues();
    refreshProfileButton();
    settingsNickname.placeholder = getUserDisplayInfo(user.uid, profile).name;
    renderSettingsImages();
    setSettingsStatus("");
    settingsForm.hidden = false;
  } catch {
    if (load === settingsLoad) setSettingsStatus("Не удалось загрузить настройки. Попробуй обновить страницу.");
  } finally {
    if (load === settingsLoad) settingsLoading.hidden = true;
  }
});

settingsSignIn.addEventListener("click", signInWithGoogle);
window.addEventListener("hashchange", renderSettingsSection);
renderSettingsSection();

function renderSettingsSection() {
  const panels = [...settingsShell.querySelectorAll("[data-settings-panel]")];
  const current = panels.find((panel) => `#${panel.dataset.settingsPanel}` === location.hash) || panels[0];
  for (const panel of panels) panel.hidden = panel !== current;
  for (const link of settingsShell.querySelectorAll("[data-settings-section]")) {
    const active = link.dataset.settingsSection === current.dataset.settingsPanel;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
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
  refreshProfileButton();
  renderSettingsImages();
}

function showHandleTaken() {
  settingsHandle.setCustomValidity("Этот короткий ник уже занят.");
  settingsHandle.reportValidity();
}

settingsHandle.addEventListener("input", () => settingsHandle.setCustomValidity(""));

async function saveSettingsProfile(draft, { nickname, handle, phrase }) {
  const { uid } = draft;
  const db = firebase.database();
  const profileRef = db.ref(`profiles/${uid}`);
  const previous = normalizeProfileHandle((await profileRef.child("handle").once("value")).val());
  const updates = {
    [`profiles/${uid}/nickname`]: nickname,
    [`profiles/${uid}/handle`]: handle,
    [`profiles/${uid}/phrase`]: phrase,
    [`profiles/${uid}/avatar`]: draft.avatar || null,
    [`profileBanners/${uid}`]: draft.banner || null,
  };
  if (previous && previous !== handle) {
    const reservation = await db.ref(`profileHandles/${previous}`).once("value");
    if (reservation.val() === uid) updates[`profileHandles/${previous}`] = null;
  }
  if (handle) updates[`profileHandles/${handle}`] = uid;
  try {
    await db.ref().update(updates);
    return true;
  } catch (error) {
    if (handle && error.code === "PERMISSION_DENIED") {
      const owner = (await db.ref(`profileHandles/${handle}`).once("value")).val();
      if (owner && owner !== uid) return false;
    }
    throw error;
  }
}

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const draft = settingsDraft;
  if (!draft || settingsForm.inert || !profileChanged()) return;
  settingsForm.inert = true;
  profileApply.textContent = "Сохраняем…";
  const nickname = settingsNickname.value.trim() || null;
  const handle = normalizeProfileHandle(settingsHandle.value) || null;
  const phrase = settingsPhrase.value.trim() || null;
  try {
    const saved = await saveSettingsProfile(draft, { nickname, handle, phrase });
    if (settingsDraft !== draft) return;
    if (!saved) {
      settingsForm.inert = false;
      showHandleTaken();
      return;
    }
    settingsHandle.value = handle || "";
    settingsPhrase.value = phrase || "";
    cacheProfile(draft.uid, { ...draft.profile, nickname, handle, phrase, avatar: draft.avatar });
    savedProfile = profileValues();
    updateApplyButton(profileApply, false, true);
  } catch {
    if (settingsDraft === draft) showProfileToast("Не удалось сохранить профиль. Попробуй ещё раз.");
  } finally {
    settingsForm.inert = false;
    if (settingsDraft === draft && !profileApply.classList.contains("is-applied")) refreshProfileButton();
  }
});
