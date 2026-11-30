# Close Claude-Mem Smarts Gap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the three concrete retrieval gaps between AntigravityMem and claude-mem found by direct code comparison: no importance/type classification on notes, no importance-ranked retrieval tool, no single-call session bootstrap.

**Architecture:** Add a pure keyword-heuristic classifier (`src/core/classify.ts`) that tags each note with a type at save time, persist it in a new `notes.note_type` column, factor it into the existing BM25+recency `scoreMatch` weighting, and expose two new MCP tools (`memory_important`, `memory_session_start`) that consume the richer data. No new tables, no embedding infra, no new dependencies.

**Tech Stack:** TypeScript, better-sqlite3, existing project conventions (assert-based script tests run via ts-node, no test framework).

**Spec:** N/A — derived directly from a code-level comparison against `claude-mem`'s MCP surface (`important_workflow`, `session_start_context`) done in conversation; no separate spec doc exists.

## Global Constraints

- No new npm dependencies — everything is pure TypeScript + existing better-sqlite3.
- No LLM call added to the hot save path — classification must be a synchronous, deterministic, local keyword heuristic, not a Gemini call (avoids added latency/cost on every note save).
- Follow existing schema-migration pattern: `ALTER TABLE ... ADD COLUMN` guarded by a `PRAGMA table_info` check (see `migrateSummaryJsonColumn` in `src/core/database.ts:732`), so existing `memory.db` files upgrade in place without data loss.
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`. Do not introduce a test framework.
- Explicitly out of scope (deferred, do not build): semantic/embedding corpus search (`build_corpus`/`prime_corpus`/`query_corpus` in claude-mem) — real gap, but requires embedding infra disproportionate to this plan. Revisit only if keyword FTS search is measurably missing relevant results.

---

### Task 1: Note-type classifier + schema column

**Files:**
- Create: `src/core/classify.ts`
- Modify: `src/core/database.ts` (Note interface, `saveNote`, schema, new migration method)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `export type NoteType = 'decision' | 'bugfix' | 'security' | 'discovery' | 'change' | 'note';`
- Produces: `export function classifyNoteType(annotation?: string, aiResponse?: string): NoteType` (pure function, `src/core/classify.ts`)
- Produces: `Note.note_type: NoteType` field (extends existing `Note` interface in `src/core/database.ts:47`)
- Produces: `MemoryDatabase.saveNote(...)` now also persists `note_type` (same signature, no breaking change — callers unaffected)

- [ ] **Step 1: Write the failing test for the classifier**

Add to `test/test-memory.ts`, right after the existing imports (after line 7), a new import:

```typescript
import { classifyNoteType } from '../src/core/classify';
```

Then add this block inside `runTests()`, right before the final `console.log('--- All tests passed ---')` line (find it by reading the end of the file first — append immediately before it):

```typescript
  // Classifier: keyword heuristic, no LLM call
  assert.strictEqual(classifyNoteType('Decided to use RS256 over HS256 for security', undefined), 'security');
  assert.strictEqual(classifyNoteType('Fixed the off-by-one bug in pagination', undefined), 'bugfix');
  assert.strictEqual(classifyNoteType(undefined, 'Chose Postgres over SQLite for this table'), 'decision');
  assert.strictEqual(classifyNoteType(undefined, 'Discovered the daemon was never restarted'), 'discovery');
  assert.strictEqual(classifyNoteType(undefined, 'Renamed the export to fix the import'), 'change');
  assert.strictEqual(classifyNoteType(undefined, undefined), 'note');
  console.log('✓ classifyNoteType: keyword heuristic covers all NoteType values');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `Cannot find module '../src/core/classify'`

- [ ] **Step 3: Write minimal implementation**

Create `src/core/classify.ts`:

