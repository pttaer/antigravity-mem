# Antigravity Memory (Workspace)

- **Hook-first**: `SessionStart`/`PreInvocation` auto-injects `# Memory` + `sessionId`. Only call `memory_session_start` if missing, and only run `node E:/AntigravityMem/dist/worker/daemon.js` (`IsDaemon=true`) if `http://127.0.0.1:37788/health` fails when needed.
- **Capture**: Call `memory_save_note` after key changes/decisions; call `memory_end_session` before major milestones.
- **On-the-fly recall**: `memory_search_index` → `memory_timeline` / `memory_get_notes` / `memory_get_session` (or `memory_open_viewer` for UI).
