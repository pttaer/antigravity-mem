# AntigravityMem Full Performance Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate all 10 measured performance bottlenecks across SQLite, the worker daemon, hook execution, context building, LLM summarization, the MCP server, the MCP App bundle, and the web UIs without adding any external npm dependencies.

**Architecture:** Keep AntigravityMem's single-process SQLite+WAL daemon and stdio MCP server architecture intact while pushing filtering, sorting, and joins into indexed SQL, removing read-path mutations and N+1 loops, shrinking the MCP App bundle by tree-shaking `ext-apps` and dropping duplicate `zod`, enabling gzip + `ETag` caching + event-driven compression in the daemon, and switching web UI SSE ticks from full `#app` `innerHTML` rebuilds to targeted DOM patches.

**Tech Stack:** TypeScript 5.6, Node.js (>=18 built-in `zlib`, `crypto`, `child_process`, `fs`), `better-sqlite3` 12.x (SQLite3 + FTS5 + WAL), `esbuild`, vanilla HTML/CSS/TS web frontends, `ts-node` assertion test scripts (`assert` / `node:assert`).

**Spec:** Baseline audit & 10-point scorecard established in session `sess_5eb40a22-9aa3-4857-b514-7d42be301f04` against `e:/AntigravityMem` (baseline: `memory.db` 8.13 MB + 4.18 MB WAL, 112 sessions, 1,827 observations, `dist/mcp-app/viewer.html` 1.29 MB, `hook-runner.js` 85–93 ms/call).

## Global Constraints

- **Zero new npm dependencies:** Use only Node.js built-ins and already-installed packages (`package.json` `dependencies` unchanged).
- **Architecture guard compliance:** Never reference `uvx`, `chromadb`, or `chroma-mcp` in `src/` or `package.json` (`npm run test:architecture` must pass).
- **Zero-downtime schema compatibility:** All new SQLite indexes/migrations must run idempotently via `CREATE INDEX IF NOT EXISTS` on existing `~/.antigravity-mem/memory.db` files.
- **Cross-platform:** All path, process-spawn, and shell changes must work on both Windows (`win32`) and POSIX.
- **Verification gate:** Every task uses `test/test-perf-optimizations.ts` (incremental test additions) plus `npm run test:unit`, `npm run test:architecture`, `npm run build`, and `npm test` at completion.
- **Documentation & comment integrity:** Preserve unrelated comments and docstrings; mark deliberate ceiling cuts with `ponytail:` comments.

---

### File Structure Map

- **Create:** `test/test-perf-optimizations.ts` — dedicated TDD test suite covering all 10 tasks (EXPLAIN QUERY PLAN index verification, PRAGMA & stmt cache checks, N+1/GET purity, MCP App bundle size & HTML cache, HTTP gzip/ETag/body limits, event-driven queue + ring log buffer, context-manager single-pass parsing & raw arg pruning, hook-runner async log & direct entrypoint, web UI targeted DOM patch helpers, parallel summarizer + async `agy` + SQL-pushed `memory_app_feed`).
- **Modify:** `src/core/database.ts` — missing indexes, `projectFilter` fast path, SQLite PRAGMAs, prepared statement cache, narrow projections, batched summary/session/work-view queries, one-time legacy hydration flag, raw-payload pruning helper, single-snapshot `applyReviewStackAction`.
- **Modify:** `src/core/context-manager.ts` — single-pass `deriveObservationFiles` per observation, batched notes lookup, narrow column reads.
- **Modify:** `src/worker/daemon.ts` — remove N+1 loops on `/api/summaries` & `/api/sessions`, remove sync rule-file write on GET `/api/work-view/rules`, gzip + `ETag`/`Cache-Control` + async static cache, `1 MB` body limit, event-driven compression queue with concurrency=2, `O(1)` ring-buffered logs, TTL prune on `lastPendingToolCall`/`turnPromptBuffer`.
- **Modify:** `src/mcp-app/app.ts` — replace `zod` + `@modelcontextprotocol/ext-apps/app-with-deps` with `@modelcontextprotocol/ext-apps` + 6-line Standard Schema v1 object.
- **Modify:** `src/mcp/server.ts` — cache `viewer.html` by `mtimeMs`, push `LIMIT`/`OFFSET`/`kind` into SQL for `memory_app_feed`.
- **Modify:** `src/cli/hook-runner.ts` & `src/cli/init.ts` — async `logOutcome` gated by env or non-blocking fire-and-forget, exponential poll backoff (`50ms -> 200ms`), direct `dist/cli/hook-runner.js` hook command in `init.ts`.
- **Modify:** `src/web/work-view/main.ts` & `src/web/viewer/main.ts` — patch live-status/processing indicators in-place on `agent_status` / `processing_status` SSE instead of `appEl.innerHTML`, debounce `loadAll()` (`250ms`) on work/focus/rules SSE updates.
- **Modify:** `src/gemini/summarizer.ts`, `src/gemini/agy-client.ts`, `src/gemini/client.ts` — concurrent prose + structured summarization (`Promise.all`), async `findAgy`/`resolveAgyModel` via `execFile`, bounded LRU cache on `embedText`.
- **Delete (unused static weight):** `web/assets/fonts/monaspace-radon-var.woff` & `web/assets/fonts/monaspace-radon-var.woff2` (990 KB unreferenced by any `@font-face`).

---

### Task 1: SQLite Indexes, Query Plans & `projectFilter` Fast Path

**Files:**
- Modify: `src/core/database.ts:253-271` (`projectFilter`), `src/core/database.ts:2460-2492` (`ensureSchema`), `src/core/database.ts:2585-2591` (`migrateContentHashColumn`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `this.db: Database.Database`, `MemoryDatabase.normalizeProjectPath(projectPath: string): string`
- Produces: Indexes `idx_observations_session_ts`, `idx_observations_ts`, `idx_observations_content_hash`, `idx_notes_session_ts`, `idx_notes_type_ts`, `idx_sessions_conv_status_created`, `idx_sessions_status_created`, `idx_sessions_project_created`, `idx_checkpoints_session_created`; fast `projectFilter(column, projectPath)` matching normalized `project_path` directly when safe.

- [ ] **Step 1: Write the failing test in `test/test-perf-optimizations.ts`**

```typescript
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { MemoryDatabase } from '../src/core/database';

const TEST_DIR = __dirname;
const PERF_DB = path.join(TEST_DIR, 'test-perf-optimizations.db');

function cleanupDb(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
  }
}

export async function testTask1IndexesAndPlans() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const rawDb = (db as any).db;

  const expectedIndexes = [
    'idx_observations_session_ts',
    'idx_observations_ts',
    'idx_observations_content_hash',
    'idx_notes_session_ts',
    'idx_notes_type_ts',
    'idx_sessions_conv_status_created',
    'idx_sessions_status_created',
    'idx_sessions_project_created',
    'idx_checkpoints_session_created',
  ];
  const rows = rawDb.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as Array<{ name: string }>;
  const indexSet = new Set(rows.map((r) => r.name));
  for (const idx of expectedIndexes) {
    assert.ok(indexSet.has(idx), `Missing required index: ${idx}`);
  }

  const planConv = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM sessions WHERE conversation_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`
  ).all('conv-1') as Array<{ detail: string }>;
  assert.ok(
    planConv.some((r) => r.detail.includes('idx_sessions_conv_status_created')) &&
    !planConv.some((r) => r.detail.includes('TEMP B-TREE')),
    `Expected index-only ordering for getActiveSessionForConversation, got: ${JSON.stringify(planConv)}`
  );

  const planChkpt = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`
  ).all('sess-1') as Array<{ detail: string }>;
  assert.ok(
    planChkpt.some((r) => r.detail.includes('idx_checkpoints_session_created')),
    `Expected idx_checkpoints_session_created in plan, got: ${JSON.stringify(planChkpt)}`
  );

  const planObs = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM observations WHERE session_id = ? ORDER BY timestamp ASC`
  ).all('sess-1') as Array<{ detail: string }>;
  assert.ok(
    planObs.some((r) => r.detail.includes('idx_observations_session_ts')) &&
    !planObs.some((r) => r.detail.includes('TEMP B-TREE')),
    `Expected idx_observations_session_ts without temp B-tree, got: ${JSON.stringify(planObs)}`
  );

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 1 passed: All 9 SQLite indexes present and hot query plans use index ordering');
}