```typescript
export type NoteType = 'decision' | 'bugfix' | 'security' | 'discovery' | 'change' | 'note';

const RULES: Array<{ type: NoteType; keywords: string[] }> = [
  { type: 'security', keywords: ['security', 'vulnerab', 'auth', 'token', 'encrypt', 'cve'] },
  { type: 'bugfix', keywords: ['fix', 'bug', 'broke', 'broken', 'crash', 'error'] },
  { type: 'decision', keywords: ['decided', 'chose', 'chose to', 'trade-off', 'tradeoff', 'went with', 'picked'] },
  { type: 'discovery', keywords: ['discovered', 'found that', 'turns out', 'root cause', 'realized'] },
  { type: 'change', keywords: ['renamed', 'refactor', 'moved', 'updated', 'changed'] }
];

/**
 * Deterministic keyword heuristic — no LLM call on the note-save hot path.
 * First matching rule wins; falls back to 'note' if nothing matches.
 */
export function classifyNoteType(annotation?: string, aiResponse?: string): NoteType {
  const text = `${annotation || ''} ${aiResponse || ''}`.toLowerCase();
  if (!text.trim()) return 'note';
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => text.includes(kw))) {
      return rule.type;
    }
  }
  return 'note';
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ classifyNoteType: keyword heuristic covers all NoteType values`

- [ ] **Step 5: Commit**

```bash
git add src/core/classify.ts test/test-memory.ts
git commit -m "feat: add deterministic note-type classifier"
```

- [ ] **Step 6: Write the failing test for schema + saveNote persistence**

Add to `test/test-memory.ts`, immediately after the classifier assertions from Step 1:

```typescript
  // note_type persists through saveNote and getNotesForSession
  const classifiedNote = db.saveNote(
    session1.id,
    undefined,
    undefined,
    'Fixed the pagination bug in the notes list'
  );
  assert.strictEqual(classifiedNote.note_type, 'bugfix', 'saveNote must classify and persist note_type');
  const reloaded = db.getNotesForSession(session1.id).find((n) => n.id === classifiedNote.id);
  assert.strictEqual(reloaded?.note_type, 'bugfix', 'note_type must round-trip from DB');
  console.log('✓ saveNote persists classified note_type, round-trips from DB');
```

- [ ] **Step 7: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `note_type` is `undefined` (property doesn't exist on `Note` yet, column doesn't exist)

- [ ] **Step 8: Write minimal implementation**

In `src/core/database.ts`, update the `Note` interface (currently at line 47-55):

```typescript
export interface Note {
  id: string;
  session_id: string;
  user_prompt?: string;
  ai_response?: string;
  annotation?: string;
  source: NoteSource;
  timestamp: number;
  note_type: NoteType;
}
```

Add the import at the top of `src/core/database.ts` (after existing imports, e.g. after line 5):

```typescript
import { classifyNoteType, NoteType } from './classify';
```

Re-export `NoteType` so callers don't need to import from two places — add next to the other `export type` lines (near line 45):

```typescript
export type { NoteType };
```

Replace the `saveNote` method body (currently `src/core/database.ts:251-275`):

```typescript
  saveNote(
    sessionId: string,
    userPrompt?: string,
    aiResponse?: string,
    annotation?: string,
    source: NoteSource = 'manual'
  ): Note {
    const note: Note = {
      id: `note_${randomUUID()}`,
      session_id: sessionId,
      user_prompt: userPrompt,
      ai_response: aiResponse,
      annotation,
      source,
      timestamp: Date.now(),
      note_type: classifyNoteType(annotation, aiResponse)
    };

    this.db.prepare(`
      INSERT INTO notes (id, session_id, user_prompt, ai_response, annotation, source, timestamp, note_type)
      VALUES (@id, @session_id, @user_prompt, @ai_response, @annotation, @source, @timestamp, @note_type)
    `).run(note);

    console.error('[DB] Saved note', { noteId: note.id, sessionId, source, noteType: note.note_type });
    return note;
  }
```

Add the column to the `CREATE TABLE notes` block in `ensureSchema()` (currently `src/core/database.ts:671-679`):

```typescript
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        user_prompt TEXT,
        ai_response TEXT,
        annotation TEXT,
        source TEXT DEFAULT 'manual',
        timestamp INTEGER NOT NULL,
        note_type TEXT DEFAULT 'note'
      );
```

Add a migration for existing databases — new method right after `migrateSummaryJsonColumn` (`src/core/database.ts:732-737`):

