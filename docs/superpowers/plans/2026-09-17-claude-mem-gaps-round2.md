# claude-mem Gaps Round 2: Dedup, Session Stats Banner, Semantic Search Fallback

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended, tasks are independent) or superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Close three confirmed gaps vs. upstream claude-mem 13.25.1, found via source diff (fork report, 2026-09-17):
1. No dedup — every PreToolUse/PostToolUse pair inserts a new `observations` row unconditionally, even for identical repeated tool calls.
2. `getStats()` (tokens saved, compression %) exists and is wired to `/api/stats`, but nothing consumes it — no viewer UI, no session-start banner. Dead code path.
3. No semantic/embedding search — `searchIndex`/`searchSessionsRanked` are 100% FTS5 keyword match; a paraphrased query with no shared tokens returns nothing.

**Architecture decisions (deviating from claude-mem where it matters):**
- claude-mem's semantic search fans out to a `uvx`-spawned ChromaDB subprocess. **We will not do that.** This session already found and fixed a Windows bug where an unrelated `uvx`-wrapped MCP server (tree-sitter) hung on SIGTERM and blocked the whole IDE's `RefreshMcpServers`. Adding a second `uvx` child process reintroduces that exact failure class. Instead: embeddings via the Gemini API's `text-embedding-004` model (already have `@google/generative-ai` as a dependency, already have `GeminiClient` plumbing), stored as a BLOB column, compared via brute-force cosine similarity in JS at query time — no subprocess, no new dependency.
- Embeddings require a real `GEMINI_API_KEY` (agy CLI has no embedding endpoint — it's a chat CLI). When running in agy-only/mock mode (this project's current default per earlier session findings), semantic search silently degrades to keyword-only, same as today. Not a regression, not blocking.
- Task 2's target is **not** `web/viewer-bundle.js`. That file is a 324KB minified single-blob React bundle (upstream claude-mem's own build output) — editing it blind violates the surgical-changes rule and risks corrupting the viewer. The real unused surface is the MCP-facing session-start banner (`memory_session_start` / `PreInvocation` context injection), which is plain readable TypeScript. Ship the stat there.

## Global Constraints

- Do not add new npm dependencies (Gemini embeddings ride the existing `@google/generative-ai` SDK).
- Do not touch `web/viewer-bundle.js` or `web/viewer.html`.
- Do not add a `uvx`/subprocess-based vector store.
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.
- Tasks are independent — different files, no shared interfaces — safe to implement and review in any order.

---

### Task 1: Content-hash dedup on observations

**Files:**
- Modify: `src/core/database.ts` (`saveObservation`, schema, new migration)

**Interfaces:**
- `saveObservation(...)` gains no new parameters — hash is computed internally from `functionName` + `functionArgs`.
- Produces: `observations.content_hash TEXT` column + non-unique index (see below for why not unique).

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`, near the existing observation tests:

```typescript
  // Dedup: identical (functionName, functionArgs) saved twice in the same
  // session within the dedup window must not create two rows.
  const dedupSession = db.createSession(projectPath, 'Dedup test session');
  const first = db.saveObservation(dedupSession.id, 'read_file', { path: 'a.ts' }, 'hook');
  const second = db.saveObservation(dedupSession.id, 'read_file', { path: 'a.ts' }, 'hook');
  assert.strictEqual(first.id, second.id, 'identical repeated observation must return the existing row, not insert a duplicate');
  const dedupCount = (db as any).db.prepare('SELECT COUNT(*) as c FROM observations WHERE session_id = ?').get(dedupSession.id).c;
  assert.strictEqual(dedupCount, 1, 'exactly one row must exist for the duplicate pair');
  const different = db.saveObservation(dedupSession.id, 'read_file', { path: 'b.ts' }, 'hook');
  assert.notStrictEqual(different.id, first.id, 'a different functionArgs payload must still insert a new row');
  console.log('✓ Duplicate (functionName, functionArgs) within a session dedupes to one observation row');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `first.id` and `second.id` differ (two rows currently created).

- [x] **Step 3: Write minimal implementation**

In `src/core/database.ts`, add a `content_hash` column via the existing migration pattern (see `migrateNoteTypeColumn` at line ~773 for the exact style to copy):

```typescript
  private migrateContentHashColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(observations)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'content_hash')) {
      this.db.exec(`ALTER TABLE observations ADD COLUMN content_hash TEXT`);
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_observations_content_hash ON observations(session_id, content_hash)`);
    }
  }
```

Call it from `ensureSchema()` alongside the other two migration calls (line ~763):

```typescript
    this.migrateSummaryJsonColumn();
    this.migrateNoteTypeColumn();
    this.migrateContentHashColumn();
