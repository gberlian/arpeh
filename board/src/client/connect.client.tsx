import { pageData, pageString } from "./page-data";
import { mountSubscriptions } from "./subscriptions";

/** Owner 23 Dec: first-time setup connects Claude, ChatGPT or a custom URL here, with the same list as Settings. */
export default function mount() {
  const token = pageString(pageData(), "token");
  const withPageToken = (url: string, body: string, signal?: AbortSignal) =>
    fetch(url, {
      method: "POST",
      signal: signal ?? null,
      body,
      headers: {
        "content-type": "application/json",
        "x-decision-token": token,
      },
    });
  void mountSubscriptions({
    workspace: undefined,
    withPageToken,
    onDraw: undefined,
    onNote: undefined,
    onChange: undefined,
    onCustom: undefined,
  }).load();
}

mount();