```typescript
  private migrateNoteTypeColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(notes)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'note_type')) {
      this.db.exec(`ALTER TABLE notes ADD COLUMN note_type TEXT DEFAULT 'note'`);
    }
  }
```

Call it alongside the existing migration call (`src/core/database.ts:729`):

```typescript
    this.db.exec(schema);
    this.migrateSummaryJsonColumn();
    this.migrateNoteTypeColumn();
```

- [ ] **Step 9: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ saveNote persists classified note_type, round-trips from DB`

- [ ] **Step 10: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: persist classified note_type on save with backward-compatible migration"
```

---

### Task 2: Importance-weighted search ranking

**Files:**
- Modify: `src/core/database.ts` (`searchIndex` note-scoring block)
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `NoteType` from Task 1, `Note.note_type` field, existing `scoreMatch(ftsRank, createdAt, sourceWeight)` private method (`src/core/database.ts:391`)
- Produces: no new public interface — `searchIndex()` return values (`IndexEntry[]`) now rank high-signal note types above generic ones for the same query relevance and age.

- [ ] **Step 1: Write the failing test**

Add to `test/test-memory.ts`, right after the Task 1 assertions:

```typescript
  // Importance-weighted ranking: a 'bugfix' note must outrank a same-age
  // 'note'-type note that matches the query equally well.
  const rankSession = db.createSession(projectPath, 'ranking test session');
  db.saveNote(rankSession.id, undefined, undefined, 'General note mentioning widget');
  db.saveNote(rankSession.id, undefined, undefined, 'Fixed the widget crash bug');
  const rankResults = db.searchIndex(projectPath, 'widget', 10);
  const bugfixResult = rankResults.find((r) => r.snippet.includes('crash'));
  const genericResult = rankResults.find((r) => r.snippet.includes('General'));
  assert.ok(bugfixResult && genericResult, 'both notes must appear in search results');
  assert.ok(bugfixResult.score > genericResult.score, 'bugfix note must outrank generic note of same age/relevance');
  console.log('✓ searchIndex ranks bugfix/decision/security notes above generic notes');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — both notes score equally (flat `1.2` sourceWeight regardless of type)

- [ ] **Step 3: Write minimal implementation**

In `src/core/database.ts`, add a weight lookup table right above `scoreMatch` (before line 391):

```typescript
  private static readonly NOTE_TYPE_WEIGHT: Record<string, number> = {
    security: 2.0,
    bugfix: 1.8,
    decision: 1.8,
    discovery: 1.4,
    change: 1.2,
    note: 1.0
  };
```

Update the `noteRows` SQL query in `searchIndex` (`src/core/database.ts:438-444`) to select `note_type`:

```typescript
    const noteRows = (this.db.prepare(`
      SELECT n.id, n.ai_response, n.annotation, n.timestamp, n.note_type, fts.rank as rank, n.session_id
      FROM notes_fts fts
      JOIN notes n ON n.id = fts.note_id
      JOIN sessions s ON s.id = n.session_id
      WHERE fts.notes_fts MATCH ? ${filterClause}
    `).all(...filterParams) as any[]);
```

Update the `noteEntries` mapping (`src/core/database.ts:445-452`) to use the weight table instead of the flat `1.2`:

```typescript
    const noteEntries: IndexEntry[] = noteRows.map((n) => {
      const typeWeight = MemoryDatabase.NOTE_TYPE_WEIGHT[n.note_type] ?? 1.0;
      return {
        id: n.id,
        type: 'note',
        title: `Note in session ${n.session_id}`,
        snippet: truncate(n.ai_response || n.annotation),
        date: n.timestamp,
        score: this.scoreMatch(n.rank, n.timestamp, 1.2 * typeWeight)
      };
    });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ searchIndex ranks bugfix/decision/security notes above generic notes`

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: weight search ranking by classified note importance"
```

---

### Task 3: `memory_important` MCP tool

