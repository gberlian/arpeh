import { pageData, pageString } from "./page-data";
import { mountHome } from "./home.js";

export default function mount() {
  mountHome({ token: pageString(pageData(), "token") });
}

mount();