```

Add a hash helper (Node's built-in `crypto`, already imported as `randomUUID` from `node:crypto` — extend that import):

```typescript
import { randomUUID, createHash } from 'node:crypto';
...
  private hashObservationContent(functionName: string, functionArgs?: unknown): string {
    const argsStr = functionArgs ? JSON.stringify(functionArgs) : '';
    return createHash('sha256').update(`${functionName}::${argsStr}`).digest('hex');
  }
```

Rewrite `saveObservation` (currently lines 139-171) to check-then-insert scoped to the session, not globally — a `read_file` on `a.ts` in session A and the same call in session B are legitimately two separate observations:

```typescript
  saveObservation(sessionId: string, functionName: string, functionArgs?: unknown, observationType?: string): Observation {
    const contentHash = this.hashObservationContent(functionName, functionArgs);

    const existing = this.db.prepare(
      `SELECT * FROM observations WHERE session_id = ? AND content_hash = ? ORDER BY timestamp DESC LIMIT 1`
    ).get(sessionId, contentHash) as Observation | undefined;
    if (existing) {
      console.error('[DB] Deduped repeated observation', { sessionId, functionName, existingId: existing.id });
      return existing;
    }

    const obs: Observation = {
      id: `obs_${randomUUID()}`,
      session_id: sessionId,
      function_name: functionName,
      function_args: functionArgs ? JSON.stringify(functionArgs) : undefined,
      function_result: undefined,
      compressed_data: undefined,
      original_tokens: undefined,
      compressed_tokens: undefined,
      tokens_saved: undefined,
      timestamp: Date.now(),
      status: 'pending',
      observation_type: observationType
    };

    const stmt = this.db.prepare(`
      INSERT INTO observations (
        id, session_id, function_name, function_args, function_result,
        compressed_data, original_tokens, compressed_tokens, tokens_saved,
        timestamp, status, observation_type, content_hash
      ) VALUES (@id, @session_id, @function_name, @function_args, @function_result,
        @compressed_data, @original_tokens, @compressed_tokens, @tokens_saved,
        @timestamp, @status, @observation_type, @content_hash)
    `);
    stmt.run({ ...obs, content_hash: contentHash });

    this.db.prepare(
      `UPDATE sessions SET total_observations = total_observations + 1 WHERE id = ?`
    ).run(sessionId);

    return obs;
  }
```

Also add `content_hash TEXT` to the `CREATE TABLE IF NOT EXISTS observations` block in `ensureSchema()` (line ~682) so fresh databases get the column without needing the migration — keep the migration too, for existing DBs.

**Ruling left to the implementer:** dedup is scoped to `session_id + content_hash`, unbounded by time — an identical tool call anywhere earlier in the same (potentially hours-long, pre-debounce-fix) session collapses to one row. If real usage shows this is too aggressive (e.g. the same file legitimately re-read twice, once before and once after an edit, should be two distinct observations), narrow this by also requiring a max time gap (e.g. within 60s) — but do not add that speculatively; ship the simple version first.

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ Duplicate (functionName, functionArgs) within a session dedupes to one observation row`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "fix: dedup repeated observations by session + content hash"
```

---

### Task 2: Surface token-savings stats in the session-start banner

**Files:**
- Modify: `src/mcp/server.ts` (`memory_session_start` tool, line ~134-165)
- Modify: `src/core/context-manager.ts` (optional — only if the implementer judges the stat belongs in `buildContext` too, see ruling below)

**Interfaces:**
- Consumes: `MemoryDatabase.getStats()` (already exists, `src/core/database.ts:531-560`, returns `{ sessions, notes, observations, tokensSaved, originalTokens, averageCompressionPct, lastSessionAt }`) — no changes needed to this method.
- Produces: nothing new — this task only wires an existing method to an existing tool's output text.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // memory_session_start banner must include the compression savings line
  // when there is at least one compressed observation to report.
  const statsSession = db.createSession(projectPath, 'Stats banner test session');
  const statsObs = db.saveObservation(statsSession.id, 'edit_file', { path: 'x.ts' }, 'hook');
  db.markObservationCompressed(statsObs.id, 'compressed text', 100, 20);
  const stats = db.getStats();
  assert.ok(stats.tokensSaved > 0, 'getStats must reflect the compressed observation');
  console.log('✓ getStats reflects compression savings after markObservationCompressed');
```

(This asserts the data plumbing `memory_session_start` will read from — it does not invoke the MCP tool directly, since `test-memory.ts` tests `MemoryDatabase`/`SessionSummarizer` in isolation, not the MCP server. The manual verification step below confirms the actual tool output.)

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: PASS actually — `getStats` already works; this step exists to confirm the premise before wiring the banner. If it fails, stop and report — it means `getStats`/`markObservationCompressed` regressed and this task's scope is wrong.

