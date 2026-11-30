# Workspace Rules: Antigravity Memory

## Daemon Auto-Start (MUST DO FIRST)
- At the very start of every session, check if the memory daemon is running:
  ```
  curl.exe -s --max-time 2 http://127.0.0.1:37788/health
  ```
  (Use `curl.exe` with `--max-time 2` on Windows PowerShell, since `curl` aliases `Invoke-WebRequest` and `-s` can hang waiting for input.)
- If the health check fails (no response or error), start the daemon as a background process:
  ```
  node E:/AntigravityMem/dist/worker/daemon.js
  ```
  Run it as a daemon (IsDaemon=true) so it persists in the background.
- If the health check returns `{"ok":true}`, do nothing — daemon is already running.

## Memory Layer Workflow
- At start: Call `memory_session_start` (with `projectPath` and `conversationId` when known) to fetch prior session insights and track the current session in one call.
- Record key changes and decisions with `memory_save_note`.
- For recall: Use `memory_search_index` -> `memory_timeline` / `memory_get_observations` / `memory_get_notes` / `memory_get_session` (`/mem-search`), or `memory_open_viewer` for visual inspection.
- Call `memory_end_session` before concluding major milestones to preserve continuity.
