# Moving services to bgrun

| Service | How the board reaches it |
|---|---|
| Mac project preview | The board transfers one running preview at a time. A transferred preview uses the bgrun SDK in a separate board-owned home. |
| Existing server app without bgrun | Temporary read-only status on private SSH. Old server-board previews keep their read-only bridge until retired. |
| Migrated server app | Arpeh → bgrun SDK → private SSH → server bgrun. Each server and Linux account has its own service list. No server Arpeh required. |

## Mac

The private board accepts a transfer for one declared preview, not a shell command. The caller must confirm the current PID. Check the app’s data and environment before the move: a guarded restart does not inherit the board’s private variables. Previews with custom environment settings, no separate logs or a root URL that fails the health check do not qualify.

| Operation | What to check |
|---|---|
| `POST /api/rays/<workspace>/services/<name>/adopt` | Same origin on the private owner listener. Send `X-Arpeh-Preview-Pid` with the PID shown in Services. Verify the original PID, port, HTTP response and logs. |
| `POST /api/rays/<workspace>/services/<name>/release` | Same header. Hand the original running process back before its first restart. Neither process nor logs are removed. |
| Stop, Start or Restart | Use the normal service controls. The board routes them to the selected manager. A missing SDK registration is never a reason to launch another copy. While bgrun cannot read the state, the preview keeps its last known one. |

![[../board/src/local-bgrun.ts#previewSdk]]

![[../board/src/local-bgrun.ts#takePreview]]

![[../board/src/local-bgrun.ts#managePreview]]

![[../board/src/services.ts#requestPreviewControl]]

## Server

Infra moves one app at a time. Match the exact Linux account, bgrun group and name, verify health and logs, then switch only its installation link. Revert that link if Infra rolls the app back. Remove temporary reads after Infra confirms the final migration.

An operator can move a linked service without editing board runtime data. In the private deployment inventory `~/.config/arpeh/service-routes.json` (owner only), give the exact existing link and its new SSH destination. For example:

```json
[{"installation":"/srv/board-data","workspace":"shop","project":"stock","binding":"live","user":"apps","group":"shop","name":"web","ssh":"admin@second"}]
```

If the move also changed the bgrun group from a shared group to the workspace’s own name, keep `group` as it was and set `destinationGroup` to that workspace name. The board reads the inventory on each request. Check status and History after a move. Refresh an open Services window before using its controls: confirmation from the previous host is refused. An unlisted service stays on the default server. The board never chooses a server by reading a project command or following a forwarded port.

![[../board/src/service-routes.ts#serviceRoutes]]

**Start** resumes the stopped registration with the server’s saved settings. It never uploads a command or environment. **History** shows lifecycle events, not the command or its arguments. If the group changes or the name disappears, refresh the link before attempting another action.

![[../board/src/remote-bgrun.ts#connectBgrun]]

![[../board/src/remote-services.ts#remoteServices]]

![[../board/src/remote-services.ts#remoteServiceResponse]]

![[../board/src/legacy-service-status.ts#legacyStatus]]

## Isolated board

bgrun starts the board with `--read-only` and one `--control <service>` for each app it may restart. The board then sees no other bgrun service and no program outside.

| Who asks | How |
|---|---|
| Services tab | lists approved services, reads their logs, restarts them |
| Agent | `service_control` with `restart` |
| Script run by an agent | `$ARPEH_SERVICE status`, `restart` or `logs`, then the service name; exit code 0 means done. The variable exists only on an isolated board. |

A workspace reaches the services of the bgrun group with its name, and those its Services tab matches by name or folder. Stop and Start are not possible from the board. When bgrun cannot read the state of a service, the answer is `unknown` and the exit code 1.

![[../board/src/approved-services.ts#passOnRequests]]

![[../board/src/approved-services.ts#answerRequest]]

![[../board/src/services-tab.ts#startApprovedServices]]

## Saved process numbers

Numbers start from 1 again whenever an isolated board restarts, so every record also keeps when its program was born.

![[../board/src/process-identity.ts#stillRuns]]
