---
name: bgrun
description: Run services in the background with bgrun, on macOS or Linux. Use to start, restart, stop and inspect named processes, read their logs, watch files or open the local dashboard.
---

# bgrun

Use [`bgrun` 3.14.0](https://www.npmjs.com/package/bgrun/v/3.14.0). Start, list, logs, restart, stop and delete are verified with it on macOS. Do not upgrade to 4.x on macOS: 4.1.3 and 4.2.0 report that a working service "failed to stay running after launch".

Run long-lived services under bgrun, not with `&` or `nohup`.

## Before you start

`bgrun --version` and `bgrun --json` show what is already installed and running. Other services on the machine may be managed by it, including the one you are running inside. If a global `bgrun` exists, manage its services with it and do not replace it unasked. Otherwise use `bunx bgrun@3.14.0`.

## Start and manage a service

```bash
bunx bgrun@3.14.0 --name my-api --directory "$PWD" --command 'bun run server.ts'
bunx bgrun@3.14.0 --json                      # all processes
bunx bgrun@3.14.0 my-api                      # details of one
bunx bgrun@3.14.0 my-api --logs --lines 30
bunx bgrun@3.14.0 --restart my-api            # after changing its code
bunx bgrun@3.14.0 --stop my-api               # stop, keep it registered
bunx bgrun@3.14.0 --delete my-api             # stop and forget it
```

A running process is not proof the service works: request its health URL and read the logs.

## Options

- A `.config.toml` in the service directory is loaded as environment variables: `[server]` with `port = 3000` becomes `SERVER_PORT=3000`. Use `--config other.toml` for another file or `--no-config` to skip it. Do not commit secrets.
- `--watch` restarts on file changes, for development.
- `--guard` restarts a process that crashes.
- `bunx bgrun@3.14.0 inline -- bun run dev` runs in the current terminal with the config loaded.
- `--dashboard` starts a web dashboard; read the printed URL. Keep it private: it can start and stop commands.

## Do not

- Do not run `--stop-all`, `--restart-all`, `--nuke` or `--clean`: they act on every service, including other projects'.
- Do not use `--force` or `--kill-port` before checking who owns the port: they kill whatever is listening.
- Do not restart the service that is running you from inside your own task; it ends the task.

For the programmatic API and other options, read the README of the installed package.
