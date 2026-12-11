/** Only configuration, never code, is passed from the server shell to the browser. */
export function pageData(): unknown {
  const data = document.getElementById("board-page-data")?.textContent;
  if (!data) throw Error("Missing board page data");
  return JSON.parse(data);
}

export function pageString(data: unknown, key: string): string {
  if (!data || typeof data !== "object" || !(key in data)) throw Error(`Missing board page field: ${key}`);
  const value = (data as Record<string, unknown>)[key];
  if (typeof value !== "string") throw Error(`Invalid board page field: ${key}`);
  return value;
}