**Files:**
- Modify: `src/core/database.ts` (new `getImportantNotes` method)
- Modify: `src/mcp/server.ts` (new tool registration)
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `NoteType`, `NOTE_TYPE_WEIGHT` weighting concept from Task 2, `NoteWithSession` interface (`src/core/database.ts:57-60`)
- Produces: `MemoryDatabase.getImportantNotes(projectPath: string, limit?: number): NoteWithSession[]` — returns notes whose `note_type` is one of `'decision' | 'bugfix' | 'security'`, newest first.
- Produces: MCP tool `memory_important` (mirrors claude-mem's `important_workflow`) — no other tool depends on it.

- [ ] **Step 1: Write the failing test**

Add to `test/test-memory.ts`, right after the Task 2 assertions:

```typescript
  // getImportantNotes: only high-signal types, newest first
  const importantSession = db.createSession(projectPath, 'important test session');
  db.saveNote(importantSession.id, undefined, undefined, 'Just a general observation about styling');
  db.saveNote(importantSession.id, undefined, undefined, 'Decided to use feature flags for rollout');
  db.saveNote(importantSession.id, undefined, undefined, 'Fixed a critical auth bypass bug');
  const important = db.getImportantNotes(projectPath, 10);
  assert.ok(important.every((n) => ['decision', 'bugfix', 'security'].includes(n.note_type)), 'must exclude generic/discovery/change notes');
  assert.ok(important.some((n) => n.annotation?.includes('auth bypass')), 'must include the bugfix note');
  assert.ok(important.some((n) => n.annotation?.includes('feature flags')), 'must include the decision note');
  assert.ok(!important.some((n) => n.annotation?.includes('styling')), 'must exclude the generic note');
  console.log('✓ getImportantNotes returns only decision/bugfix/security notes');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getImportantNotes is not a function`

- [ ] **Step 3: Write minimal implementation**

Add to `src/core/database.ts`, right after `getNotesForSession` (`src/core/database.ts:277-281`):

```typescript
  getImportantNotes(projectPath: string, limit = 20): NoteWithSession[] {
    const norm = projectPath.replace(/\\/g, '/');
    return this.db.prepare(`
      SELECT n.*, s.created_at as session_created_at, s.user_prompt as session_user_prompt
      FROM notes n
      JOIN sessions s ON s.id = n.session_id
      WHERE n.note_type IN ('decision', 'bugfix', 'security')
        AND (REPLACE(s.project_path, '\\', '/') = ? OR s.project_path = ?)
      ORDER BY n.timestamp DESC
      LIMIT ?
    `).all(norm, projectPath, limit) as NoteWithSession[];
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ getImportantNotes returns only decision/bugfix/security notes`

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add getImportantNotes for high-signal note retrieval"
```

- [ ] **Step 6: Register the MCP tool**

Add to `src/mcp/server.ts`, right after the `memory_search_index` tool block (after line 325, before the `memory_timeline` section comment):

```typescript
// ─── Tool: Important workflow — high-signal notes only ──────────────────────

server.tool(
  'memory_important',
  'Return only high-signal notes (decisions, bug fixes, security) for a project, newest first — skips generic discoveries/changes. Use this instead of memory_search_index when you want the handful of things that actually mattered, not everything.',
  {
    projectPath: z.string().describe('Absolute path to the project directory'),
    limit: z.number().optional().default(20).describe('Maximum number of notes to return')
  },
  async ({ projectPath, limit }) => {
    try {
      const notes = db.getImportantNotes(projectPath, limit);
      if (notes.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No high-signal notes found for this project.' }] };
      }
      const lines = notes.map((n) => `[${n.note_type}] ${new Date(n.timestamp).toISOString()} — ${n.annotation || n.ai_response}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_important error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);
```

This has no automated test (it's a thin MCP wrapper over the already-tested `getImportantNotes`) — verify manually per the Manual Verification section at the end of this plan.

- [ ] **Step 7: Build and manually smoke-test**

Run: `npm run build`
Expected: compiles with no TypeScript errors.

- [ ] **Step 8: Commit**

```bash
git add src/mcp/server.ts
git commit -m "feat: expose memory_important MCP tool"
```

---

### Task 4: `memory_session_start` single-call bootstrap

**Files:**
- Modify: `src/mcp/server.ts` (new tool registration)
- Test: manual only (thin wrapper over already-tested `db.getActiveSession`/`createSession`/`contextBuilder.buildContext`)

**Interfaces:**
- Consumes: `db.getActiveSession(projectPath)`, `db.createSession(projectPath, userPrompt)`, `db.closeStaleActiveSessions(projectPath)`, `MemoryDatabase.STALE_SESSION_MS` (all existing, used identically to `memory_get_or_start_session` at `src/mcp/server.ts:45-77`), `contextBuilder.buildContext({ projectPath, currentPrompt })` (existing, used identically to `memory_get_context` at `src/mcp/server.ts:110-129`)
- Produces: MCP tool `memory_session_start` (mirrors claude-mem's `session_start_context`) — additive only, does not replace or modify `memory_get_or_start_session`/`memory_get_context`, both stay available.

This task has no unit test because it introduces no new logic — it's a single MCP tool that calls two already-tested code paths and concatenates their output. Testing it would mean re-testing `getActiveSession`/`createSession`/`buildContext`, which Task 1-3's tests and the existing suite already cover.

- [ ] **Step 1: Register the combined tool**

Add to `src/mcp/server.ts`, right after the `memory_get_context` tool block (after line 129, before the `memory_end_session` section comment):

```typescript
// ─── Tool: Session start — one-call bootstrap (session + context) ───────────

server.tool(
  'memory_session_start',
  'One-call session bootstrap: gets or starts the active session AND loads historical context for a project, in a single round trip. Prefer this over calling memory_get_or_start_session + memory_get_context separately at the start of a conversation.',
  {
    projectPath: z.string().describe('Absolute path to the project directory'),
    userPrompt: z.string().optional().describe('The current user prompt — used both to start a new session if needed, and to find relevant past context')
  },
  async ({ projectPath, userPrompt }) => {
    try {
      let sessionLine: string;
      const existing = db.getActiveSession(projectPath);
      if (existing) {
        const isStale = Date.now() - existing.created_at > MemoryDatabase.STALE_SESSION_MS;
        if (isStale) {
          db.closeStaleActiveSessions(projectPath);
          const session = db.createSession(projectPath, userPrompt);
          sessionLine = `Previous session was stale (>24h old) — auto-closed. New session started: ${session.id}`;
        } else {
          sessionLine = `Active session found: ${existing.id}`;
        }
      } else {
        const session = db.createSession(projectPath, userPrompt);
        sessionLine = `No active session found. Started new session: ${session.id}`;
      }

      const ctx = contextBuilder.buildContext({ projectPath, currentPrompt: userPrompt || '' });
      return { content: [{ type: 'text' as const, text: `${sessionLine}\n\n${ctx}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_session_start error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: compiles with no TypeScript errors.

- [ ] **Step 3: Commit**

```bash
git add src/mcp/server.ts
git commit -m "feat: expose memory_session_start single-call bootstrap tool"
```

---

## Manual Verification (state, don't loop on self-written tests)

After all 4 tasks are committed and `npm run build` succeeds, restart the MCP server (or fully restart Antigravity IDE so it respawns `dist/mcp/server.js`) and confirm by hand:

1. Call `memory_important` for a real project path with existing notes — confirm it returns only decision/bugfix/security-tagged notes, or the "no high-signal notes" message if none exist yet (expected for old data saved before Task 1, since `note_type` defaults to `'note'` on migration).
2. Save a new note with an obvious bugfix-sounding annotation (e.g. "Fixed the crash in X") — confirm a subsequent `memory_important` call surfaces it.
3. Call `memory_session_start` for a project — confirm the response contains both a session line (`Active session found: ...` or `Started new session: ...`) and the historical context block, in one call.
4. Confirm `memory_get_or_start_session` and `memory_get_context` still work unchanged (no regression from Task 4's additive tool).

State the root cause / what changed for each task when reporting back, per this project's own convention (see `CLAUDE.md` "Goal-Driven Execution") — let the user confirm on their own running instance rather than trusting the script output alone.
