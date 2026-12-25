export function mountWelcome(
  post: (url: string, body: string) => Promise<Response>,
) {
  const el = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const dialog = el<HTMLDialogElement>("home-subscriptions"),
    open = () => dialog.showModal();
  el("manage-connections").onclick = open;
  el("close-connect").onclick = () => dialog.close();
  const setup = el("home-setup");
  if (!setup) return;
  const id = setup.dataset.id!,
    key = "welcome:" + id,
    box = el<HTMLTextAreaElement>("welcome-draft"),
    send = el<HTMLButtonElement>("welcome-send"),
    connect = el("home-connect"),
    hint = el("welcome-hint");
  box.value = sessionStorage.getItem(key) || "";
  box.oninput = () => sessionStorage.setItem(key, box.value);
  const example = el("welcome-example");
  example.onclick = el("home-try").onclick = () => {
    if (!box.value) {
      box.value = example.textContent!;
      box.dispatchEvent(new Event("input"));
    }
    box.focus();
  };
  connect.onclick = open;
  dialog.onclose = () => box.focus();
  let ready = false,
    claude = false;
  async function refresh() {
    const data = await (
      await fetch("/api/board/subscriptions", { cache: "no-store" })
    ).json();
    claude =
      data.accounts.some((a: any) => a.signedIn && a.provider === "claude") ||
      data.customUrls.some((a: any) => a.activeFor.includes("claude"));
    const before = ready;
    ready =
      data.accounts.some((a: { signedIn: boolean }) => a.signedIn) ||
      data.customUrls.some((a: { activeFor: string[] }) => a.activeFor.length);
    connect.dataset.done = String(ready);
    send.textContent = ready ? "Send" : "Connect to send";
    hint.textContent = ready
      ? "Connected. Review your message before sending."
      : "Connect ChatGPT, Claude or a Custom URL to send. Keep keys out of chat.";
    if (!before && ready && dialog.open) dialog.close();
    if (
      ready &&
      !box.value &&
      el("home-try").dataset.done === "true" &&
      el("home-create").dataset.done === "true"
    )
      setup.hidden = true;
  }
  new BroadcastChannel("board-subscriptions").onmessage = () => void refresh();
  void refresh();
  send.onclick = async () => {
    if (!ready) return open();
    const text = box.value.trim();
    if (!text) return box.focus();
    send.disabled = box.readOnly = true;
    try {
      const { models } = await (await fetch("/api/rays/personal/model")).json();
      const model = models?.find((m: { id: string }) =>
        m.id.startsWith(claude ? "claude-" : "gpt-"),
      )?.id;
      if (!model)
        throw Error("No connected model available. Check Subscriptions.");
      const r = await post(
        "/api/rays/personal/projects/" + id + "/chat",
        JSON.stringify({ id: crypto.randomUUID(), text, model }),
      );
      if (!r.ok) throw Error((await r.json()).error || "Could not send");
      sessionStorage.removeItem(key);
      box.value = "";
      location.assign(el<HTMLAnchorElement>("welcome-open").href);
    } catch (e) {
      hint.textContent = String(e);
      send.disabled = box.readOnly = false;
    }
  };
}
