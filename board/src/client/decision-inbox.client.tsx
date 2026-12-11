import { pageData, pageString } from "./page-data";
import { mountDecisionInbox } from "./decision-inbox.js";

export default function mount() {
  mountDecisionInbox({ token: pageString(pageData(), "token") });
}

mount();
