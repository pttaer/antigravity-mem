# Layered Retrieval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a three-stage progressive-disclosure retrieval API (`search → timeline → get_observations`) to `antigravity-memory`, exposed as three new MCP tools alongside the existing 9, built entirely on the SQLite/FTS5 substrate that already exists.

**Architecture:** `MemoryDatabase` gets three new methods — `searchIndex` (cheap id+type+title index across sessions/notes/observations), `getTimeline` (neighboring observations around one anchor, reusing existing `getObservationsForSession`), `getObservationsByIds` (full-content batch fetch). `searchSessionsRanked`'s existing bm25+recency scoring formula is extracted into a shared private `scoreMatch` method so `searchIndex` reuses it instead of duplicating it. Three thin MCP tool wrappers in `src/mcp/server.ts` expose these, following the exact error-handling pattern every existing tool already uses.

**Tech Stack:** TypeScript, `better-sqlite3` (existing FTS5 virtual tables, no schema change), `@modelcontextprotocol/sdk` + `zod` (existing MCP tool pattern).

**Spec:** `docs/superpowers/specs/2026-09-16-layered-retrieval-design.md`

## Global Constraints

- **Additive only** — `memory_get_context`, `memory_list_sessions`, and all other 9 existing MCP tools stay exactly as they are (explicit user decision: add alongside, not replace).
- **No schema migration** — `sessions_fts`, `notes_fts`, `observations_fts` and their triggers already exist and are already maintained; this plan reads them, it does not alter them.
- **Reuse the exact existing scoring formula** — bm25 + recency decay, `halfLifeDays = 7`, `sourceWeight` 1.5 (session) / 1.2 (note) / 1.0 (observation), taken verbatim from `searchSessionsRanked` (`src/core/database.ts`, current lines 352-357) into a shared `scoreMatch` method — not reimplemented, not approximated.
- **No new test framework** — this repo's only test convention is a single `assert`-based script run via `ts-node` (`test/test-memory.ts`, `npm run test:unit`) plus a tools-registration smoke script (`test/test-mcp-stdio.ts`). New tests extend those the same way.
- **Truncation lengths are fixed at 150 characters** for `IndexEntry.snippet` — not left to implementer judgment.
- **MCP tool error-handling pattern is fixed**: `zod` param schema, `try { ... } catch (err: any) { console.error('[MCP] <tool_name> error:', err.message); return { content: [{ type: 'text' as const, text: \`Error: ${err.message}\` }], isError: true }; }` — matches every existing tool in `src/mcp/server.ts` verbatim.

---

### Task 1: `scoreMatch` extraction + `searchIndex` method

**Files:**
- Modify: `src/core/database.ts`
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `export interface IndexEntry { id: string; type: 'session' | 'note' | 'observation'; title: string; snippet: string; date: number; score: number; }`, `MemoryDatabase.searchIndex(projectPath: string | undefined, query: string, limit?: number): IndexEntry[]`, `private MemoryDatabase.scoreMatch(ftsRank: number | null, createdAt: number, sourceWeight: number): number`
- Consumes: existing `buildSearchQuery` (private, `src/core/database.ts` line 527), existing FTS5 tables `sessions_fts`/`notes_fts`/`observations_fts`

- [ ] **Step 1: Write the failing assertions**

Append to `test/test-memory.ts`, immediately before the `// 10. Close and cleanup` comment block:

```typescript
  // 13. searchIndex: returns the matching entity's own id, not its parent session
  const obsForIndex = db.saveObservation(session1.id, 'unique_index_probe_fn', { path: 'index-probe.ts' }, 'code');
  db.updateObservationResult(obsForIndex.id, 'unique_index_probe_fn result');
  db.markObservationCompressed(obsForIndex.id, 'Probed the index_probe module for structural issues', 40, 12);

  const noteForIndex = db.saveNote(
    session1.id,
    'unique_note_probe_prompt',
    'unique_note_probe_response describing the fix',
    undefined,
    'manual'
  );

  const obsIndexResults = db.searchIndex(projectPath, 'index_probe', 10);
  const obsMatch = obsIndexResults.find((e) => e.id === obsForIndex.id);
  assert(obsMatch, 'searchIndex should return an entry keyed by the observation\'s own id');
  assert.strictEqual(obsMatch!.type, 'observation');
  console.log('✓ searchIndex returns observation-typed entry with its own id:', obsMatch!.id);

  const noteIndexResults = db.searchIndex(projectPath, 'note_probe', 10);
  const noteMatch = noteIndexResults.find((e) => e.id === noteForIndex.id);
  assert(noteMatch, 'searchIndex should return an entry keyed by the note\'s own id');
  assert.strictEqual(noteMatch!.type, 'note');
  console.log('✓ searchIndex returns note-typed entry with its own id:', noteMatch!.id);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `TypeError: db.searchIndex is not a function`

- [ ] **Step 3: Extract `scoreMatch` from `searchSessionsRanked`**

In `src/core/database.ts`, inside `searchSessionsRanked` (current lines 303-374), replace the inline scoring block (current lines 352-357):

```typescript
      for (const match of allMatches) {
        const bm25 = match.fts_rank ? Math.abs(Number(match.fts_rank)) : 1.0;
        const ageMs = Math.max(0, now - match.created_at);
        const recencyWeight = Math.exp(-decayConstant * ageMs);
        const sourceWeight = match.match_source === 'session' ? 1.5 : (match.match_source === 'note' ? 1.2 : 1.0);
        const score = (1 + bm25) * recencyWeight * sourceWeight;
```

with:

```typescript
      for (const match of allMatches) {
        const sourceWeight = match.match_source === 'session' ? 1.5 : (match.match_source === 'note' ? 1.2 : 1.0);
        const score = this.scoreMatch(match.fts_rank, match.created_at, sourceWeight);
```

Then delete the now-unused `now`/`decayConstant` local declarations from `searchSessionsRanked` (current lines 348-350) since they move into `scoreMatch`, and add the extracted method right after `searchSessionsRanked` closes (after current line 374, before `searchNotes`):

```typescript
  /**
   * bm25 + exponential recency decay, halfLifeDays=7. Extracted from
   * searchSessionsRanked so searchIndex reuses the identical formula instead
   * of duplicating it.
   */
  private scoreMatch(ftsRank: number | null, createdAt: number, sourceWeight: number): number {
    const bm25 = ftsRank ? Math.abs(Number(ftsRank)) : 1.0;
    const halfLifeDays = 7;
    const decayConstant = Math.LN2 / (halfLifeDays * 86400000);
    const ageMs = Math.max(0, Date.now() - createdAt);
    const recencyWeight = Math.exp(-decayConstant * ageMs);
    return (1 + bm25) * recencyWeight * sourceWeight;
  }
```

- [ ] **Step 4: Run test to verify `searchSessionsRanked` behavior is unchanged**

Run: `npm run test:unit`
Expected: still FAIL only on `searchIndex is not a function` (the FTS5 session-search assertions from steps 8 still PASS, proving the `scoreMatch` extraction didn't change `searchSessionsRanked`'s output).

- [ ] **Step 5: Implement `IndexEntry` and `searchIndex`**

In `src/core/database.ts`, add the `IndexEntry` interface after `SearchResult` (current lines 62-65):

```typescript
export interface IndexEntry {
  id: string;
  type: 'session' | 'note' | 'observation';
  title: string;
  snippet: string;
  date: number;
  score: number;
}
```

Add `searchIndex` immediately after `searchSessionsRanked` (after the `scoreMatch` method added in Step 3):

```typescript
  searchIndex(projectPath: string | undefined, query: string, limit = 10): IndexEntry[] {
    const searchQuery = this.buildSearchQuery(query);
    if (!searchQuery) return [];

    const isAll = !projectPath || projectPath === 'all';
    const norm = isAll ? '' : projectPath!.replace(/\\/g, '/');
    const truncate = (text: string | undefined, max = 150): string => {
      if (!text) return '';
      return text.length > max ? text.slice(0, max) + '…' : text;
    };

    const sessionRows = this.searchSessions(projectPath, query, 1000);
    const sessionEntries: IndexEntry[] = sessionRows.map((s) => {
      let snippet = '';
      if (s.summary_json) {
        try {
          const parsed = JSON.parse(s.summary_json) as { filesChanged?: string[]; keyDecisions?: string[]; openItems?: string[] };
          const parts: string[] = [];
          if (parsed.filesChanged?.length) parts.push(`Files: ${parsed.filesChanged.join(', ')}`);
          if (parsed.keyDecisions?.length) parts.push(`Decisions: ${parsed.keyDecisions.join('; ')}`);
          if (parsed.openItems?.length) parts.push(`Open: ${parsed.openItems.join('; ')}`);
          snippet = truncate(parts.join(' | '));
        } catch { /* fall through to prose */ }
      }
      if (!snippet) snippet = truncate(s.summary);
      return {
        id: s.id,
        type: 'session',
        title: s.user_prompt || `Session ${new Date(s.created_at).toISOString().split('T')[0]}`,
        snippet,
        date: s.created_at,
        score: this.scoreMatch((s as any).rank, s.created_at, 1.5)
      };
    });

    const noteRows = isAll
      ? (this.db.prepare(`
          SELECT n.id, n.ai_response, n.annotation, n.timestamp, fts.rank as rank, n.session_id
          FROM notes_fts fts
          JOIN notes n ON n.id = fts.note_id
          JOIN sessions s ON s.id = n.session_id
          WHERE fts.notes_fts MATCH ?
        `).all(searchQuery) as any[])
      : (this.db.prepare(`
          SELECT n.id, n.ai_response, n.annotation, n.timestamp, fts.rank as rank, n.session_id
          FROM notes_fts fts
          JOIN notes n ON n.id = fts.note_id
          JOIN sessions s ON s.id = n.session_id
          WHERE fts.notes_fts MATCH ? AND (REPLACE(s.project_path, '\\', '/') = ? OR s.project_path = ?)
        `).all(searchQuery, norm, projectPath) as any[]);
    const noteEntries: IndexEntry[] = noteRows.map((n) => ({
      id: n.id,
      type: 'note',
      title: `Note in session ${n.session_id}`,
      snippet: truncate(n.ai_response || n.annotation),
      date: n.timestamp,
      score: this.scoreMatch(n.rank, n.timestamp, 1.2)
    }));

    const obsRows = isAll
      ? (this.db.prepare(`
          SELECT o.id, o.function_name, o.compressed_data, o.function_result, o.timestamp, fts.rank as rank
          FROM observations_fts fts
          JOIN observations o ON o.id = fts.observation_id
          JOIN sessions s ON s.id = o.session_id
          WHERE fts.observations_fts MATCH ?
        `).all(searchQuery) as any[])
      : (this.db.prepare(`
          SELECT o.id, o.function_name, o.compressed_data, o.function_result, o.timestamp, fts.rank as rank
          FROM observations_fts fts
          JOIN observations o ON o.id = fts.observation_id
          JOIN sessions s ON s.id = o.session_id
          WHERE fts.observations_fts MATCH ? AND (REPLACE(s.project_path, '\\', '/') = ? OR s.project_path = ?)
        `).all(searchQuery, norm, projectPath) as any[]);
    const obsEntries: IndexEntry[] = obsRows.map((o) => ({
      id: o.id,
      type: 'observation',
      title: o.function_name,
      snippet: truncate(o.compressed_data || o.function_result),
      date: o.timestamp,
      score: this.scoreMatch(o.rank, o.timestamp, 1.0)
    }));

    return [...sessionEntries, ...noteEntries, ...obsEntries]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS, including `✓ searchIndex returns observation-typed entry with its own id: obs_...` and `✓ searchIndex returns note-typed entry with its own id: note_...`.

- [ ] **Step 7: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add searchIndex with entity-level ids, extract scoreMatch"
```

---

### Task 2: `getObservationsByIds`

**Files:**
- Modify: `src/core/database.ts`
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `MemoryDatabase.getObservationsByIds(ids: string[]): Observation[]`
- Consumes (Task 1): none directly, but placed near `getObservation` (existing, line 194) for locality

- [ ] **Step 1: Write the failing assertion**

Append to `test/test-memory.ts`, after the Task 1 additions:

```typescript
  // 14. getObservationsByIds: batch fetch, unknown ids silently omitted
  const batchResults = db.getObservationsByIds([obsForIndex.id, 'obs_does_not_exist']);
  assert.strictEqual(batchResults.length, 1, 'unknown id should be silently omitted, not cause an error');
  assert.strictEqual(batchResults[0].id, obsForIndex.id);
  console.log('✓ getObservationsByIds returns only existing rows:', batchResults.length);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `TypeError: db.getObservationsByIds is not a function`

- [ ] **Step 3: Implement**

In `src/core/database.ts`, add immediately after `getObservationsForSession` (current lines 198-202):

```typescript
  getObservationsByIds(ids: string[]): Observation[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    return this.db.prepare(
      `SELECT * FROM observations WHERE id IN (${placeholders})`
    ).all(...ids) as Observation[];
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS, including `✓ getObservationsByIds returns only existing rows: 1`.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add getObservationsByIds batch fetch"
```

---

### Task 3: `getTimeline`

**Files:**
- Modify: `src/core/database.ts`
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes (existing): `MemoryDatabase.getObservation(observationId)` (line 194), `MemoryDatabase.getObservationsForSession(sessionId)` (line 198, already returns rows ordered by `timestamp ASC`)
- Produces: `MemoryDatabase.getTimeline(anchorObservationId: string, depthBefore?: number, depthAfter?: number): Observation[]`

- [ ] **Step 1: Write the failing assertions**

Append to `test/test-memory.ts`, after the Task 2 additions:

```typescript
  // 15. getTimeline: correct ordered window around a known anchor
  const timelineSession = db.createSession(projectPath, 'Timeline probe session');
  const timelineObsIds: string[] = [];
  for (let i = 0; i < 7; i++) {
    const o = db.saveObservation(timelineSession.id, `timeline_step_${i}`, { step: i });
    timelineObsIds.push(o.id);
  }
  // anchor is index 3 (0-based) of 7 — expect 2 before, 2 after, anchor included, 5 total
  const window = db.getTimeline(timelineObsIds[3], 2, 2);
  assert.strictEqual(window.length, 5, 'window should contain depthBefore + anchor + depthAfter');
  assert.strictEqual(window[0].id, timelineObsIds[1]);
  assert.strictEqual(window[2].id, timelineObsIds[3]);
  assert.strictEqual(window[4].id, timelineObsIds[5]);
  console.log('✓ getTimeline returns correctly ordered 5-item window around anchor');

  const missingWindow = db.getTimeline('obs_does_not_exist', 2, 2);
  assert.strictEqual(missingWindow.length, 0, 'unknown anchor should return empty array, not throw');
  console.log('✓ getTimeline returns empty array for unknown anchor');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `TypeError: db.getTimeline is not a function`

- [ ] **Step 3: Implement**

In `src/core/database.ts`, add immediately after the `getObservationsByIds` method added in Task 2:

```typescript
  getTimeline(anchorObservationId: string, depthBefore = 3, depthAfter = 3): Observation[] {
    const anchor = this.getObservation(anchorObservationId);
    if (!anchor) return [];

    const sessionObs = this.getObservationsForSession(anchor.session_id);
    const anchorIndex = sessionObs.findIndex((o) => o.id === anchorObservationId);
    if (anchorIndex === -1) return [];

    const start = Math.max(0, anchorIndex - depthBefore);
    const end = Math.min(sessionObs.length, anchorIndex + depthAfter + 1);
    return sessionObs.slice(start, end);
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS, including `✓ getTimeline returns correctly ordered 5-item window around anchor` and `✓ getTimeline returns empty array for unknown anchor`.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add getTimeline windowed observation lookup"
```

---

### Task 4: MCP tool wrappers

**Files:**
- Modify: `src/mcp/server.ts`
- Modify: `test/test-mcp-stdio.ts`

**Interfaces:**
- Consumes (Tasks 1-3): `db.searchIndex(projectPath, query, limit)`, `db.getTimeline(anchorId, depthBefore, depthAfter)`, `db.getObservationsByIds(ids)`
- Produces: MCP tools `memory_search_index`, `memory_timeline`, `memory_get_observations`, registered on the existing `server` instance

- [ ] **Step 1: Add the three tools**

In `src/mcp/server.ts`, add after the existing `memory_cleanup_sessions` tool (the last tool before `// ─── Start the server ─`):

```typescript
// ─── Tool: Layered retrieval — stage 1 (index) ───────────────────────────────

server.tool(
  'memory_search_index',
  'Step 1 of 3: cheap index search across sessions/notes/observations. Returns id+type+title+snippet only — no full content. Use memory_timeline(anchorId) for context around one result, or memory_get_observations(ids) for full content of specific observation ids.',
  {
    projectPath: z.string().optional().describe('Project path to scope the search, or omit/"all" to search everything'),
    query: z.string().describe('Search query'),
    limit: z.number().optional().default(10).describe('Maximum number of index entries to return')
  },
  async ({ projectPath, query, limit }) => {
    try {
      const results = db.searchIndex(projectPath, query, limit);
      if (results.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No matches found.' }] };
      }
      const lines = results.map((r) => `[${r.type}] ${r.id} — ${r.title}\n  ${r.snippet}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_search_index error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Layered retrieval — stage 2 (timeline) ────────────────────────────

server.tool(
  'memory_timeline',
  'Step 2 of 3: get the observations immediately before/after one observation id (from memory_search_index), in the order they happened.',
  {
    anchorId: z.string().describe('An observation id from a prior memory_search_index result'),
    depthBefore: z.number().optional().default(3).describe('How many observations before the anchor to include'),
    depthAfter: z.number().optional().default(3).describe('How many observations after the anchor to include')
  },
  async ({ anchorId, depthBefore, depthAfter }) => {
    try {
      const window = db.getTimeline(anchorId, depthBefore, depthAfter);
      if (window.length === 0) {
        return { content: [{ type: 'text' as const, text: `Observation not found: ${anchorId}` }], isError: true };
      }
      const lines = window.map((o) => `${o.id} [${o.function_name}] ${o.compressed_data || o.function_result || ''}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_timeline error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Layered retrieval — stage 3 (full content) ────────────────────────

server.tool(
  'memory_get_observations',
  'Step 3 of 3: fetch full content for specific observation ids (from memory_search_index or memory_timeline). Only request the ids you actually need — this returns full, unsummarized content.',
  {
    ids: z.array(z.string()).describe('Observation ids to fetch in full')
  },
  async ({ ids }) => {
    try {
      const results = db.getObservationsByIds(ids);
      if (results.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No observations found for the given ids.' }] };
      }
      const lines = results.map((o) => `${o.id} [${o.function_name}]\n${o.compressed_data || o.function_result || '(no content)'}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_get_observations error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: no TypeScript errors.

- [ ] **Step 3: Extend the tools-registration smoke test**

In `test/test-mcp-stdio.ts`, replace the `tools/list` logging block:

```typescript
      if (parsed.id === 2 && parsed.result?.tools) {
        console.log('Registered MCP tools:');
        parsed.result.tools.forEach((t: any) => console.log(`  - ${t.name}: ${t.description.slice(0, 60)}...`));
      }
```

with a version that also asserts the three new tools are present:

```typescript
      if (parsed.id === 2 && parsed.result?.tools) {
        console.log('Registered MCP tools:');
        const names: string[] = parsed.result.tools.map((t: any) => t.name);
        parsed.result.tools.forEach((t: any) => console.log(`  - ${t.name}: ${t.description.slice(0, 60)}...`));
        const required = ['memory_search_index', 'memory_timeline', 'memory_get_observations'];
        const missing = required.filter((n) => !names.includes(n));
        if (missing.length > 0) {
          console.error('MISSING TOOLS:', missing);
          process.exitCode = 1;
        } else {
          console.log('✓ All layered-retrieval tools registered');
        }
      }
```

- [ ] **Step 4: Run the smoke test**

Run: `MOCK_GEMINI=1 npx ts-node test/test-mcp-stdio.ts`
Expected: output lists all 12 tools (9 existing + 3 new) and prints `✓ All layered-retrieval tools registered`, exit code 0.

- [ ] **Step 5: Manual round-trip verification with real data**

Run: `MOCK_GEMINI=1 npm run test:unit` once more to leave the DB populated with the Task 1-3 test fixtures, then verify a real tool call end-to-end:

```bash
npm run build
node -e "
const { MemoryDatabase } = require('./dist/core/database.js');
const db = new MemoryDatabase(require('path').join(__dirname, 'test', 'test-memory.db'));
console.log(JSON.stringify(db.searchIndex(undefined, 'index_probe', 5), null, 2));
db.close();
"
```
Expected: JSON array containing the `unique_index_probe_fn` observation entry with `type: "observation"` and its own `obs_...` id (note: this reads the same DB file the unit test uses and cleans up after itself, so run `npm run test:unit` again afterward if you want a clean fixture state).

- [ ] **Step 6: Commit**

```bash
git add src/mcp/server.ts test/test-mcp-stdio.ts
git commit -m "feat: expose layered retrieval as memory_search_index/timeline/get_observations MCP tools"
```

---

## Self-Review

**Spec coverage:** `searchIndex` with entity-level ids (spec §1) → Task 1. `getObservationsByIds` (spec §1) → Task 2. `getTimeline` (spec §1) → Task 3. Three MCP tools with the spec's exact descriptions and error-handling shape (spec §2-3) → Task 4. Testing convention (spec §4) → assert-based additions to `test/test-memory.ts` in Tasks 1-3, tools-registration check in `test/test-mcp-stdio.ts` in Task 4. `scoreMatch` extraction reusing the exact existing formula (spec, Design §1) → Task 1 Step 3.

**Placeholder scan:** none — every step has literal code, exact insertion points, and expected command output.

**Type consistency:** `IndexEntry.type` values (`'session'|'note'|'observation'`) match the `match_source` string literals already used in `searchSessionsRanked` and reused in Task 1's `searchIndex`. `scoreMatch`'s signature (`ftsRank: number | null, createdAt: number, sourceWeight: number`) is used identically at all three call sites within `searchIndex` (session/note/observation) and at the one call site inside the modified `searchSessionsRanked`. `getTimeline`'s return type (`Observation[]`) matches `getObservationsForSession`'s existing return type, since it's built directly from that array.