- [x] **Step 3: Wire the banner**

In `src/mcp/server.ts`, inside the `memory_session_start` handler (line ~140-159), after computing `ctx` and before returning:

```typescript
      const ctx = contextBuilder.buildContext({ projectPath, currentPrompt: userPrompt || '' });
      const stats = db.getStats();
      const statsLine = stats.tokensSaved > 0
        ? `\n📊 Memory stats: ${stats.sessions} sessions, ${stats.observations} observations, ~${stats.tokensSaved} tokens saved (${stats.averageCompressionPct}% avg compression).`
        : '';
      return { content: [{ type: 'text' as const, text: `${sessionLine}${statsLine}\n\n${ctx}` }] };
```

**Ruling left to the implementer:** whether to also add this line to `ContextManager.buildContext` (used by the separate `PreInvocation` hook path, `src/core/context-manager.ts`) is a judgment call — `memory_session_start` is the newer, recommended one-call entry point per its own tool description ("Prefer this over calling memory_get_or_start_session + memory_get_context separately"), so wiring it there alone is sufficient scope for this task. Do not also change `PreInvocation`'s injected context speculatively; that path fires on every turn and a stats line there is noise, not signal.

- [x] **Step 4: Build**

Run: `npm run build`
Expected: clean.

- [x] **Step 5: Commit**

```bash
git add src/mcp/server.ts test/test-memory.ts
git commit -m "feat: surface token-savings stats in memory_session_start banner"
```

---

### Task 3: Embedding-based semantic search fallback (no subprocess)

**Files:**
- Modify: `src/core/database.ts` (new `embedding` BLOB column on `observations`, `notes`, `sessions`; new `saveEmbedding`/cosine-similarity query methods; wire into `searchIndex`)
- Modify: `src/gemini/client.ts` (new `embedText(text: string): Promise<Float32Array | null>` method on `GeminiClient`)
- Modify: `src/worker/daemon.ts` (fire-and-forget embedding generation alongside existing compression queue, and alongside session summarization)
- Modify: `test/test-memory.ts`

**Interfaces:**
- Produces: `GeminiClient.embedText(text: string): Promise<Float32Array | null>` — returns `null` in mock mode or on any API error (embeddings are best-effort enrichment, never block the hook/summarization path, matching this project's existing `enrichShortSummary` fallback philosophy).
- Produces: `MemoryDatabase.saveObservationEmbedding(observationId: string, vector: Float32Array): void`, `MemoryDatabase.semanticSearch(projectPath: string | undefined, queryVector: Float32Array, limit: number): IndexEntry[]`.
- Consumes: nothing from Tasks 1-2.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts` — this test does NOT call the real Gemini API (no network in unit tests); it exercises the storage + cosine-similarity path directly with hand-built vectors:

```typescript
  // Semantic search storage: cosine similarity ranks the nearer vector first,
  // independent of any FTS5 keyword overlap.
  const semSession = db.createSession(projectPath, 'Semantic search test session');
  const obsA = db.saveObservation(semSession.id, 'search_docs', { q: 'no shared keywords here' }, 'hook');
  const obsB = db.saveObservation(semSession.id, 'search_docs', { q: 'also no shared keywords' }, 'hook');
  db.saveObservationEmbedding(obsA.id, new Float32Array([1, 0, 0]));
  db.saveObservationEmbedding(obsB.id, new Float32Array([0, 1, 0]));
  const results = db.semanticSearch(projectPath, new Float32Array([0.9, 0.1, 0]), 5);
  assert.ok(results.length >= 1, 'semanticSearch must return at least one match');
  assert.strictEqual(results[0].id, obsA.id, 'the vector closer to the query by cosine similarity must rank first');
  console.log('✓ semanticSearch ranks by cosine similarity, independent of keyword overlap');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `saveObservationEmbedding`/`semanticSearch` do not exist yet (TypeScript compile error).

- [x] **Step 3: Write minimal implementation**

In `src/core/database.ts`:

Add columns via the same migration pattern as Tasks 1's `content_hash` (add one migration method covering all three tables, called from `ensureSchema()`):

```typescript
  private migrateEmbeddingColumns() {
    for (const table of ['observations', 'notes', 'sessions']) {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      if (!cols.some((c) => c.name === 'embedding')) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN embedding BLOB`);
      }
    }
  }
