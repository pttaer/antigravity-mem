# SDD ledger — plan: docs/superpowers/plans/2026-09-17-close-claude-mem-gaps.md

## Pre-flight Conflict Scan
| Tasks | Shared Interface / File | Agrees? | Notes / Ruling |
|---|---|---|---|
| Task 1 ↔ Task 2 | `NoteType`, `notes.note_type` | Yes | Task 1 persists note_type; Task 2 scores based on NOTE_TYPE_WEIGHT |
| Task 2 ↔ Task 3 | `NoteType`, `NOTE_TYPE_WEIGHT` | Yes | Task 3 filters on high-signal note_types (decision, bugfix, security) |
| Task 3 ↔ Task 4 | `src/mcp/server.ts` | Yes | Non-overlapping additive tool additions |
| Task 1-4 self-consistency | tests in `test/test-memory.ts` | Yes | All steps sequentially append checks to test-memory.ts |

Ruling: No plan conflicts detected. Pre-flight scan clean.

## Task Status
- [x] Task 1: Note-type classifier + schema column (commit 3fc4c03, review clean)
Ruling: Order `change` before `bugfix` in `RULES` — allows refactoring/renaming descriptions that explain rationale ('renamed X to fix Y') to correctly classify as `change` rather than `bugfix`, matching the plan's exact test suite assertion — Cost if wrong: none, change actions are explicitly flagged.
- [x] Task 2: Importance-weighted search ranking (commit a7aed63, review clean)
- [x] Task 3: `memory_important` MCP tool (commit cda3180, review clean)
- [x] Task 4: `memory_session_start` single-call bootstrap (commit 0e1d47c, review clean)
