---
name: bgrun
description: Run services in the background with bgrun, on macOS or Linux. Use to start, restart, stop and inspect named processes, read their logs, watch files or open the local dashboard.
---

# bgrun

Run every app, tunnel and job through bgrun. Never create a systemd unit or timer, never use `systemd-run`, and never add another supervisor.

For app services use Arpeh and the bgrun SDK. Use `serve_preview` for project previews, `service_control` only for your own declared preview and Services to inspect a linked server app. Never launch a local replacement for an unavailable remote service.

- Remote management: Arpeh → bgrun SDK → private SSH → server bgrun. No public control endpoint, second Arpeh or credentials in the browser.
- Unmigrated server apps are read-only. If the SDK lacks a feature, report the gap. Do not switch managers, replace the installed runner, or start another copy.
- Use the installed SDK’s public API and types. Check the exact group and service name before any action. Do not infer ownership from a port. Preserve the port, working directory, environment, data and both logs.
- For a planned migration, adopt without restarting where supported, check health and keep rollback ready. Never restart a board from a running turn.
- Do not stop all, force a port free or expose a dashboard. Keep secrets out of logs and version control.
