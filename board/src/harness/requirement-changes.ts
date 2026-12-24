export type RequirementChange = 'added' | 'edited' | 'check' | 'deleted';
type Card = { id: string; text: string };
export type ChangedCard = Card & { change: RequirementChange; projectId?: string };

/** project_create's starting requirements, one per line. */
export const requirementLines = (text: unknown) => typeof text === 'string'
  ? text.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean) : [];

/** How each tool's answer names the card it changed. */
const ANSWERS: { tools: string[]; change: RequirementChange; pattern: RegExp }[] = [
  { tools: ['board_requirement_add'], change: 'added', pattern: /^Added card ([\w-]+): ([^\n]*?)(?:\. (?:It has no check yet|The board's check writer)[^\n]*|\.)?(?:\n|$)/ },
  { tools: ['requirement_edit'], change: 'edited', pattern: /^Card ([\w-]+) of [^\n]*? now reads: ([^\n]*)/ },
  { tools: ['check_save', 'board_card'], change: 'check', pattern: /^(?:Saved the check of|Writing a new check for) card ([\w-]+): ([^\n]*?)(?:\. (?:It runs once written|It has no check yet|The board's check writer)[^\n]*|\.)?(?:\n|$)/ },
  { tools: ['board_card'], change: 'deleted', pattern: /^Deleted card ([\w-]+): ([^\n]*)/ },
];

/** Owner 23 Dec: the requirement cards one call added, reworded, deleted or gave another check. A refused call names no
 * card; a card saved with a check that could not run is still named, because the card did change. */
export function changedCards(name: string, input: unknown, output: string, cards?: (projectId: string) => Card[]): ChangedCard[] {
  if (name === 'project_create') {
    const projectId = /^Created project [^\n]*\(ID ([\w-]+)\)/.exec(output)?.[1];
    if (!projectId) return [];
    let made: Card[] = [...output.matchAll(/^- card ([\w-]+): (.*)$/gm)].map(m => ({ id: m[1]!, text: m[2]! }));
    // Projects created before 24 Dec name no cards: they are found by their words.
    if (!made.length) {
      const lines = requirementLines((input as { requirements?: unknown } | null)?.requirements);
      const known = lines.length ? cards?.(projectId) ?? [] : [];
      made = lines.flatMap(text => known.find(card => card.text === text) ?? []);
    }
    return made.map(({ id, text }) => ({ id, text, change: 'added', projectId }));
  }
  for (const { tools, change, pattern } of ANSWERS) {
    const m = tools.includes(name) ? pattern.exec(output) : null;
    if (m) return [{ id: m[1]!, text: m[2]!, change }];
  }
  return [];
}

const WEIGHT: RequirementChange[] = ['check', 'edited', 'added', 'deleted'];
/** A card touched several times in a turn has one link, which names the change that says most. */
export const mainChange = (before: RequirementChange | undefined, next: RequirementChange) =>
  before && WEIGHT.indexOf(before) > WEIGHT.indexOf(next) ? before : next;
