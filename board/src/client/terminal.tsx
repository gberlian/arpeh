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
  main.append(host);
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
        if (response.status === 403) {
          clearInterval(timer);
          host.remove();
          return;
        }
        if (++misses > 3) {
          render(
            <p>Terminal disconnected. Refresh chat to reconnect.</p>,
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
      if (state.result) {
        render(
          <div data-terminal="" aria-live="polite">
            Terminal · {state.result}
          </div>,
          host,
        );
        clearInterval(timer);
        return;
      }
      const link =
        state.control && state.output.match(/https:\/\/[^\s<>"']+/)?.[0];
      render(
        <div key={session} data-terminal="" class="chat-terminal">
          <span class="tty-title" aria-live="polite">
            {state.privateStep
              ? "Action needed · Private sign-in"
              : state.control
                ? "You have control"
                : "Terminal · Agent has control"}
          </span>
          <pre tabIndex={0}>
            {"$ " + state.command + "\n"}
            {state.output || "Waiting for output…"}
          </pre>
          {state.result ? null : (
            <div>
              {state.control ? (
                <div>
                  <div>
                    {link ? (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerpolicy="no-referrer"
                      >
                        Sign in privately ↗{" "}
                      </a>
                    ) : null}
                    Check the site and script. Input goes to the script, not
                    chat.
                  </div>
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
                      aria-label="Private input"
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
  queueMicrotask(() => void refresh());
}
