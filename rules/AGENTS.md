# Antigravity Memory

- **Hook-first**: `SessionStart`/`PreInvocation` auto-injects `# Memory` + `sessionId` once per conversation. Only call `memory_session_start(projectPath, conversationId)` if no memory context was injected.
- **Capture**: Call `memory_save_note(sessionId, ...)` after key edits/decisions; call `memory_end_session(sessionId)` before major milestones.
- **On-the-fly recall**: Use `memory_search_index` → `memory_timeline` / `memory_get_notes` / `memory_get_session` (or `memory_get_context` for full summary; `memory_open_viewer` for UI).
