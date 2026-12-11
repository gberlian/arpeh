import { pageData, pageString } from "./page-data";
import { copyDocumentReference, renderBoardDocument } from "./document-markdown.js";

export default async function mount() {
  const data = pageData(), ray = pageString(data, "ray");
  const button = document.querySelector<HTMLButtonElement>("#copy-doc-reference");
  const article = document.getElementById("doc"), source = document.getElementById("doc-data")?.textContent;
  if (!article || !source) return;
  const url = new URL("/board/p/" + encodeURIComponent(ray), location.origin);
  url.searchParams.set("doc", pageString(data, "ref"));
  button?.addEventListener("click", () => void copyDocumentReference(url.href, button));
  await renderBoardDocument(article, JSON.parse(source), ray);
  const query = new URLSearchParams(location.search);
  if (query.get("print") || query.get("pdf")) setTimeout(() => print(), 700);
}

await mount();
