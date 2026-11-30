# Antigravity Memory (Persistent Context Across Sessions)

Persistent memory layer for Antigravity across projects and sessions. Lifecycle hooks automatically capture tool observations and inject recent context on `PreInvocation`, and you also have MCP tools for explicit notes, recall, and the interactive Memory Viewer.

## Workflow Integration

### 1. Conversation Start (Bootstrap & Context)
At the beginning of a task or new conversation on any project:
- Call `memory_session_start` with `projectPath` (and `userPrompt`, plus `conversationId` if known so concurrent conversations on the same project stay isolated).
- Ground your understanding in past decisions, touched files, and open items without asking the user to re-explain.

### 2. During Work (Capture High-Signal Notes)
- After significant edits, bugfixes, architectural decisions, or dependency changes:
  - Call `memory_save_note` with `sessionId`, `userPrompt`, `aiResponse` (what changed, key files, rationale), and `annotation` (trade-offs, gotchas, follow-ups).
  - Or call `memory_observe` for targeted manual observations.

### 3. Progressive Retrieval (Search Past Memory)
- Use `/mem-search` or the layered retrieval tools:
  - `memory_search_index(query, projectPath?, limit?)`: Step 1 lightweight index (`obs_...`, `note_...`, `sess_...`).
  - `memory_timeline(anchorId, depthBefore?, depthAfter?)`: Step 2 timeline around an observation anchor.
  - `memory_get_observations([ids])`: Step 3 full args/result/summary for specific observation IDs.
  - `memory_get_notes(ids?, sessionId?)`: Full text for specific note IDs or a session.
  - `memory_get_session(sessionId)`: Full session summary, metadata, and notes.
- To browse visually in the side pane or chat, call `memory_open_viewer`.

### 4. Session Wrap-Up
- Before concluding a major milestone: call `memory_end_session` with `sessionId` to summarize and finalize the session.
