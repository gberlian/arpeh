/** Presentation only. Keep full IDs/efforts for validation, saved choices and old turns. */
import { currentModels, type Model } from "../current-models.ts";
export { currentModels };

export function fillModelMenu(
  select: HTMLSelectElement,
  models: Model[],
  selected: string,
) {
  const current = currentModels(models);
  // Only the effective selection may be outside the shortlist. Do not advertise it to other chats.
  const retained = selected && !current.some((m) => m.id === selected);
  const saved =
    retained && models.find((m) => m.id === selected && !m.disabled);
  const groups = [
    ["claude", "Claude"],
    ["codex", "GPT"],
  ]
    .map(([key, label]) => {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const m of current) {
        if (
          (m.provider || (/^claude/i.test(m.id) ? "claude" : "codex")) === key
        )
          group.append(new Option(m.name || m.id, m.id));
      }
      return group;
    })
    .filter((group) => group.childElementCount);
  select.replaceChildren(...groups);
  if (retained) {
    const option = new Option(
      saved
        ? (saved.name || selected) + " · saved"
        : selected + " · unavailable",
      selected,
    );
    option.disabled = !saved;
    select.prepend(option);
  }
  select.value = selected;
}
