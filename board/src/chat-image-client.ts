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
