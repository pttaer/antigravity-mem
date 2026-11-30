# Layered Retrieval Design

## Purpose

`antigravity-memory` has one retrieval path today: `memory_get_context` (and the `PreInvocation` hook behind it) return a single formatted text block — recent sessions, ranked-search matches, and related notes, all at full content, capped at 4000 characters. There is no cheaper "just show me an index, let me pick what to expand" path, and no way to see what happened immediately around a specific past observation.

Claude-mem's verified, real (not guessed — read from its actual `src/servers/mcp-server.ts`) MCP tools expose exactly that missing shape: `search → timeline → get_observations`, a three-stage progressive-disclosure API. Stage 1 returns a cheap index (~50-100 tokens/result: id, type, title, score). Stage 2 expands one result's neighborhood in time. Stage 3 fetches full content only for the specific ids the caller decided it actually needs.

This spec adds that same three-stage shape to `antigravity-memory`, built on the SQLite/FTS5 substrate that already exists — no new dependency, no vector index, no server-side LLM session runtime (that part of claude-mem's design — `prime_corpus`/`query_corpus` — needs infrastructure this project does not have and is explicitly out of scope here).

## Scope

**In scope:** three new database methods, three new MCP tools, added alongside the existing 9 tools (not replacing `memory_get_context` or `memory_list_sessions` — user decision).

**Out of scope:** replacing or modifying `ContextManager.buildContext` or the `PreInvocation` hook's push-context path (untouched by this spec); the `smart_search`/`smart_outline`/`smart_unfold` tree-sitter code-search tools (redundant with `mcp__tree-sitter__*`/`mcp__codegraph__*` already available); `prime_corpus`/`query_corpus`/knowledge-agent family (needs a server-side LLM Q&A runtime this project doesn't have); skills (`mem-search`, etc. — separate sub-project, planned after this one, since skills would consume these tools).

## Current State (verified against `src/core/database.ts` as of this spec)

- `searchSessionsRanked(projectPath, query, limit)` (line 303) already runs three FTS sub-queries — against `sessions_fts`, `notes_fts`, `observations_fts` — and blends them with a bm25 + exponential-recency-decay score (lines 352-357: `halfLifeDays = 7`, `sourceWeight` 1.5/1.2/1.0 for session/note/observation matches). **But it always resolves every match back to its parent `Session` row** (`sessionScores` keyed by `match.id` where `match` is the joined session row) — the actual matching note or observation's own id is discarded. This is the one thing that has to change to make a real index tier possible: the index needs the id of the thing that matched, not just its parent session.
- `getObservationsForSession(sessionId)` (line 198) already returns all observations for a session ordered by `timestamp ASC` — reusable as-is for the timeline windowing.
- FTS5 virtual tables `sessions_fts`, `notes_fts`, `observations_fts` (lines 572-599) and their insert/update/delete triggers already exist and are already maintained — no schema migration needed for this spec.

## Design

### 1. Database layer (`src/core/database.ts`) — three new additive methods

**`searchIndex(projectPath: string | undefined, query: string, limit = 10): IndexEntry[]`**

```typescript
export interface IndexEntry {
  id: string;
  type: 'session' | 'note' | 'observation';
  title: string;
  snippet: string;
  date: number; // created_at / timestamp, epoch ms
  score: number;
}
```

Runs the same three FTS sub-queries `searchSessionsRanked` already runs, but selects the **matching row's own id** (`n.id` for notes, `o.id` for observations, `s.id` for sessions) instead of only the joined session's id, and does not collapse multiple matches into one session-level score — each matched row is its own `IndexEntry`. Scoring reuses the exact same bm25 + recency-decay formula already in `searchSessionsRanked` (lines 352-357) — extracted into a shared private method `private scoreMatch(ftsRank: number | null, createdAt: number, sourceWeight: number): number` so the formula exists in exactly one place, called by both `searchSessionsRanked` (unchanged behavior, existing callers keep working) and `searchIndex` (new).

Title/snippet construction per type:
- `session`: title = `user_prompt` or `Session ${date}`; snippet = compact structured summary (`Files:.../Decisions:.../Open:...` joined) if `summary_json` present, else `summary` truncated to 150 chars.
- `note`: title = `Note in session ${session_id}`; snippet = `ai_response` or `annotation`, truncated to 150 chars.
- `observation`: title = `function_name`; snippet = `compressed_data` or `function_result`, truncated to 150 chars.

