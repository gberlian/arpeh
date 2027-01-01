import path from "node:path";
import { measureSync } from "measure-fn";
import { boardProjects } from "./delivery-projects.ts";
import { boardTasks } from "./board-tasks.ts";
import { linkOldResults } from "./result-links.ts";
import { nameResults, resultNames } from "./result-paths.ts";

/** Before agents start: give pre-existing Results the same names as new ones.
 * An unavailable workspace must not prevent the other boards from starting. */
export function migrateResults(root: string, ray: string) {
  try {
    for (const project of boardProjects(root, ray)) {
      try {
        const names = resultNames(root, ray, project.id);
        const cards = boardTasks(root, ray, project.id, true).filter(
          (card) => !names?.cards[card.id],
        );
        if (names && !cards.length) {
          linkOldResults(path.join(root, ray), project.id, names);
          continue;
        }
        measureSync("Name Result: " + ray + "/" + project.title, () => {
          nameResults(root, ray, project, cards);
        });
      } catch (error) {
        console.error("Could not name Result:", project.title, error);
      }
    }
  } catch (error) {
    console.error("Could not prepare Result names:", ray, error);
  }
}
