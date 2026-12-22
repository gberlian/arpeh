# Moving services to bgrun

Nothing moves before bgrun 4.3.0 is published and passes on macOS and Linux.

## bgrun watcher (read from source, not run)
| Case | Behaviour |
|---|---|
| Crash | A guard process polls every 5 s and restarts at once; after 5 restarts it backs off 30 s, doubling to 5 min. |
| Memory | Restart after 3 polls over the limit. |
| Reboot | No. bgrun does not install itself; an OS service (launchd, systemd) must start it. |

## Order, one service at a time
1. 4.3.0 installed on the Mac and the server; its macOS start test passes.
2. Pick the least important service. Record its port, data folder and command.
3. Adopt the running process into bgrun (need 10), no restart; address and data stay.
4. Check the port answers, the logs read and Stop and Start work.
5. Mark it `bgrun` in the per-service choice; the Services tab reads through the bgrun backend.
6. Wait a day; then the next service.

## Way back
Mark the service `manager` again. The manager's state file is never deleted, so it adopts the process by its port, as it does after a board restart.

## Last step
When every service has run on bgrun for a week, remove the manager's process handling.
