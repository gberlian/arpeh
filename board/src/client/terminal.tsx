/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
export function watchTerminal(
  main: HTMLElement,
  open: () => boolean,
  send: (request: object) => Promise<Response>,
) {
  const host = document.createElement("section");
  host.dataset.terminalHost = "1";
  render(null, host);
  main.querySelector("h2")!.after(host);
  let session = "",
    busy = false,
    misses = 0,
    seq = 0;
  async function refresh(action = "read", input?: string) {
    if ((busy && action === "read") || !open() || !host.isConnected) return;
    const ticket = ++seq;
    busy = true;
    try {
      const response = await send({ action, input, session });
      if (ticket !== seq || !open()) return;
      if (!response.ok) {
        if (response.status === 403 || (++misses > 2 && session)) {
          render(
            <p>Terminal disconnected. Reopen Turn details to reconnect.</p>,
            host,
          );
          clearInterval(timer);
        }
        return;
      }
      const state = await response.json();
      misses = 0;
      if (ticket !== seq || !open()) return;
      session = state.session;
      const old = host.querySelector("pre");
      const follow =
        !old || old.scrollHeight - old.scrollTop - old.clientHeight < 25;
      render(
        <div
          key={session}
          data-terminal=""
          style="padding:12px;background:#16202c;color:#edf5ff;border-radius:10px;margin:8px 0"
        >
          <strong>
            Terminal ·{" "}
            {state.result ||
              (state.privateStep
                ? "Private sign-in"
                : state.control
                  ? "You have control"
                  : "Agent has control")}
          </strong>
          <pre style="white-space:pre-wrap;overflow:auto;overflow-wrap:anywhere;max-height:28vh;color:inherit;background:transparent">
            {"$ " + state.command + "\n"}
            {state.output || "Waiting for output…"}
          </pre>
          {state.result ? null : (
            <div>
              {state.control ? (
                <div>
                  <p>
                    Verify the command and website. Sign in in your browser.
                    Send an OTP only to a trusted script here, never in chat.
                    The script receives your input.
                  </p>
                  <form
                    onSubmit={(e: Event) => {
                      e.preventDefault();
                      const box = host.querySelector("input")!;
                      void refresh("send", box.value);
                      box.value = "";
                    }}
                  >
                    <input
                      type="password"
                      autocomplete="off"
                      maxlength="512"
                      placeholder="Private input or Enter"
                    />
                    <button type="submit">Send line</button>
                  </form>
                  <button type="button" onClick={() => refresh("return")}>
                    Return to agent
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => refresh("take")}>
                  Take over
                </button>
              )}
              <button type="button" onClick={() => refresh("interrupt")}>
                Cancel script
              </button>
            </div>
          )}
        </div>,
        host,
      );
      const pre = host.querySelector("pre")!;
      if (follow) pre.scrollTop = pre.scrollHeight;
      if (state.result) clearInterval(timer);
    } catch {
      if (ticket === seq && open() && session)
        render(<p>Reconnecting…</p>, host);
    } finally {
      if (ticket === seq) busy = false;
    }
  }
  const timer = setInterval(() => {
    if (!open() || !host.isConnected) {
      clearInterval(timer);
      host.remove();
    } else void refresh();
  }, 800);
  void refresh();
}
