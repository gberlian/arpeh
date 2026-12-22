# Moving services to bgrun

| Service | How the board reaches it |
|---|---|
| Mac project preview | The existing manager until explicitly migrated. The SDK adapter is tested, not active. |
| Existing server app without bgrun | Temporary read-only status on private SSH. Old server-board previews keep their read-only bridge until retired. |
| Migrated server app | Arpeh → bgrun SDK → private SSH → server bgrun. The connector stays off until the remote SDK is available. No server Arpeh required. |

## Mac

![[../board/src/service-backend.ts#BgrunBackend]]

![[../board/src/service-backend.ts#pickBackend]]

For one app at a time:

1. Record the running PID and birth identity, command, working directory, data location, port, environment source, both log paths, desired state and health probe. Never put credentials in a service link.
2. Verify that bgrun can store the restart command separately from the current process command line, preserve the port and environment, and release the registration without killing the app. Test a disposable app first, including crash recovery and intentional stop across reboot.
3. Suspend the old manager's restart loop for that app only. Adopt without changing PID or port. A conflicting registration, changed identity or missing rollback blocks the move. Never let both supervisors launch it.
4. Check the original PID, HTTP response, logs and ownership, then switch the app to bgrun. Verify the next planned restart before proceeding. A failed check means release the registration without stopping the app and return control to the old manager, verifying the listener again.

## Server

Infra moves one app at a time. Match the exact bgrun group and name, verify health and logs, then switch only its installation link. Revert that link if Infra rolls the app back. Remove temporary reads after Infra confirms the final migration.

![[../board/src/remote-bgrun.ts#RemoteBgrun]]

![[../board/src/legacy-service-status.ts#legacyStatus]]
