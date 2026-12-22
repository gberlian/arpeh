# Moving services to bgrun

| Service | How the board reaches it |
|---|---|
| Mac project preview | The existing manager until explicitly migrated. The SDK adapter is tested, not active. |
| Existing server app without bgrun | Temporary read-only status on private SSH. Old server-board previews keep their read-only bridge until retired. |
| Migrated server app | Arpeh → bgrun SDK → private SSH → server bgrun. Each Linux account has a separate service list. No server Arpeh required. |

## Mac

![[../board/src/service-backend.ts#BgrunBackend]]

![[../board/src/service-backend.ts#pickBackend]]

For one app at a time:

1. Record the running PID and birth identity, command, working directory, data location, port, environment source, both log paths, desired state and health probe. Never put credentials in a service link.
2. Verify that bgrun can store the restart command separately from the current process command line, preserve the port and environment, and release the registration without killing the app. Test a disposable app first, including crash recovery and intentional stop across reboot.
3. Suspend the old manager's restart loop for that app only. Adopt without changing PID or port. A conflicting registration, changed identity or missing rollback blocks the move. Never let both supervisors launch it.
4. Check the original PID, HTTP response, logs and ownership, then switch the app to bgrun. Verify the next planned restart before proceeding. A failed check means release the registration without stopping the app and return control to the old manager, verifying the listener again.

## Server

Infra moves one app at a time. Match the exact Linux account, bgrun group and name, verify health and logs, then switch only its installation link. Revert that link if Infra rolls the app back. Remove temporary reads after Infra confirms the final migration.

**Start** resumes the stopped registration with the server’s saved settings. It never uploads a command or environment. **History** shows lifecycle events, not the command or its arguments. If the group changes or the name disappears, refresh the link before attempting another action.

![[../board/src/remote-bgrun.ts#connectBgrun]]

![[../board/src/remote-services.ts#remoteServices]]

![[../board/src/remote-services.ts#remoteServiceResponse]]

![[../board/src/legacy-service-status.ts#legacyStatus]]