**`getObservationsByIds(ids: string[]): Observation[]`**

```sql
SELECT * FROM observations WHERE id IN (...)
```
Batch fetch, full rows, unknown ids silently omitted (that's what `WHERE IN` already does — no special-casing needed).

**`getTimeline(anchorObservationId: string, depthBefore = 3, depthAfter = 3): Observation[]`**

Looks up the anchor observation's `session_id` (via `getObservation`), then calls the already-existing `getObservationsForSession(sessionId)`, finds the anchor's index in that array, and slices `[index - depthBefore, index + depthAfter + 1)`. No new SQL — session sizes are small enough (tens of observations, not thousands) that doing the windowing in JS on an already-fetched, already-ordered array is simpler and safer than a SQL window function, and reuses code that's already tested in production. If the anchor id doesn't exist, returns `[]`.

### 2. MCP tool layer (`src/mcp/server.ts`) — three new tools, existing 9 untouched

**`memory_search_index`** — params: `projectPath` (string, optional — `'all'`/omitted searches everything, matching the existing `searchSessionsRanked`/`getRecentSessions` convention already in this file), `query` (string, required), `limit` (number, optional, default 10). Calls `db.searchIndex`. Its description carries the workflow instructions directly (no separate `important_workflow`-style manual tool — YAGNI cut, since 3 tools is small enough to self-document): *"Step 1 of 3: cheap index search across sessions/notes/observations. Returns id+type+title+snippet only — no full content. Use memory_timeline(anchorId) for context around one result, or memory_get_observations(ids) for full content of specific observation ids."*

**`memory_timeline`** — params: `anchorId` (string, required — an observation id from a prior `memory_search_index` result), `depthBefore` (number, optional, default 3), `depthAfter` (number, optional, default 3). Calls `db.getTimeline`.

**`memory_get_observations`** — params: `ids` (array of strings, required). Calls `db.getObservationsByIds`.

All three follow the existing tool pattern in this file: `zod` schema, `try/catch` returning `{content:[{type:'text', text}], isError:true}` on failure, `console.error('[MCP] <tool_name> error:', ...)` on catch — matching every existing tool's error-handling shape exactly.

### 3. Error handling

- `memory_search_index` with no matches → `db.searchIndex` returns `[]` → tool returns `"No matches found."` (matching `memory_list_sessions`'s existing no-results text pattern).
- `memory_get_observations` with unknown/mixed ids → returns only the rows that exist; if the result is empty, tool returns `"No observations found for the given ids."`.
- `memory_timeline` with an anchor id that doesn't exist → `db.getTimeline` returns `[]` → tool returns `"Observation not found: <anchorId>"`.

### 4. Testing

Extends `test/test-memory.ts` the existing way (single `assert`-based script, no test framework — matches this project's established convention, not Jest/Mocha):
- `searchIndex` returns an entry with the correct `id` and `type: 'observation'` for a known observation-content match (not the parent session's id).
- `searchIndex` returns an entry with the correct `id` and `type: 'note'` for a known note-content match.
- `getObservationsByIds` returns exactly the requested rows, correctly omitting an unknown id mixed into the request.
- `getTimeline` returns the correct ordered window (`depthBefore` before, `depthAfter` after) around a known anchor observation within a session that has more observations than the window size.

## Self-Review

**Placeholder scan:** none — every method has a real signature, real SQL/JS, and a real call site.

**Internal consistency:** `IndexEntry.type` values (`'session'|'note'|'observation'`) match the `match_source` string literals already used in `searchSessionsRanked` (`'session'`, `'note'`, `'observation'`) — no renaming mismatch between old and new code paths. `scoreMatch`'s extracted formula is byte-identical to the inline formula at lines 352-357, so `searchSessionsRanked`'s existing behavior and test coverage (if any relies on its exact scoring) is unaffected.

**Scope check:** single, focused subsystem — three DB methods and three MCP tools, all additive, no existing tool or hook path modified. Fits one implementation plan.

**Ambiguity check:** "reuses the exact same formula" is made concrete by naming the extraction target (`scoreMatch`) and the exact lines it's extracted from. Truncation lengths (150 chars) are stated explicitly rather than left to the implementer's judgment.
