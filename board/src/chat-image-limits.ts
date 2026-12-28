export const CHAT_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];
export const MAX_CHAT_IMAGES = 4;
/** The largest file of a chat, a Result or a preview. This is the only place to change it. */
export const MAX_CHAT_FILE_BYTES = 200 * 1024 * 1024;
/** A larger picture goes to the model as a smaller copy; the original stays for download. Claude takes 10 MB, counted after
 * base64 has made the picture a third larger. */
export const MAX_CHAT_IMAGE_BYTES = 7 * 1024 * 1024;
/** Files inside the message itself, as another board or a page opened before an update sends them. */
export const MAX_INLINE_BYTES = 32 * 1024 * 1024;
/** One request of an upload. Cloudflare refuses a request over 100 MB. */
export const UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const inMB = (bytes: number) =>
  Math.max(1, Math.round(bytes / 1024 / 1024)) + " MB";
export const tooLarge = (name: string) =>
  name +
  " is too large. A file can be up to " +
  inMB(MAX_CHAT_FILE_BYTES) +
  ".";