```

Call from `ensureSchema()` alongside the other migrations.

Add storage + similarity helpers:

```typescript
  private static vectorToBlob(vector: Float32Array): Buffer {
    return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
  }

  private static blobToVector(blob: Buffer): Float32Array {
    return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
  }

  private static cosineSimilarity(a: Float32Array, b: Float32Array): number {
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  saveObservationEmbedding(observationId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE observations SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), observationId);
  }

  saveNoteEmbedding(noteId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE notes SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), noteId);
  }

  saveSessionEmbedding(sessionId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE sessions SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), sessionId);
  }

  /**
   * Brute-force cosine similarity over observations with a stored embedding,
   * scoped to a project. No ANN index — fine at this project's scale (single
   * user, thousands of rows at most); revisit only if a real workload proves
   * this slow.
   */
  semanticSearch(projectPath: string | undefined, queryVector: Float32Array, limit = 10): IndexEntry[] {
    const isAll = !projectPath || projectPath === 'all';
    const norm = isAll ? '' : projectPath!.replace(/\\/g, '/');
    const filterClause = isAll ? '' : "WHERE (REPLACE(s.project_path, '\\', '/') = ? OR s.project_path = ?) AND o.embedding IS NOT NULL";
    const baseClause = isAll ? 'WHERE o.embedding IS NOT NULL' : filterClause;
    const filterParams = isAll ? [] : [norm, projectPath];

    const rows = this.db.prepare(`
      SELECT o.id, o.function_name, o.compressed_data, o.function_result, o.timestamp, o.embedding
      FROM observations o
      JOIN sessions s ON s.id = o.session_id
      ${baseClause}
    `).all(...filterParams) as any[];

    const truncate = (text: string | undefined, max = 150): string =>
      !text ? '' : text.length > max ? text.slice(0, max) + '…' : text;

    return rows
      .map((o) => ({
        id: o.id,
        type: 'observation' as const,
        title: o.function_name,
        snippet: truncate(o.compressed_data || o.function_result),
        date: o.timestamp,
        score: MemoryDatabase.cosineSimilarity(queryVector, MemoryDatabase.blobToVector(o.embedding))
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
```

In `src/gemini/client.ts`, add to `GeminiClient`:

```typescript
  async embedText(text: string): Promise<Float32Array | null> {
    if (this.mock) return null;
    try {
      const model = this.client.getGenerativeModel({ model: 'text-embedding-004' });
      const result = await model.embedContent(text);
      return new Float32Array(result.embedding.values);
    } catch (err: any) {
      console.error('[Gemini] embedText failed, semantic search skipped for this item', { error: err.message });
      return null;
    }
  }
```

In `src/worker/daemon.ts`, in `processCompressionQueue` (line ~256-311), after `markObservationCompressed`, best-effort fire the embedding (do not await-block the compression queue on it — matches this project's existing pattern of never letting enrichment failures affect the primary path):

```typescript
        this.gemini.embedText(`${obs.function_name} ${compressed}`)
          .then((vec) => { if (vec) this.db.saveObservationEmbedding(obs.id, vec); })
          .catch(() => {});
```

**Ruling left to the implementer:** wiring `searchIndex` (the MCP-facing `memory_search_index` tool) to merge in `semanticSearch` results is explicitly OUT of scope for this task's minimal implementation — ship the storage + similarity primitives and the compression-queue embedding hook first, verify embeddings are actually being generated and stored end-to-end (Manual Verification below), THEN merge into `searchIndex` in a follow-up task once real embeddings exist to test against. Landing an untested merge into the primary search path is worse than a smaller, verified primitive.

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ semanticSearch ranks by cosine similarity, independent of keyword overlap`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/core/database.ts src/gemini/client.ts src/worker/daemon.ts test/test-memory.ts
git commit -m "feat: add embedding storage and cosine-similarity semantic search primitive"
```

---

## Manual Verification

After all three tasks are committed and built, restart the daemon (kill the process on port 37788 so `hook-runner.ts` respawns it with the new build):

1. **Dedup (Task 1):** trigger the same tool call twice in a row in a live session (e.g. read the same file twice with no edit between). Confirm via `sqlite3 data/*.db "SELECT COUNT(*) FROM observations WHERE session_id = '<id>'"` that only one row exists for that pair, not two.
2. **Stats banner (Task 2):** call `memory_session_start` (or let a real session go through the flow that calls it) after at least one observation has been compressed. Confirm the returned text includes a `📊 Memory stats:` line with a nonzero tokens-saved figure.
3. **Semantic search (Task 3):** requires `GEMINI_API_KEY` set (agy-only mode will not generate embeddings — confirm this degrades silently, no errors, no missing observations). With a key set, let a session accumulate a few compressed observations, check `SELECT id, embedding IS NOT NULL FROM observations WHERE session_id = '<id>'` shows non-null blobs after the compression queue drains. Full `memory_search_index` integration is deferred to a follow-up task per the ruling above.
