document.body.insertAdjacentHTML("beforeend", `<div class="profile-toast" id="profile-toast" role="status" hidden></div>
<dialog class="theme-dialog-panel theme-crop-editor profile-dialog profile-crop" id="profile-crop" aria-labelledby="profile-crop-title">
  <h2 id="profile-crop-title">Кадрировать аватар</h2>
  <div class="profile-crop-stage"><img id="profile-crop-image" alt="Изображение для кадрирования" /></div>
  <div class="profile-actions profile-crop-controls">
    <div class="profile-avatar profile-crop-preview theme-crop-preview" id="profile-crop-preview" aria-hidden="true"></div>
    <button class="theme-button theme-button--glass" type="button" data-zoom="0.15" disabled>Увеличить</button>
    <button class="theme-button theme-button--glass" type="button" data-zoom="-0.15" disabled>Уменьшить</button>
    <button class="theme-button theme-button--glass" type="button" data-rotate="90" disabled>Повернуть</button>
  </div>
  <p id="profile-crop-status" class="profile-state" role="status"></p>
  <div class="profile-actions">
    <button class="theme-button theme-button--glass" type="button" data-close-dialog>Отмена</button>
    <button class="theme-button theme-button--capsule theme-button--primary" type="button" id="profile-crop-apply" disabled>Применить кадр</button>
  </div>
</dialog>`);

let profileToastTimeout;
function showProfileToast(message) {
  const toast = document.getElementById("profile-toast");
  clearTimeout(profileToastTimeout);
  toast.textContent = message;
  toast.hidden = false;
  profileToastTimeout = setTimeout(() => { toast.hidden = true; toast.textContent = ""; }, 3200);
}

const profileCrop = document.getElementById("profile-crop");
let cropSession;
profileCrop.querySelector("[data-close-dialog]").addEventListener("click", () => profileCrop.close());

const cropImage = document.getElementById("profile-crop-image");
const cropPreview = document.getElementById("profile-crop-preview");
const cropStatus = document.getElementById("profile-crop-status");
const cropApply = document.getElementById("profile-crop-apply");
const cropTransforms = profileCrop.querySelectorAll("[data-zoom], [data-rotate]");
const profileCropFormats = {
  avatar: { title: "Кадрировать аватар", width: 256, height: 256, limit: 96000 },
  banner: { title: "Кадрировать баннер", width: 1050, height: 350, limit: 240000 },
  cover: { title: "Кадрировать обложку", width: 360, height: 540, limit: 160000 },
};

function takeProfileImage(input, showError) {
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) {
    showError("Выбери файл изображения.");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showError("Выбери изображение размером до 20 МБ.");
    return;
  }
  return file;
}

async function openProfileCrop(edit, kind, onApply) {
  const format = profileCropFormats[kind];
  edit.format = format;
  edit.onApply = onApply;
  cropSession = edit;
  profileCrop.dataset.kind = kind;
  document.getElementById("profile-crop-title").textContent = format.title;
  cropStatus.textContent = "Загружаем изображение…";
  cropApply.disabled = true;
  cropTransforms.forEach((button) => { button.disabled = true; });
  profileCrop.showModal();
  try {
    cropImage.src = edit.url;
    await cropImage.decode();
    if (cropSession !== edit) return;
    edit.cropper = createCropEditor(cropImage, cropPreview, {
      width: format.width / 2,
      height: format.height / 2,
      fillColor: "#fff",
      onReady() {
        if (cropSession !== edit) return;
        cropStatus.textContent = "";
        cropApply.disabled = false;
        cropTransforms.forEach((button) => { button.disabled = false; });
      },
    });
  } catch (error) {
    if (cropSession === edit) cropStatus.textContent = "Не удалось открыть изображение для кадрирования.";
    console.error(error);
  }
}

cropTransforms.forEach((button) => button.addEventListener("click", () => {
  if (button.dataset.zoom) cropSession.cropper.zoom(Number(button.dataset.zoom));
  else cropSession.cropper.rotate(Number(button.dataset.rotate));
}));

cropApply.addEventListener("click", () => {
  const edit = cropSession;
  const { width, height, limit } = edit.format;
  try {
    const canvas = edit.cropper.getCroppedCanvas({ width, height, fillColor: "#fff" });
    if (!canvas) throw new Error("Пустой кадр");
    let image = canvas.toDataURL("image/jpeg", 0.85);
    if (image.length > limit) image = canvas.toDataURL("image/jpeg", 0.65);
    if (!image.startsWith("data:image/jpeg;base64,") || image.length > limit) throw new Error("Кадр слишком большой");
    profileCrop.close();
    edit.onApply(image);
  } catch {
    cropStatus.textContent = "Не удалось подготовить кадр. Попробуй другую картинку.";
  }
});

profileCrop.addEventListener("close", () => {
  if (!cropSession) return;
  cropSession.cropper?.destroy();
  if (cropSession.revoke) URL.revokeObjectURL(cropSession.url);
  cropSession = null;
  cropImage.removeAttribute("src");
  cropPreview.replaceChildren();
});
