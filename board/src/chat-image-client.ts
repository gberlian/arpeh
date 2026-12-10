import { CHAT_IMAGE_TYPES, MAX_CHAT_IMAGE_BYTES, MAX_CHAT_IMAGES } from "./harness/chat-images.ts";

export const CHAT_IMAGE_HTML = `<div id="chat-image-drafts" class="chat-image-drafts" aria-label="Images to send" hidden></div>
<input type="file" id="chat-image-file" accept="${CHAT_IMAGE_TYPES.join(",")}" multiple hidden>`;
export const CHAT_IMAGE_BUTTON = '<button type="button" id="chat-attach-image" aria-label="Attach images" title="Attach images"><span aria-hidden="true">+</span></button>';

export const CHAT_IMAGE_CSS = `
.chat-compose.image-drop { outline:2px dashed var(--done); outline-offset:2px; }
.compose-bar:has(#chat-status.err) { flex-wrap:wrap; }
.compose-bar:has(#chat-status.err) #chat-send { margin-inline-start:auto; }
.compose-bar #chat-status.err { order:2; flex:1 0 100%; white-space:normal; overflow:visible; text-align:start; padding:0; }
#chat-attach-image { width:29px; min-height:30px; flex:none; padding:0; font-size:20px; line-height:1; }
.chat-image-drafts { display:flex; flex-wrap:wrap; gap:6px; padding:6px 8px 0; }
.chat-image-draft { position:relative; width:64px; height:64px; }
.chat-image-draft img { display:block; width:100%; height:100%; object-fit:cover; border-radius:6px; border:1px solid var(--rule); box-sizing:border-box; }
.chat-image-draft button { position:absolute; inset-block-start:3px; inset-inline-end:3px; border-radius:50%; background:var(--ink); color:var(--text); width:23px; min-height:23px; padding:0; line-height:1; }
.chat-image-message { display:flex; flex-wrap:wrap; gap:6px; margin:4px 0; }
.chat-image-message a { display:block; border:1px solid var(--rule); border-radius:6px; overflow:hidden; background:var(--ink); }
.chat-image-message a:hover, .chat-image-message a:focus-visible { border-color:var(--done); }
.chat-image-message img { display:block; width:auto; max-width:100%; height:96px; max-height:24vh; object-fit:contain; }
.pcard .chat-image-full { display:block; margin:10px auto 0; max-width:100%; max-height:72dvh; object-fit:contain; }
`;

