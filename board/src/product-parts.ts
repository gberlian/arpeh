/** The parts of the product a project's requirements are about, for the tree and the project's page. It imports nothing,
 * so the page never pulls in server code. */
export const PARTS_FROM = 12;
export const UNSORTED = "Not sorted yet";

/** No parts for a short list or when everything is about one part. The order is by name, so it never moves by itself. */
export function productParts<T extends { area?: string | null }>(
  cards: T[],
): { name: string; cards: T[] }[] {
  const parts = new Map<string, T[]>(),
    rest: T[] = [];
  for (const card of cards) {
    if (!card.area) rest.push(card);
    else if (parts.has(card.area)) parts.get(card.area)!.push(card);
    else parts.set(card.area, [card]);
  }
  if (cards.length <= PARTS_FROM || parts.size < 2) return [];
  return [
    ...[...parts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, own]) => ({ name, cards: own })),
    ...(rest.length ? [{ name: UNSORTED, cards: rest }] : []),
  ];
}
