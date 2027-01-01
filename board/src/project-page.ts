import type { State } from "./card-lane";

export type Requirement = {
  part?: string;
  lane: State;
  archived?: boolean;
};

export function groupRequirements<T extends Requirement>(cards: readonly T[]) {
  const groups = new Map<
    string,
    Record<State, number> & { part: string; cards: T[] }
  >();
  for (const card of cards) {
    if (card.archived) continue;
    const part = card.part?.trim() || "Other branches";
    let group = groups.get(part);
    if (!group) {
      group = {
        part,
        cards: [],
        passing: 0,
        failing: 0,
        unbuilt: 0,
        unknown: 0,
      };
      groups.set(part, group);
    }
    group.cards.push(card);
    group[card.lane]++;
  }
  return [...groups.values()];
}

export function resultType(target = "artifact") {
  if (target === "artifact") return "Artifact";
  if (/^(service|remote):/.test(target)) return "Service";
  if (/^(document|workspace|note):/.test(target)) return "Document";
  return "Unrecognized result";
}
