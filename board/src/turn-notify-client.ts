/** Owner 7 Dec: browser notifications when an agent turn ends, or its checks fail, in any project of the open
 * workspace, while the board tab is hidden or another chat is on screen. Title: the project; body: the reply's first
 * line or "2 checks failed"; a click focuses the tab and opens that chat at that turn. Permission is asked on the
 * first press of the bell in the top bar (never on load); the bell then switches them on and off (kept per browser).
 * Phones: a Home Screen app has no Notification constructor, so the service worker shows them. */
export const NOTIFY_BELL = `<button type="button" class="notify-bell" id="notify-bell" aria-pressed="false" aria-label="Notifications" title="Notifications"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/><path class="notify-slash" d="M4 4l16 16"/></svg></button>`;

export const NOTIFY_CSS = `
nav.top .notify-bell { margin-left:auto; display:inline-grid; place-items:center; width:30px; height:30px; padding:0; border:1px solid var(--rule); border-radius:4px; background:transparent; color:var(--soft); cursor:pointer; }
nav.top .notify-bell:hover { color:var(--text); }
nav.top .notify-bell[aria-pressed="true"] { color:var(--text); }
nav.top .notify-bell[aria-pressed="true"] .notify-slash { display:none; }
`;


/** The minimum for a Home Screen app: a manifest and a service worker that shows notifications and routes a click
 * back to the board's open tab (or opens one at that chat and turn). It caches nothing. */
export const boardManifest = (ray: string) => JSON.stringify({
  name: "Apetown", short_name: "Apetown", start_url: /^[a-z0-9-]+$/.test(ray) ? "/board/p/" + ray : "/board/projects",
  scope: "/board/", display: "standalone", background_color: "#141414", theme_color: "#141414",
  icons: [{ src: "/board/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
});
/** Head tags of a workspace page for the Home Screen app. */
export const appHead = (ray: string) => '<link rel="manifest" href="/board/manifest.webmanifest?ray=' + encodeURIComponent(ray) + '">' +
  '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">' +
  '<meta name="theme-color" content="#141414"><link rel="apple-touch-icon" href="/board/icon.svg">';
export const BOARD_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#141414"/><circle cx="32" cy="32" r="12" fill="#8fd19e"/></svg>`;
export const BOARD_SW = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", event => {
  const data = event.notification.data || {};
  event.notification.close();
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = tabs.find(c => new URL(c.url).pathname === "/board/p/" + encodeURIComponent(data.ray || ""));
    if (tab) { await tab.focus(); tab.postMessage({ openTurn: data }); return; }
    const q = new URLSearchParams({ chat: data.chat || "", turn: data.turn || "", project: data.project || "" });
    await self.clients.openWindow("/board/p/" + encodeURIComponent(data.ray || "") + "?" + q);
  })());
});
`;
