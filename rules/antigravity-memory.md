---
name: antigravity-memory
description: Persistent memory layer for Gemini in Antigravity IDE. Maintains context, notes, and architectural decisions across sessions.
---

# Antigravity Memory (Persistent Context Across Sessions)

Persistent memory layer for Gemini across projects and sessions. Maintains context, notes, and architectural decisions.

## Workflow Integration

### 1. Conversation Start (Retrieve Context)
At the beginning of a conversation or complex task on a project:
- Call `memory_session_start` with `projectPath` (and optional `userPrompt` and `conversationId`).
- Ground your understanding in past decisions, touched files, and known issues without asking the user to re-explain.

### 2. During Work (Capture Actions & Decisions)
- After significant edits, bugfixes, architectural choices, or adding packages:
  - Call `memory_save_note` with `sessionId`, `userPrompt`, `aiResponse` (what changed, key files, rationale), and `annotation` (trade-offs, gotchas, follow-ups).
  - Alternatively, call `memory_observe` for specific function/tool modifications.

### 3. Progressive Retrieval (When Searching Past Memory)
- Use `/mem-search` or the layered retrieval tools:
  - `memory_search_index(query, projectPath?, limit?)`: Step 1 lightweight search returning entity IDs (`sess_...`, `note_...`, `obs_...`), types, and snippets.
  - `memory_timeline(anchorId, depthBefore?, depthAfter?)`: Step 2 observation timeline around a specific anchor.
  - `memory_get_observations([ids])`: Step 3 full observation payloads (`args`, `result`, `compressed_data`).
  - `memory_get_notes(ids?, sessionId?)`: Full note contents for note IDs or a session.
  - `memory_get_session(sessionId)`: Full session summary and notes.
  - `memory_open_viewer(projectPath?, tab?, query?)`: Open the interactive Memory Viewer MCP App.

### 4. Session Wrap-Up (Summarize & Compress)
- When completing a milestone or wrapping up a session:
  - Call `memory_end_session` with `sessionId` to produce a compressed session summary stored in SQLite with FTS5 search index.
