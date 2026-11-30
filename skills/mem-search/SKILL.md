---
name: mem-search
description: >-
  Search antigravity-memory's persistent cross-session memory (past
  sessions, notes, and captured tool observations) for this project. Use
  when the user asks "did we already do this?", "how did we solve X
  before?", "what did we decide about Y?", or wants to recall past work
  instead of re-reading code or re-deriving a decision already made in an
  earlier session.
---

# Memory Search

Search past sessions, notes, and captured observations using
antigravity-memory's layered retrieval MCP tools — cheap index first,
expand only what's actually needed.

## Steps

1.  **Search the index.** Call `memory_search_index` with the user's query
    (and `projectPath` if known; omit it or pass `"all"` to search every
    tracked project). This returns a compact list — `id`, `type`
    (`session`/`note`/`observation`), `title`, `snippet` — no full
    content yet.

2.  **Read the index, don't fetch everything.** Scan titles and snippets to
    judge what's actually relevant. Most questions are answerable from the
    snippet alone — a session's structured summary (files changed / key
    decisions / open items) is often enough on its own.

3.  **Drill down only into what's relevant, using the entity's own id:**
    - For an `observation` id: call `memory_timeline(anchorId)` to see the
      few tool calls immediately before/after it in the same session, or
      `memory_get_observations([ids])` for full arguments, result, and
      compressed summary.
    - For a `note` id: call `memory_get_notes({ ids: [...] })` for the full
      prompt, response, and annotation.
    - For a `session` id: call `memory_get_session({ sessionId })` (or
      `memory_list_sessions`) for its full summary and notes.

4.  **Answer from what was found.** Cite the session's date and, where
    relevant, which files/decisions the past work involved — the user is
    asking because they don't want to re-derive something already settled.

## When search comes up empty

If `memory_search_index` returns no matches, say so plainly. Do not guess
at or fabricate a past decision that was never actually recorded.
