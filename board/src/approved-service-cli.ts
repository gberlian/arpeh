/** $ARPEH_SERVICE status|restart|logs <service>: the board asks bgrun, and the exit code says whether it was done. */
import { askBoard, type ApprovedAction } from "./approved-services.ts";

const [workspace, action, name] = process.argv.slice(2);
if (!workspace || !name || !/^(status|restart|logs)$/.test(action ?? "")) {
  console.error("Usage: $ARPEH_SERVICE status|restart|logs <service>");
  process.exit(2);
}
try {
  console.log(await askBoard(workspace, action as ApprovedAction, name));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