export const CHAT_IMAGE_CLIENT = `
const chatAttachmentInput = document.getElementById("chat-image-file");
const chatAttachButton = document.getElementById("chat-attach-image");
const chatImageDrafts = document.getElementById("chat-image-drafts");
let legacyChatAttachments = false;
let renderedDraftImages, renderedDraftSending;
const imageFormats = ${JSON.stringify(CHAT_IMAGE_TYPES)};
const imageCountLimit = ${MAX_CHAT_IMAGES}, imageBytesLimit = ${MAX_CHAT_IMAGE_BYTES};
const imageExtensions = { png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", gif:"image/gif", webp:"image/webp" };
const chatFileType = file => file.type || imageExtensions[file.name.split(".").at(-1).toLowerCase()];
const canAttachImages = () => !TASK_BOARD || !!activeChat || legacyChatAttachments;
function paintChatImages(state) {
  chatAttachButton.hidden = !canAttachImages();
  chatAttachButton.disabled = state.sending;
  if (renderedDraftImages === state.images && renderedDraftSending === state.sending) return;
  renderedDraftImages = state.images;
  renderedDraftSending = state.sending;
  chatImageDrafts.hidden = !state.images?.length;
  chatImageDrafts.replaceChildren(...(state.images || []).map(item => {
    const preview = document.createElement("div");
    preview.className = "chat-image-draft";
    const image = document.createElement("img");
    image.src = item.url;
    image.alt = item.file.name || "Attached image";
    preview.title = image.alt;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove " + image.alt);
    remove.disabled = state.sending;
    remove.onclick = () => {
      state.images = state.images.filter(other => other !== item);
      state.retry = null;
      URL.revokeObjectURL(item.url);
      paintComposer();
    };
    preview.append(image, remove);
    return preview;
  }));
}
function addChatImages(files) {
  const state = composerState(), selected = Array.from(files);
  if (!selected.length || state.sending) return;
  const previous = state.images || [];
  let error = "";
  if (!canAttachImages()) error = "Open an agent chat to send images.";
  else if (selected.some(file => !imageFormats.includes(chatFileType(file)) || !file.size)) error = "Choose a PNG, JPEG, GIF or WebP image.";
  else if (previous.length + selected.length > imageCountLimit) error = "Attach up to four images.";
  else if (previous.reduce((sum, item) => sum + item.file.size, 0) + selected.reduce((sum, file) => sum + file.size, 0) > imageBytesLimit) {
    error = "Attachments can total up to 8 MB.";
  }
  if (!error) {
    state.images = [...previous, ...selected.map(file => ({ file, url:URL.createObjectURL(file) }))];
    state.retry = null;
    chatText.focus();
  }
  state.error = !!error;
  state.status = error;
  paintComposer();
}
function clearSentImages(state, images) {
  if (state.images !== images) return;
  state.images = undefined;
  for (const item of images || []) URL.revokeObjectURL(item.url);
}
async function chatMessageFor(state, text, images, settings = {}) {
  if (state.retry?.message.text === text && state.retry.images === images &&
      state.retry.message.resumeTurnId === settings.resumeTurnId) return state.retry.message;
  const encoded = await Promise.all((images || []).map(({ file }) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("Could not read " + (file.name || "the image") + "."));
    reader.onload = () => resolve({ name:file.name, mimeType:chatFileType(file), data:String(reader.result).split(",", 2)[1] });
    reader.readAsDataURL(file);
  })));
  const message = { id:crypto.randomUUID(), text, ...settings, ...(encoded.length ? { images:encoded } : {}) };
  state.retry = { message, images };
  return message;
}
chatAttachButton.onclick = () => chatAttachmentInput.click();
chatAttachmentInput.onchange = () => { addChatImages(chatAttachmentInput.files); chatAttachmentInput.value = ""; };
compose.addEventListener("dragover", event => {
  if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
  event.preventDefault();
  const acceptsFiles = canAttachImages() && !composerState().sending;
  event.dataTransfer.dropEffect = acceptsFiles ? "copy" : "none";
  compose.classList.toggle("image-drop", acceptsFiles);
});
compose.addEventListener("dragleave", event => {
  if (!compose.contains(event.relatedTarget)) compose.classList.remove("image-drop");
});
compose.addEventListener("drop", event => {
  compose.classList.remove("image-drop");
  if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
  event.preventDefault();
  addChatImages(event.dataTransfer.files);
});
chatText.addEventListener("paste", event => {
  const files = Array.from(event.clipboardData?.files || []).filter(file => chatFileType(file)?.startsWith("image/"));
  if (!files.length) return;
  event.preventDefault();
  addChatImages(files);
});
function chatImagesHtml(images) {
  if (!images?.length) return "";
  return '<div class="chat-image-message">' + images.map(image => {
    const href = "/api/rays/" + encodeURIComponent(RAY) + "/chat-images/" + encodeURIComponent(image.file);
    return '<a href="' + esc(href) + '" data-chat-image="' + esc(image.name) + '" target="_blank" rel="noopener">' +
      '<img src="' + esc(href) + '" alt="' + esc(image.name) + '" loading="lazy"></a>';
  }).join("") + '</div>';
}
document.addEventListener("click", event => {
  const image = event.target.closest("a[data-chat-image]");
  if (!image || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  beginPanel({ chatImage:image.href });
  panel.classList.add("wide");
  panelRender(h("div", { class:"pcard" }, h("h2", { key:"title" }, String(image.dataset.chatImage)), h("img", { key:"image", class:"chat-image-full", src:image.href, alt:String(image.dataset.chatImage) })));
  showPanel();
});
`;
