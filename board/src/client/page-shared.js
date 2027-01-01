export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const ago = (ms, now = Date.now()) => {
  if (!ms) return "";
  const s = Math.max(0, (now - ms) / 1000);
  return s < 60
    ? "now"
    : s < 3600
      ? Math.round(s / 60) + "m"
      : s < 86400
        ? Math.round(s / 3600) + "h"
        : Math.round(s / 86400) + "d";
};
export async function post(url, body, headers = {}) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || "HTTP " + r.status);
  return out;
}
