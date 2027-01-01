// Only visible requests need updates. Share reads by destination, not by recipient.
type Status = { state: string; model?: string };
export function watchSent(
  read: (url: URL) => Promise<Status | undefined | null>,
) {
  const cache = new Map<string, Status & { next: number }>();
  let loading = false;
  async function refresh() {
    if (loading || document.hidden) return;
    const links = [
      ...document.querySelectorAll<HTMLAnchorElement>(
        "a[data-produced-message]",
      ),
    ].filter((a) => {
      const r = a.getBoundingClientRect();
      return r.height && r.bottom >= 0 && r.top < innerHeight;
    });
    const due = [...new Set(links.map((a) => a.href))]
      .filter((h) => (cache.get(h)?.next ?? 0) <= Date.now())
      .slice(0, 6);
    loading = true;
    try {
      await Promise.all(
        due.map(async (href) => {
          const { state, model } = (await read(new URL(href)).catch(
            () => null,
          )) || { state: "Unavailable", model: "" };
          const delay = /^(Queued|Working|Waiting for input)$/.test(state)
            ? 2000
            : state === "Unavailable"
              ? 15000
              : 120000;
          cache.set(href, { state, model, next: Date.now() + delay });
        }),
      );
      for (const a of links) {
        const el = a.querySelector("[data-sent-status]"),
          state = cache.get(a.href)?.state;
        const route = a.querySelector("[data-sent-route]"),
          model = cache.get(a.href)?.model ?? "";
        if (route && route.textContent !== model) route.textContent = model;
        if (el && state && el.textContent !== state) el.textContent = state;
      }
    } finally {
      loading = false;
    }
  }
  setInterval(refresh, 600);
  document.addEventListener("visibilitychange", refresh);
}