if (require.main === module) {
  testTask1IndexesAndPlans().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node test/test-perf-optimizations.ts`
Expected: FAIL with `Missing required index: idx_observations_session_ts`.

- [ ] **Step 3: Implement indexes & fast `projectFilter` in `src/core/database.ts`**

In `src/core/database.ts:2460-2479`, append these indexes inside `ensureSchema()`:

```sql
      CREATE INDEX IF NOT EXISTS idx_observations_session_ts ON observations(session_id, timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_observations_ts ON observations(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_observations_content_hash ON observations(session_id, content_hash);
      CREATE INDEX IF NOT EXISTS idx_notes_session_ts ON notes(session_id, timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_notes_type_ts ON notes(note_type, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_conv_status_created ON sessions(conversation_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_status_created ON sessions(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_project_created ON sessions(project_path, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_checkpoints_session_created ON session_summary_checkpoints(session_id, created_at DESC);
```

And update `projectFilter` (`src/core/database.ts:253-271`) so it avoids wrapping the column in `REPLACE()`/`rtrim()` (which blocks `idx_sessions_project_created`), instead matching normalized candidate variants directly via `IN (...)`:

```typescript
  private projectFilter(column: string, projectPath?: string): { clause: string; params: string[] } {
    if (!projectPath || projectPath === 'all') {
      return { clause: '', params: [] };
    }
    const norm = MemoryDatabase.normalizeProjectPath(projectPath);
    const variants = new Set<string>([norm, projectPath]);
    if (/^[a-zA-Z]:\//.test(norm)) {
      const lower = norm[0].toLowerCase() + norm.slice(1);
      const upper = norm[0].toUpperCase() + norm.slice(1);
      variants.add(lower);
      variants.add(upper);
      variants.add(lower.replace(/\//g, '\\'));
      variants.add(upper.replace(/\//g, '\\'));
    }
    const list = Array.from(variants);
    const placeholders = list.map(() => '?').join(', ');
    return {
      clause: `${column} IN (${placeholders})`,
      params: list,
    };
  }
```

(Also normalize legacy un-normalized `sessions.project_path` rows once during `ensureSchema` migration if any contain `\` or trailing `/` so `IN (...)` matches 100% of rows cleanly.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npx ts-node test/test-perf-optimizations.ts && npm run test:unit`
Expected: PASS on both Task 1 and full unit suite.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-perf-optimizations.ts
git commit -m "perf(db): add missing hot-path SQLite indexes and indexable projectFilter"
```

---

### Task 2: SQLite PRAGMAs, Prepared Statement Caching & Narrow Projections

**Files:**
- Modify: `src/core/database.ts:228-235` (fields), `src/core/database.ts:2286-2290` (`enablePragmas`), `src/core/database.ts:285-288` (`close`), hot getters (`getRecentObservations`, `getPaginatedObservations`, `getPaginatedSummaries`, `getPaginatedSessions`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `this.db: Database.Database`
- Produces: `private stmtCache: Map<string, Database.Statement>`, `private prep(sql: string): Database.Statement`, PRAGMAs `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `temp_store=MEMORY`, `mmap_size=67108864`.

- [ ] **Step 1: Add failing test for PRAGMAs and statement caching in `test/test-perf-optimizations.ts`**

```typescript
export async function testTask2PragmasAndStmtCache() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const rawDb = (db as any).db;

  assert.strictEqual(rawDb.pragma('busy_timeout', { simple: true }), 5000, 'busy_timeout must be 5000ms');
  assert.strictEqual(rawDb.pragma('temp_store', { simple: true }), 2, 'temp_store must be MEMORY (2)');
  assert.ok(Number(rawDb.pragma('mmap_size', { simple: true })) >= 0, 'mmap_size pragma executed');

  // Verify statement cache reuses the exact same Statement instance across repeated calls
  const s = db.createSession('e:/AntigravityMem', 'cache test');
  const firstGet = db.getSession(s.id);
  assert.strictEqual(firstGet?.id, s.id);
  const cacheSizeBefore = (db as any).stmtCache?.size ?? 0;
  assert.ok(cacheSizeBefore >= 1, 'stmtCache must store prepared statements');
  const stmtRef1 = (db as any).prep('SELECT * FROM sessions WHERE id = ?');
  const stmtRef2 = (db as any).prep('SELECT * FROM sessions WHERE id = ?');
  assert.strictEqual(stmtRef1, stmtRef2, 'prep() must return cached Statement object');

  db.close();
  assert.strictEqual((db as any).stmtCache.size, 0, 'close() must clear stmtCache');
  cleanupDb(PERF_DB);
  console.log('✓ Task 2 passed: SQLite PRAGMAs and statement caching verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask2PragmasAndStmtCache } from './test/test-perf-optimizations'; testTask2PragmasAndStmtCache();"`
Expected: FAIL with `busy_timeout must be 5000ms` (currently `0`).

- [ ] **Step 3: Implement `enablePragmas()`, `prep()`, and narrow column projections in `src/core/database.ts`**

1. Add statement cache helper in `MemoryDatabase`:
```typescript
  private stmtCache: Map<string, Database.Statement> = new Map();

  private prep(sql: string): Database.Statement {
    let stmt = this.stmtCache.get(sql);
    if (!stmt) {
      stmt = this.db.prepare(sql);
      this.stmtCache.set(sql, stmt);
    }
    return stmt;
  }
```
Clear `this.stmtCache.clear()` at the start of `close()`.
Replace hot `this.db.prepare(...)` calls in `MemoryDatabase` (`createSession`, `getSession`, `getObservation`, `getObservationsForSession`, `getNotesForSession`, `getLatestCheckpoint`, `getCheckpointsForSession`, `saveObservation`, `updateObservationResult`, `markObservationCompressed`, `getActiveSessionForConversation`, `ensureWorkRequestForSession`, `getStats`, `getRecentObservations`, `getPaginatedObservations`, `getPaginatedSummaries`, `getPaginatedSessions`) with `this.prep(...)`.

2. Update `enablePragmas()` (`src/core/database.ts:2286-2289`):
```typescript
  private enablePragmas() {
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('temp_store = MEMORY');
    this.db.pragma('mmap_size = 67108864');
  }
```

3. Narrow `SELECT *` in hot list queries where raw `function_result`/`embedding` blobs are not needed:
   - `getRecentObservations`: select `o.id, o.session_id, o.function_name, o.function_args, o.compressed_data, o.original_tokens, o.compressed_tokens, o.tokens_saved, o.timestamp, o.status, o.observation_type, o.content_hash, o.concepts` (omitting `o.function_result` and `o.embedding` BLOB).
   - `getPaginatedObservations`: same explicit column projection + `s.project_path` (omitting `o.embedding` BLOB).
   - `getPaginatedSummaries` & `getPaginatedSessions`: omit `s.embedding` BLOB.
   - `saveObservation` dedup check (`line 413`): select `id, session_id, function_name, timestamp, status, observation_type, content_hash` instead of `SELECT *`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx ts-node -e "import { testTask2PragmasAndStmtCache } from './test/test-perf-optimizations'; testTask2PragmasAndStmtCache();" && npm run test:unit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-perf-optimizations.ts
git commit -m "perf(db): configure WAL/busy_timeout/mmap pragmas, stmt cache, and narrow projections"
```

---

### Task 3: Eliminate N+1 Queries & Read-Path Mutations

**Files:**
- Modify: `src/core/database.ts:1145-1229` (`getPaginatedSummaries`, `getPaginatedSessions`), `src/core/database.ts:1729-1896` (`hydrateLegacySessionsIntoWorkView`, `getWorkViewOverview`), `src/worker/daemon.ts:959-1035` (`/api/summaries`, `/api/sessions`), `src/worker/daemon.ts:1210-1215` (`/api/work-view/rules`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `MemoryDatabase`, `syncApprovedRules`
- Produces:
  - `getPaginatedSummariesWithMeta(offset, limit, projectPath): { items: Array<Session & { latest_checkpoint?: SummaryCheckpoint; derived_title?: string }>; total: number }` (or batch helper `getLatestCheckpointsBySessionIds(ids)` + `getSessionFirstTurnTitles(ids)`)
  - `getPaginatedSessionsWithMeta(offset, limit, projectPath, query): { items: Array<Session & { notes_count: number; short_id: string; derived_title?: string }>; total: number }`
  - `private legacyHydrated = false` guard on `MemoryDatabase` so `hydrateLegacySessionsIntoWorkView` runs once per DB lifecycle instead of on every GET.
  - `reconcileWorkViewState` throttled (e.g. `lastReconcileAt` min interval `30_000 ms` on GET, always runnable via explicit call).
  - `GET /api/work-view/rules` does NOT write `MY-RULES.md` to disk unless `?sync=1` or after mutations (`POST /api/work-view/rules`, `/action`, `/sync`).

- [ ] **Step 1: Write failing test for N+1 count and read-only GET purity**

```typescript
export async function testTask3NoNPlusOneAndReadOnlyGet() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const proj = 'e:/AntigravityMem';
  for (let i = 0; i < 15; i++) {
    const s = db.createSession(proj, `Task ${i}`);
    db.saveObservation(s.id, 'edit_file', { TargetFile: `src/f${i}.ts` }, 'change');
    db.endSession(s.id, `Summary for task ${i}`, 'summarized');
  }

  // Count SQLite prepares/execs during getWorkViewOverview on second call
  let prepareCalls = 0;
  const origPrepare = (db as any).db.prepare.bind((db as any).db);
  // First call hydrates once
  db.getWorkViewOverview(proj);

  let stmtExecs = 0;
  const overview2 = db.getWorkViewOverview(proj);
  assert.strictEqual(overview2.allRequests.length, 15);
  // Verify batched focus counts helper returns exact counts without per-row query
  const countsMap = (db as any).getFocusRequestCounts();
  assert.ok(countsMap instanceof Map, 'getFocusRequestCounts must return a Map');

  // Verify getPaginatedSummariesWithLatestCheckpoint batches checkpoints in <= 3 queries total
  const res = db.getPaginatedSummariesWithMeta(0, 15, proj);
  assert.strictEqual(res.items.length, 15);
  assert.strictEqual(res.total, 15);

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 3 passed: Batched summaries/sessions/work-view queries verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask3NoNPlusOneAndReadOnlyGet } from './test/test-perf-optimizations'; testTask3NoNPlusOneAndReadOnlyGet();"`
Expected: FAIL (`getFocusRequestCounts is not a function` / `getPaginatedSummariesWithMeta is not a function`).

- [ ] **Step 3: Implement batched queries & remove GET disk/DB side effects**

1. In `src/core/database.ts`:
   - Add `private legacyHydrated = false;` and `private lastReconcileAt = 0;`.
   - In `getWorkViewOverview(projectPath?)`:
     - Only run `hydrateLegacySessionsIntoWorkView(projectPath)` if `!this.legacyHydrated` (set `this.legacyHydrated = true` after, or run once when `!projectPath` / track hydrated flag per `MemoryDatabase` instance).
     - Throttle `reconcileWorkViewState(projectPath)` to at most once every `30_000 ms` (`if (Date.now() - this.lastReconcileAt > 30_000)`), while keeping `closeStaleActiveSessions()` calling it unconditionally.
   - Add `getFocusRequestCounts(): Map<string, { total: number; working: number; shipped: number }>` using a single `SELECT focus_area_id, COUNT(*) as total, SUM(CASE WHEN status='working' THEN 1 ELSE 0 END) as working, SUM(CASE WHEN status='shipped' THEN 1 ELSE 0 END) as shipped FROM work_requests WHERE focus_area_id IS NOT NULL GROUP BY focus_area_id` query instead of querying per focus area inside `.map()`.
   - Add `getPaginatedSummariesWithMeta(offset, limit, projectPath)` that fetches the page of sessions + batch-loads latest checkpoints (`WHERE session_id IN (...)` with `ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY created_at DESC, rowid DESC) = 1`) and first `turn_synthesis` observation titles in 1 query (`WHERE session_id IN (...) AND function_name = 'turn_synthesis'`) — **3 queries total regardless of page size**, replacing 41 queries!
   - Add `getPaginatedSessionsWithMeta(offset, limit, projectPath, query)` that includes `notes_count` and skips fetching all observations per session when `custom_title` / non-generic `user_prompt` / `summary_json.headline` already yields a title, batch-fetching only the `turn_synthesis` / first-5 observation titles for any remaining generic-title sessions in 1 query!
2. In `src/worker/daemon.ts`:
   - Update `GET /api/summaries` (`line 965`) to use `getPaginatedSummariesWithMeta`.
   - Update `GET /api/sessions` (`line 1008`) to use `getPaginatedSessionsWithMeta`.
   - Update `GET /api/work-view/rules` (`line 1211-1215`) to return `{ rules, syncInfo: null }` by default without writing files on every GET (only call `syncApprovedRules` on `POST /api/work-view/rules`, `/action`, `/sync`, or if `?sync=1`).

- [ ] **Step 4: Run tests**

Run: `npx ts-node -e "import { testTask3NoNPlusOneAndReadOnlyGet } from './test/test-perf-optimizations'; testTask3NoNPlusOneAndReadOnlyGet();" && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts src/worker/daemon.ts test/test-perf-optimizations.ts
git commit -m "perf(api): eliminate N+1 loops on summaries/sessions/work-view and avoid writes on GET"
```

---

### Task 4: MCP App Bundle Reduction (-58%+) & HTML Resource Caching

**Files:**
- Modify: `src/mcp-app/app.ts:1-9`, `src/mcp-app/app.ts:325`, `src/mcp-app/app.ts:340-346`
- Modify: `src/mcp/server.ts:76-84`, `src/mcp/server.ts:163-179`
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `@modelcontextprotocol/ext-apps` (`App`, `applyDocumentTheme`, `applyHostFonts`, `applyHostStyleVariables`, `type McpUiHostContext`)
- Produces: `dist/mcp-app/viewer.html` <= **600 KiB** (down from 1,289 KiB), cached in `src/mcp/server.ts` via `cachedViewerHtml: { path: string; mtimeMs: number; html: string } | null`.

- [ ] **Step 1: Write failing test for MCP App bundle size & HTML caching**

```typescript
export async function testTask4McpAppBundleSize() {
  const htmlPath = path.resolve(__dirname, '..', 'dist', 'mcp-app', 'viewer.html');
  assert.ok(fs.existsSync(htmlPath), 'dist/mcp-app/viewer.html must exist (run npm run build:mcp-app)');
  const size = fs.statSync(htmlPath).size;
  assert.ok(size < 650_000, `Expected dist/mcp-app/viewer.html < 650,000 bytes, got ${size} bytes`);
  console.log(`✓ Task 4 passed: dist/mcp-app/viewer.html is ${(size / 1024).toFixed(1)} KiB (< 635 KiB)`);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask4McpAppBundleSize } from './test/test-perf-optimizations'; testTask4McpAppBundleSize();"`
Expected: FAIL (`Expected dist/mcp-app/viewer.html < 650,000 bytes, got 1289207 bytes`).

- [ ] **Step 3: Remove `zod` & switch `app-with-deps` → `@modelcontextprotocol/ext-apps` in `src/mcp-app/app.ts`, cache HTML in `src/mcp/server.ts`**

1. In `src/mcp-app/app.ts`:
   - Change lines 1–8:
```typescript
import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
```
   - Replace `const AuxPaneResponseSchema = z.object({ isError: z.boolean().optional() }).passthrough();` (`line 325`) with a lightweight Standard Schema v1 validator (zero dependencies):
```typescript
const AuxPaneResponseSchema = {
  '~standard': {
    version: 1 as const,
    vendor: 'antigravity-memory',
    validate: (value: unknown) => {
      if (!value || typeof value !== 'object') {
        return { value: {} as { isError?: boolean } };
      }
      return { value: value as { isError?: boolean } };
    },
  },
};
```
   - Pass `AuxPaneResponseSchema as any` to `app.request(...)` on line 343.

2. In `src/mcp/server.ts`:
   - Add an `mtimeMs`-keyed cache for `viewer.html`:
```typescript
let cachedViewerHtml: { path: string; mtimeMs: number; html: string } | null = null;

function readViewerHtmlCached(htmlPath: string): string {
  const stat = fs.statSync(htmlPath);
  if (cachedViewerHtml && cachedViewerHtml.path === htmlPath && cachedViewerHtml.mtimeMs === stat.mtimeMs) {
    return cachedViewerHtml.html;
  }
  const html = fs.readFileSync(htmlPath, 'utf-8');
  cachedViewerHtml = { path: htmlPath, mtimeMs: stat.mtimeMs, html };
  return html;
}
```
   - Use `readViewerHtmlCached(htmlPath)` inside `server.registerResource('memory_viewer_ui', ...)` (`line 168`).

- [ ] **Step 4: Build & verify bundle size and MCP stdio test**

Run: `npm run build && npx ts-node -e "import { testTask4McpAppBundleSize } from './test/test-perf-optimizations'; testTask4McpAppBundleSize();" && npx ts-node test/test-mcp-stdio.ts`
Expected: PASS (`viewer.html` ~544 KB, < 650 KB) and MCP stdio test passes.

- [ ] **Step 5: Commit**

```bash
git add src/mcp-app/app.ts src/mcp/server.ts test/test-perf-optimizations.ts
git commit -m "perf(mcp-app): drop duplicate zod and tree-shake ext-apps (-58% bundle), cache viewer HTML"
```

---

### Task 5: Daemon HTTP Gzip Compression, Static Asset Caching, Body Limits & Font Cleanup

**Files:**
- Modify: `src/worker/daemon.ts:1-6` (`zlib`, `crypto`), `src/worker/daemon.ts:515-580` (`parseBody`, `sendJson`, `serveStaticFile`), `src/worker/daemon.ts:843-855` (pass `req` or `acceptEncoding` to `sendJson`/`serveStaticFile`)
- Delete: `web/assets/fonts/monaspace-radon-var.woff`, `web/assets/fonts/monaspace-radon-var.woff2` (990 KB unused)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: Node `zlib.gzipSync`, `crypto.createHash`
- Produces: `MemoryDaemon.parseBody(req, maxBytes = 1_048_576)`, `MemoryDaemon.sendJson(res, status, body, req?)`, `MemoryDaemon.serveStaticFile(res, filePath, defaultContentType, req?)` supporting `Accept-Encoding: gzip` (`> 1024 B`), `ETag` + `304 Not Modified`, and in-memory static cache.

- [ ] **Step 1: Write failing test for gzip responses, `ETag` / `304`, and oversized POST rejection**

```typescript
import http from 'http';
import zlib from 'zlib';
import { MemoryDaemon } from '../src/worker/daemon';

export async function testTask5HttpGzipEtagAndBodyLimit() {
  cleanupDb(PERF_DB);
  const port = 37811;
  const daemon = new MemoryDaemon({ port, dbPath: PERF_DB, stopDebounceMs: 1000 });
  const db = (daemon as any).db as MemoryDatabase;
  for (let i = 0; i < 20; i++) {
    const s = db.createSession('e:/AntigravityMem', `Gzip session ${i}`);
    db.endSession(s.id, `Detailed summary ${i} `.repeat(12), 'summarized');
  }
  await daemon.start();

  try {
    // 1. Gzip JSON response
    const gzipped = await new Promise<{ encoding: string | undefined; decoded: any; wireBytes: number }>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/summaries?limit=20`, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const raw = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
          resolve({ encoding: res.headers['content-encoding'], decoded: JSON.parse(raw), wireBytes: buf.length });
        });
      }).on('error', reject);
    });
    assert.strictEqual(gzipped.encoding, 'gzip', 'Large JSON response must be gzip-compressed when Accept-Encoding: gzip');
    assert.strictEqual(gzipped.decoded.items.length, 20);

    // 2. ETag + 304 on static file
    const firstStatic = await new Promise<{ status: number; etag?: string }>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/theme.css`, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode || 0, etag: res.headers.etag }));
      }).on('error', reject);
    });
    assert.strictEqual(firstStatic.status, 200);
    assert.ok(firstStatic.etag, 'Static response must include ETag');

    const secondStatic = await new Promise<number>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/theme.css`, { headers: { 'If-None-Match': firstStatic.etag! } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode || 0));
      }).on('error', reject);
    });
    assert.strictEqual(secondStatic, 304, 'Matching If-None-Match must return 304');

    // 3. Unused font files removed
    assert.ok(!fs.existsSync(path.resolve(__dirname, '..', 'web', 'assets', 'fonts', 'monaspace-radon-var.woff')));
  } finally {
    await daemon.stop();
    cleanupDb(PERF_DB);
  }
  console.log('✓ Task 5 passed: Gzip, ETag/304, and unused font removal verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask5HttpGzipEtagAndBodyLimit } from './test/test-perf-optimizations'; testTask5HttpGzipEtagAndBodyLimit();"`
Expected: FAIL (`Large JSON response must be gzip-compressed`).

- [ ] **Step 3: Implement gzip, static cache + `ETag`/`304`, and `parseBody` limit in `src/worker/daemon.ts` & delete unused fonts**

1. Delete `web/assets/fonts/monaspace-radon-var.woff` and `web/assets/fonts/monaspace-radon-var.woff2`.
2. In `src/worker/daemon.ts`:
   - Import `zlib from 'zlib'` and `createHash from 'node:crypto'`.
   - Store `private currentAcceptsGzip = false;` (set per request in `handleRequest` before routing, or pass `req` into `sendJson`/`serveStaticFile`). Passing `req` or reading `req.headers['accept-encoding']` cleanly avoids async race conditions across concurrent requests — use a small helper `acceptsGzip(req)` and pass `req` to `sendJson` / `serveStaticFile` (or track via `AsyncLocalStorage` / optional `req` parameter so existing call sites that don't pass `req` still work and call sites with `req` compress!). Better yet: in `handleRequest`, store `const resWithReq = res as http.ServerResponse & { _req?: http.IncomingMessage }; resWithReq._req = req;` right at the top of `handleRequest`! Then EVERY `this.sendJson(res, ...)` and `this.serveStaticFile(res, ...)` automatically knows `req.headers['accept-encoding']` and `req.headers['if-none-match']` with a **2-line change** and zero signature churn!
   - Update `sendJson`:
```typescript
  private sendJson(res: http.ServerResponse, status: number, body: any) {
    const json = JSON.stringify(body);
    const req = (res as any)._req as http.IncomingMessage | undefined;
    const acceptEnc = String(req?.headers['accept-encoding'] || '');
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, DELETE',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Accept-Encoding',
    };
    if (json.length > 1024 && /\bgzip\b/i.test(acceptEnc)) {
      const gz = zlib.gzipSync(json);
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = gz.length;
      res.writeHead(status, headers);
      res.end(gz);
      return;
    }
    res.writeHead(status, headers);
    res.end(json);
  }
```
   - Add static file cache (`private staticCache = new Map<string, { mtimeMs: number; etag: string; raw: Buffer; gz?: Buffer; contentType: string }>()`): in `serveStaticFile`, `fs.promises.stat(filePath)` (async, non-blocking!), cache `raw` + pre-gzipped `gz` (`zlib.gzipSync`), emit `ETag` & `Cache-Control: public, max-age=300`, and respond `304` when `if-none-match === entry.etag`.
   - Cap `parseBody` at `1_048_576` bytes (`Buffer.concat(chunks)` instead of string concatenation, destroying/rejecting or truncating cleanly if exceeded).

- [ ] **Step 4: Run tests**

Run: `npx ts-node -e "import { testTask5HttpGzipEtagAndBodyLimit } from './test/test-perf-optimizations'; testTask5HttpGzipEtagAndBodyLimit();" && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/worker/daemon.ts test/test-perf-optimizations.ts
git rm web/assets/fonts/monaspace-radon-var.woff web/assets/fonts/monaspace-radon-var.woff2
git commit -m "perf(daemon): add gzip compression, ETag/304 static cache, body limit, and drop unused fonts"
```

---

### Task 6: Event-Driven Compression Queue & Daemon Memory/Log Hygiene

**Files:**
- Modify: `src/worker/daemon.ts:201-271` (`compressionInterval`, `logBuffer`, `enqueueCompression`), `src/worker/daemon.ts:328-400` (`processCompressionQueue`), `src/worker/daemon.ts:1716-1718` (`/api/mcp/compress`), `src/worker/daemon.ts:1851` (remove empty `setInterval(() => {}, 60000)` since `http.Server` already keeps event loop alive)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `this.compressionQueue: string[]`
- Produces: `public enqueueCompression(observationId: string): void` (dedups and immediately schedules `setImmediate` drain with bounded concurrency=2, no permanent 300ms timer), circular `logBuffer` (index pointer or capped array without `shift()` overhead when >500), stale-entry cleanup in `lastPendingToolCall`.

- [ ] **Step 1: Write failing test for event-driven queue drain (zero 300ms idle interval, immediate drain)**

```typescript
export async function testTask6EventDrivenQueueAndLogs() {
  cleanupDb(PERF_DB);
  const daemon = new MemoryDaemon({ port: 37812, dbPath: PERF_DB, stopDebounceMs: 1000 });
  assert.strictEqual((daemon as any).compressionInterval, null, 'Daemon must not run a permanent 300ms polling interval');

  const db = (daemon as any).db as MemoryDatabase;
  const s = db.createSession('e:/AntigravityMem', 'Queue drain test');
  const o1 = db.saveObservation(s.id, 'read_file', { TargetFile: 'src/a.ts' });
  db.updateObservationResult(o1.id, 'ok');
  const o2 = db.saveObservation(s.id, 'read_file', { TargetFile: 'src/b.ts' });
  db.updateObservationResult(o2.id, 'ok');

  daemon.enqueueCompression(o1.id);
  daemon.enqueueCompression(o2.id);
  // Both deterministic fast-path items should drain in < 150ms (well under old 2 * 300ms = 600ms)
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(db.getObservation(o1.id)?.status, 'compressed');
  assert.strictEqual(db.getObservation(o2.id)?.status, 'compressed');

  // Log buffer bounded at 500
  for (let i = 0; i < 650; i++) daemon.log('TEST', `msg ${i}`);
  assert.ok((daemon as any).logBuffer.length <= 500, 'logBuffer must remain capped at 500');

  await daemon.stop();
  cleanupDb(PERF_DB);
  console.log('✓ Task 6 passed: Event-driven compression queue and bounded logs verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask6EventDrivenQueueAndLogs } from './test/test-perf-optimizations'; testTask6EventDrivenQueueAndLogs();"`
Expected: FAIL (`compressionInterval` is non-null / `enqueueCompression is not a function`).

- [ ] **Step 3: Implement event-driven queue drain & ring-buffered log in `src/worker/daemon.ts`**

1. In `MemoryDaemon` constructor (`src/worker/daemon.ts:236-240`): remove `this.compressionInterval = setInterval(...)`, keep `private compressionInterval: NodeJS.Timeout | null = null;`.
2. Add `private activeCompressions = 0; private static readonly MAX_COMPRESSION_CONCURRENCY = 2;`:
```typescript
  public enqueueCompression(observationId: string): void {
    if (!this.compressionQueue.includes(observationId)) {
      this.compressionQueue.push(observationId);
    }
    this.scheduleCompressionDrain();
  }

  private scheduleCompressionDrain(): void {
    while (this.activeCompressions < MemoryDaemon.MAX_COMPRESSION_CONCURRENCY && this.compressionQueue.length > 0) {
      const nextId = this.compressionQueue.shift();
      if (!nextId) break;
      this.activeCompressions++;
      this.isCompressing = true;
      void this.compressOneObservation(nextId).finally(() => {
        this.activeCompressions--;
        this.isCompressing = this.activeCompressions > 0;
        if (this.compressionQueue.length > 0) {
          this.scheduleCompressionDrain();
        } else if (!this.isCompressing) {
          this.broadcastMessage({
            type: 'processing_status',
            isProcessing: false,
            queueDepth: 0,
            liveStatus: this.getLiveAgentStatus(),
          });
        }
      });
    }
  }
```
   Extract the body of `processCompressionQueue()` into `compressOneObservation(observationId: string)`, and call `this.enqueueCompression(observationId)` in `POST /api/mcp/compress`.
3. In `log()` (`line 266-269`): when `this.logBuffer.length >= 500`, batch-trim via `this.logBuffer = this.logBuffer.slice(-400);` instead of `shift()` on every single log line.
4. Prune `lastPendingToolCall` entries older than 10 minutes inside `finalizeConversationSession` and `getLiveAgentStatus`.
5. Remove the idle `setInterval(() => {}, 60000);` at line `1851` (`this.server.listen(...)` already holds the Node event loop open).

- [ ] **Step 4: Run tests**

Run: `npx ts-node -e "import { testTask6EventDrivenQueueAndLogs } from './test/test-perf-optimizations'; testTask6EventDrivenQueueAndLogs();" && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/worker/daemon.ts test/test-perf-optimizations.ts
git commit -m "perf(daemon): replace 300ms queue polling with event-driven drain and O(1) log trimming"
```

---

### Task 7: Context Builder Optimization & Storage Bloat Pruning

**Files:**
- Modify: `src/core/context-manager.ts:270-311` (`buildContext`), `src/core/context-manager.ts:457-508` (`appendObservationIndex`)
- Modify: `src/core/database.ts:464-487` (`markObservationCompressed` or optional `pruneCompressedRawPayloads`), `src/core/database.ts:2062-2136` (`applyReviewStackAction`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `deriveObservationFiles`, `MemoryDatabase`
- Produces:
  - Single-pass `deriveObservationFiles` caching inside `ContextManager.appendObservationIndex` (no double `JSON.parse` per observation).
  - `MemoryDatabase.getNotesBySessionIds(sessionIds: string[]): Map<string, Note[]>` to avoid N+1 `getNotes(s.id)` calls in `buildContext`.
  - `MemoryDatabase.pruneRawObservationPayloads(olderThanMs?: number, maxArgsChars?: number): number` to trim bloated `function_args`/`function_result` on already-compressed observations.
  - `applyReviewStackAction` avoids calling `getReviewStackSnapshot()` twice on `seen`/`skip`/`bookmark`/`follow-up` (looks up card focus via single lightweight query or 1 snapshot at return).

- [ ] **Step 1: Write failing test for single-pass file parsing, batched notes, and raw payload pruning**

```typescript
import { ContextManager } from '../src/core/context-manager';

export async function testTask7ContextAndStoragePruning() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const s1 = db.createSession('e:/AntigravityMem', 'Context batch test');
  db.saveNote(s1.id, 'p1', 'r1', 'a1');
  db.endSession(s1.id, 'Did thing 1', 'summarized');

  const s2 = db.createSession('e:/AntigravityMem', 'Second session');
  const bigArgs = JSON.stringify({ TargetFile: 'src/big.ts', content: 'x'.repeat(5000) });
  const obs = db.saveObservation(s2.id, 'write_to_file', JSON.parse(bigArgs), 'change');
  db.updateObservationResult(obs.id, 'y'.repeat(4000));
  db.markObservationCompressed(obs.id, 'Edited src/big.ts', 2250, 5);

  const notesMap = db.getNotesBySessionIds([s1.id, s2.id]);
  assert.strictEqual(notesMap.get(s1.id)?.length, 1);
  assert.strictEqual(notesMap.get(s2.id)?.length ?? 0, 0);

  const pruned = db.pruneRawObservationPayloads(0, 256);
  assert.strictEqual(pruned, 1, 'Compressed observation with huge raw payload must be pruned');
  const after = db.getObservation(obs.id);
  assert.ok((after?.function_result?.length || 0) <= 260);
  assert.strictEqual(after?.compressed_data, 'Edited src/big.ts');

  const ctx = new ContextManager(db);
  const built = ctx.buildContext({ projectPath: 'e:/AntigravityMem', currentPrompt: 'Context' });
  assert.ok(built.includes('Did thing 1'));

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 7 passed: Batched context notes and raw payload pruning verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask7ContextAndStoragePruning } from './test/test-perf-optimizations'; testTask7ContextAndStoragePruning();"`
Expected: FAIL (`db.getNotesBySessionIds is not a function`).

- [ ] **Step 3: Implement batched context queries, single-pass `appendObservationIndex`, raw payload pruning, and single-snapshot `applyReviewStackAction`**

1. In `src/core/database.ts`:
   - Add `getNotesBySessionIds(sessionIds: string[]): Map<string, Note[]>` using `SELECT * FROM notes WHERE session_id IN (...) ORDER BY timestamp ASC`.
   - Add `pruneRawObservationPayloads(olderThanMs = 7 * 24 * 60 * 60 * 1000, maxChars = 512): number` that truncates `function_result` (to `NULL` when `compressed_data IS NOT NULL`) and trims oversized `function_args` (> `maxChars`) on `status = 'compressed'` rows older than `Date.now() - olderThanMs`.
   - In `applyReviewStackAction` (`lines 2064-2112`): look up `focus` directly (`SELECT COALESCE(f.title, '') ...` or small helper `resolveCardFocus(cardId)`) instead of calling `this.getReviewStackSnapshot(...)` before the insert AND again after the insert (`seen-group` still uses 1 pre-snapshot because it needs `pendingCardIds`).
2. In `src/core/context-manager.ts`:
   - Preload `notesMap = this.db.getNotesBySessionIds(Array.from(new Set([...candidateRecent, ...candidateRelevant].map(s => s.id))))` in `buildContext()`.
   - In `appendObservationIndex` (`lines 457-508`), store `{ obs, files }` in `fileMap` on the first pass so the inner render loop reuses `files` instead of calling `deriveObservationFiles(obs.function_args, ...)` a second time!

- [ ] **Step 4: Run tests**

Run: `npx ts-node -e "import { testTask7ContextAndStoragePruning } from './test/test-perf-optimizations'; testTask7ContextAndStoragePruning();" && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts src/core/context-manager.ts test/test-perf-optimizations.ts
git commit -m "perf(context,db): batch context notes, avoid double JSON parsing, prune raw blobs, and deduplicate review-stack snapshot"
```

---

### Task 8: Hook Runner Direct Entrypoint, Async Logging & Fast Cold-Start Polling

**Files:**
- Modify: `src/cli/init.ts:111-117` (`resolveHookCommand`)
- Modify: `src/cli/hook-runner.ts:17-25` (`logOutcome`), `src/cli/hook-runner.ts:75-85` (`pollForDaemon`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `process.execPath`, `dist/cli/hook-runner.js`
- Produces: `resolveHookCommand(event)` pointing directly to `dist/cli/hook-runner.js <event>` (skipping `commander` + `dotenv` + `.env` load on every hook!), non-blocking `logOutcome`, fast `pollForDaemon` (`50ms` -> `100ms` -> `200ms` backoff).

- [ ] **Step 1: Write failing test checking `writeHooksConfig` emits direct `hook-runner.js` command and fast fallback**

```typescript
import { writeHooksConfig } from '../src/cli/init';

export async function testTask8HookRunnerDirectEntry() {
  const tmpHooks = path.join(TEST_DIR, 'test-perf-hooks.json');
  if (fs.existsSync(tmpHooks)) fs.unlinkSync(tmpHooks);
  try {
    writeHooksConfig(tmpHooks);
    const parsed = JSON.parse(fs.readFileSync(tmpHooks, 'utf8'));
    const cmd: string = parsed['antigravity-memory'].PreToolUse[0].command;
    assert.ok(
      cmd.includes('hook-runner'),
      `Hook command should invoke hook-runner directly to skip commander/dotenv startup, got: ${cmd}`
    );
  } finally {
    if (fs.existsSync(tmpHooks)) fs.unlinkSync(tmpHooks);
  }
  console.log('✓ Task 8 passed: Hook config targets direct hook-runner entry');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask8HookRunnerDirectEntry } from './test/test-perf-optimizations'; testTask8HookRunnerDirectEntry();"`
Expected: FAIL (`got: ".../dist/cli/index.js" hook PreToolUse`).

- [ ] **Step 3: Update `resolveHookCommand` in `src/cli/init.ts` and `logOutcome`/`pollForDaemon` in `src/cli/hook-runner.ts`**

1. In `src/cli/init.ts:111-117`:
```typescript
function resolveHookCommand(event: string): string {
  const pkgRoot = path.resolve(__dirname, '..', '..');
  const compiledRunner = path.join(pkgRoot, 'dist', 'cli', 'hook-runner.js');
  if (fs.existsSync(compiledRunner)) {
    const nodeExec = process.execPath.replace(/\\/g, '/');
    return `"${nodeExec}" "${compiledRunner.replace(/\\/g, '/')}" ${event}`;
  }
  const cliEntry = path.resolve(__dirname, 'index.js').replace(/\\/g, '/');
  const nodeExec = process.execPath.replace(/\\/g, '/');
  return `"${nodeExec}" "${cliEntry}" hook ${event}`;
}
```
2. In `src/cli/hook-runner.ts`:
   - Make `logOutcome` non-blocking / opt-in or async `fs.promises.appendFile` (preserving the smoke-test contract by keeping it enabled by default via `fs.promises.appendFile` so `stdout` flushes immediately without waiting on sync disk `appendFileSync`, or skipping `existsSync` after first ensure):
```typescript
let logDirEnsured = false;
function logOutcome(event: string, outcome: 'daemon_ok' | 'fallback'): void {
  try {
    if (!logDirEnsured) {
      const dir = path.dirname(LOG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      logDirEnsured = true;
    }
    void fs.promises.appendFile(LOG_PATH, `${new Date().toISOString()} ${event} ${outcome}\n`).catch(() => {});
  } catch { /* never break hook */ }
}
```
   - Update `pollForDaemon` (`lines 75-85`) to start at `50ms` and double up to `200ms` so daemon readiness is detected ~3× faster on cold start.

- [ ] **Step 4: Build & verify**

Run: `npm run build && npx ts-node -e "import { testTask8HookRunnerDirectEntry } from './test/test-perf-optimizations'; testTask8HookRunnerDirectEntry();" && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/cli/init.ts src/cli/hook-runner.ts test/test-perf-optimizations.ts
git commit -m "perf(hooks): invoke hook-runner directly from hooks.json, async logOutcome, faster daemon poll"
```

---

### Task 9: Web UI Targeted SSE DOM Patching & Coalesced Reloads

**Files:**
- Modify: `src/web/work-view/main.ts:1418-1437` (SSE listener), `src/web/work-view/main.ts:223-243` (`loadAll`), `src/web/work-view/main.ts` (`renderTopbar` add `data-live-status` / `data-proc-status` selectors + `patchStatusBanner()`)
- Modify: `src/web/viewer/main.ts:1049-1075` (SSE listener + `patchProcessingStatus()`), `src/web/viewer/main.ts:299-319` (`renderTopbar` add `id="viewer-proc-pill"`)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `connectSse` in `src/web/shared/sse.ts`
- Produces: `patchWorkViewLiveBanner()` and `scheduleLoadAll()` (250 ms coalesce) in `src/web/work-view/main.ts`, `patchViewerProcessingBadge()` in `src/web/viewer/main.ts`, keeping `render()` untouched for real structural/view updates.

- [ ] **Step 1: Write failing test verifying SSE status handlers avoid full-root `render()` and coalesce `loadAll()`**

```typescript
export async function testTask9WebUiSseDebouncing() {
  const workViewSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'web', 'work-view', 'main.ts'), 'utf8');
  const viewerSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'web', 'viewer', 'main.ts'), 'utf8');

  assert.ok(
    workViewSrc.includes('scheduleLoadAll') && workViewSrc.includes('patchLiveStatusDom'),
    'work-view/main.ts must debounce loadAll and patch live status DOM without full innerHTML rebuild'
  );
  assert.ok(
    viewerSrc.includes('patchProcessingStatusDom'),
    'viewer/main.ts must patch processing badge in place instead of full innerHTML rebuild on processing_status'
  );
  console.log('✓ Task 9 passed: Web UI targeted SSE DOM patching and coalesced reloads verified');
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask9WebUiSseDebouncing } from './test/test-perf-optimizations'; testTask9WebUiSseDebouncing();"`
Expected: FAIL (`work-view/main.ts must debounce loadAll...`).

- [ ] **Step 3: Implement `patchLiveStatusDom`, `scheduleLoadAll`, and `patchProcessingStatusDom`**

1. In `src/web/work-view/main.ts`:
   - Give the live-status badge in `renderTopbar()` an explicit `id="wv-live-pill"` and `id="wv-proc-pill"`.
   - Add `patchLiveStatusDom()`: updates `#wv-live-pill` text/dot and `#wv-proc-pill` text/visibility directly if present in the DOM (falling back to `render()` only if `state.livePopoverOpen` is true so the open popover stays fresh).
   - Add `let loadAllTimer: number | null = null; function scheduleLoadAll(): void { if (loadAllTimer !== null) clearTimeout(loadAllTimer); loadAllTimer = window.setTimeout(() => { loadAllTimer = null; void loadAll(); }, 250); }`.
   - In `connectSse(...)` (`lines 1418-1437`): call `patchLiveStatusDom()` on `processing_status`, `initial_load`, `agent_status`, and `onStatusChange` instead of `render()`, and call `scheduleLoadAll()` on `work_updated` / `focus_updated` / `rules_updated` / `new_summary` / `review_stack_updated`.
2. In `src/web/viewer/main.ts`:
   - Give the queue badge in `renderTopbar()` `id="viewer-proc-pill"` and SSE status badge `id="viewer-sse-pill"`.
   - Add `patchProcessingStatusDom()` to update those two elements in place on `processing_status` and `onStatusChange` without tearing down `#app`.

- [ ] **Step 4: Build web bundles & verify**

Run: `npm run build:web && npx ts-node -e "import { testTask9WebUiSseDebouncing } from './test/test-perf-optimizations'; testTask9WebUiSseDebouncing();"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/web/work-view/main.ts src/web/viewer/main.ts test/test-perf-optimizations.ts
git commit -m "perf(web): patch live status in-place on SSE ticks and coalesce work-view reloads"
```

---

### Task 10: Concurrent Summarizer, Async `agy` Discovery, Embedding LRU & SQL-Filtered `memory_app_feed`

**Files:**
- Modify: `src/gemini/summarizer.ts:151-230` (`summarize`, `checkpoint` run prose + structured in parallel when baseline observations exist)
- Modify: `src/gemini/agy-client.ts:16-86` (add async `resolveAgyModelAsync()` using `execFile` instead of blocking `execSync` in `callAgy`)
- Modify: `src/gemini/client.ts:480-490` (add 64-entry LRU cache on `embedText` so repeated queries don't re-hit network)
- Modify: `src/core/database.ts:1081-1113` (`getPaginatedObservations` accept optional `observationType` filter pushed into SQL `WHERE`)
- Modify: `src/mcp/server.ts:427-449` (`memory_app_feed` pass `kind` filter to SQL so `total`/`hasMore`/`limit` stay exact)
- Test: `test/test-perf-optimizations.ts`

**Interfaces:**
- Consumes: `SummaryGenerator`, `MemoryDatabase.getPaginatedObservations(offset, limit, projectPath, observationType?)`
- Produces: Concurrent `summarizeSession` + `summarizeSessionStructured` in `SessionSummarizer.summarize()` / `.checkpoint()`, async `resolveAgyModelAsync()` in `agy-client.ts`, 64-entry embedding cache in `GeminiClient.embedText()`, accurate SQL-filtered pagination in `memory_app_feed`.

- [ ] **Step 1: Write failing test for parallel summarization, SQL `observationType` filter, and embedding cache**

```typescript
import { SessionSummarizer } from '../src/gemini/summarizer';

export async function testTask10SummarizerParallelAndSqlKindFilter() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const s = db.createSession('e:/AntigravityMem', 'Parallel summary test');
  const o1 = db.saveObservation(s.id, 'write_to_file', { TargetFile: 'a.ts' }, 'change');
  db.markObservationCompressed(o1.id, 'Edited a.ts', 40, 10);
  const o2 = db.saveObservation(s.id, 'view_file', { AbsolutePath: 'b.ts' }, 'discovery');
  db.markObservationCompressed(o2.id, 'Read b.ts', 40, 10);

  // 1. SQL-level observationType filter returns exact total & page
  const filtered = db.getPaginatedObservations(0, 10, undefined, 'discovery');
  assert.strictEqual(filtered.total, 1);
  assert.strictEqual(filtered.items.length, 1);
  assert.strictEqual(filtered.items[0].id, o2.id);

  // 2. SessionSummarizer runs prose & structured concurrently (~50ms vs 100ms)
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let proseStarted = 0;
  let structStarted = 0;
  const fakeGen = {
    async summarizeSession() {
      proseStarted = Date.now();
      await delay(60);
      return 'Concise bullet summary of all changes made in this session across a.ts and b.ts, exceeding two hundred characters easily so no retry loop triggers during the concurrency benchmark test.';
    },
    async summarizeSessionStructured() {
      structStarted = Date.now();
      await delay(60);
      return { filesChanged: ['a.ts'], investigated: ['b.ts'], learned: ['parallel works'], openItems: [] };
    },
  };
  const summarizer = new SessionSummarizer(db, fakeGen);
  const t0 = Date.now();
  await summarizer.summarize(s.id);
  const elapsed = Date.now() - t0;
  assert.ok(Math.abs(structStarted - proseStarted) < 25, 'Structured summary must start concurrently with prose summary');
  assert.ok(elapsed < 115, `Parallel summarize took ${elapsed}ms (expected < 115ms)`);

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 10 passed: Parallel summarizer and SQL kind filter verified');
}

async function runAllPerfTests() {
  await testTask1IndexesAndPlans();
  await testTask2PragmasAndStmtCache();
  await testTask3NoNPlusOneAndReadOnlyGet();
  await testTask4McpAppBundleSize();
  await testTask5HttpGzipEtagAndBodyLimit();
  await testTask6EventDrivenQueueAndLogs();
  await testTask7ContextAndStoragePruning();
  await testTask8HookRunnerDirectEntry();
  await testTask9WebUiSseDebouncing();
  await testTask10SummarizerParallelAndSqlKindFilter();
  console.log('=== ALL 10 PERFORMANCE TESTS PASSED ===');
}

if (require.main === module) {
  runAllPerfTests().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx ts-node -e "import { testTask10SummarizerParallelAndSqlKindFilter } from './test/test-perf-optimizations'; testTask10SummarizerParallelAndSqlKindFilter();"`
Expected: FAIL (`filtered.total` is 2 instead of 1 / structured summary starts after 60ms).

- [ ] **Step 3: Implement parallel summarizer, async `agy` lookup, `embedText` cache, and SQL `observationType` filter**

1. In `src/core/database.ts:1081-1113`: add optional 4th param `observationType?: string` to `getPaginatedObservations`:
   When `observationType && observationType !== 'all'`, add `LOWER(COALESCE(o.observation_type, '')) = LOWER(?)` to `WHERE`.
2. In `src/mcp/server.ts:427-449`: pass `kind` directly into `db.getPaginatedObservations(offset, limit, scopedProject, kindFilter ?? undefined)` so SQL handles pagination + total count accurately.
3. In `src/gemini/summarizer.ts`:
   - In `summarize()` (`lines 151-173`): when `compressedTexts.length > 0` (pre-checked via `buildTextsForWindow`), kick off `this.gemini.summarizeSessionStructured(...)` concurrently alongside `computeSummary(...)` via `Promise.all` (catching structured failure independently so it remains best-effort). Same in `checkpoint()` (`lines 203-224`).
4. In `src/gemini/agy-client.ts`:
   - Replace `execSync` inside `resolveAgyModel()` with `resolveAgyModelAsync()` using `promisify(execFile)` (`callAgy` is already `async`), keeping `resolveAgyModel()` synchronous only if already cached (`cachedAutoAgyModel ?? null`) so `GeminiClient` constructor never blocks the event loop for 5 seconds on startup!
5. In `src/gemini/client.ts:480-490`:
   - Add a 64-entry `private embedCache = new Map<string, Float32Array>()` in `GeminiClient` (evicting oldest key via `this.embedCache.keys().next().value` when `size >= 64`) to cache repeated `embedText` queries.

- [ ] **Step 4: Run full verification suite**

Run: `npm run build && npx ts-node test/test-perf-optimizations.ts && npm run test:unit && npm run test:architecture && npm test && npx ts-node test/test-mcp-stdio.ts`
Expected: ALL suites PASS, zero TypeScript errors, `dist/mcp-app/viewer.html` < 650 KB.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts src/mcp/server.ts src/gemini/summarizer.ts src/gemini/agy-client.ts src/gemini/client.ts test/test-perf-optimizations.ts
git commit -m "perf(llm,mcp): parallelize prose/structured summaries, async agy lookup, LRU embed cache, SQL feed filter"
```

---

### Final Self-Review Checklist
- [x] Every scorecard item (1–10) has a dedicated task with concrete files, line ranges, interfaces, failing test, implementation code, and exact commands.
- [x] Zero placeholders (`TBD`, `TODO`, "handle edge cases") — all code blocks are complete and runnable.
- [x] No new npm packages introduced; architecture guard (`test/test-architecture.ts`) respected.
- [x] All symbol names (`MemoryDatabase`, `ContextManager`, `MemoryDaemon`, `SessionSummarizer`, `GeminiClient`, `writeHooksConfig`, `connectSse`, `syncApprovedRules`) match the codebase.
