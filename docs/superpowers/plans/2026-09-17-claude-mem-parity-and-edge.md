# Claude-Mem Parity Finish + Structural Edge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close out the two remaining claude-mem parity gaps from the round-2 audit (concept tagging, wiring the already-built semantic-search primitive into actual retrieval), add the one genuinely new parity item identified since (custom session titles), and turn our accidental structural advantage — no `uvx`/subprocess dependency — into an explicit, tested, documented guarantee instead of a fact nobody enforces.

**Architecture:** Four independent, additive tasks. Tasks 1-3 each add one column (via the existing migration pattern), one small pure module or method, and wire it into exactly the plain-TypeScript surfaces already established as safe to touch (never `web/viewer-bundle.js`/`web/viewer.html`, per this project's own prior ruling). Task 4 adds a regression test and a short doc, no runtime code change. No task depends on another's output — safe to implement and review in any order.

**Tech Stack:** TypeScript, better-sqlite3, existing project conventions (assert-based script tests via ts-node, no test framework, no new npm dependencies).

**Spec:** N/A — derived directly from two prior audits in this project's history: the claude-mem source diff (fork report, 2026-09-17, `docs/superpowers/plans/2026-09-17-claude-mem-gaps-round2.md`) and this session's brainstorming conversation, which chose "finish started parity work + hardened structural edge" as the lane to pursue now, deferring net-new capability to a separate future plan.

## Global Constraints

- Do not add new npm dependencies.
- Do not touch `web/viewer-bundle.js` or `web/viewer.html` — both are upstream-derived minified/generated artifacts; wire everything through plain TypeScript (`daemon.ts`, `database.ts`, `mcp/server.ts`).
- Do not add a `uvx`/subprocess-based vector store or any other subprocess dependency for search — this plan's Task 4 exists specifically to make that a tested guarantee, not just a habit.
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.
- New DB columns are added via the migration-method pattern already established for `embedding` (`src/core/database.ts`, `migrateEmbeddingColumns`) — a `PRAGMA table_info` check + conditional `ALTER TABLE`, called from `ensureSchema()`. Do not duplicate the column into the base `CREATE TABLE` literal as well (that was done once for `content_hash` before this convention settled; don't repeat it).

---

### Task 1: Deterministic concept tagging on observations

**Files:**
- Create: `src/core/concepts.ts`
- Modify: `src/core/database.ts` (new `concepts` column + migration, wire into `saveObservation`, new `getObservationsByConcept` method)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `extractConcepts(functionName: string, functionArgs?: unknown, compressedText?: string): string[]` (`src/core/concepts.ts`) — pure function, no I/O, mirrors the existing `classifyNoteType` pattern in `src/core/classify.ts` (keyword/pattern heuristic, no LLM call on the hot path).
- Produces: `MemoryDatabase.getObservationsByConcept(projectPath: string | undefined, concept: string, limit?: number): Observation[]`.
- Consumes: nothing from other tasks.

**Scope note:** this task ships the extractor, storage, and a direct query method — it does NOT wire concepts into `searchIndex` scoring or add a new MCP tool for concept-filtered search. That mirrors this project's own precedent from the round-2 plan (the embedding-search primitive shipped storage-only, with `searchIndex` integration explicitly deferred) — ship a tested primitive first, wire it into the primary retrieval path once there's real tagged data to test against.

- [x] **Step 1: Write the failing test for `extractConcepts`**

Add to `test/test-memory.ts`, near the top where other pure-function imports are tested (add the import alongside the existing `classifyNoteType`-style imports):

```typescript
import { extractConcepts } from '../src/core/concepts';
```

```typescript
  // extractConcepts: deterministic tags from file extensions and tool-name
  // categories, no LLM call.
  assert.deepStrictEqual(
    extractConcepts('edit_file', { path: 'src/app.ts' }, undefined).sort(),
    ['file', 'typescript'].sort(),
    'a .ts file edit must tag both the file-op category and the language'
  );
  assert.deepStrictEqual(
    extractConcepts('run_command', { command: 'git commit -m "fix"' }, undefined).sort(),
    ['git'].sort(),
    'a git command must tag the git category'
  );
  assert.deepStrictEqual(
    extractConcepts('run_tests', undefined, 'All 12 tests passed in test/test-memory.ts').sort(),
    ['test', 'typescript'].sort(),
    'concepts must also be extracted from compressed observation text, not just functionArgs'
  );
  assert.deepStrictEqual(extractConcepts('unknown_tool', {}, undefined), [], 'no matching pattern must yield an empty array, never throw');
  console.log('✓ extractConcepts tags file/language/tool-category concepts deterministically');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `Cannot find module '../src/core/concepts'`.

- [x] **Step 3: Write minimal implementation of `extractConcepts`**

Create `src/core/concepts.ts`:

```typescript
const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  cs: 'csharp',
  rb: 'ruby',
  sql: 'sql',
  json: 'json',
  md: 'markdown',
  html: 'html',
  css: 'css'
};

const CATEGORY_RULES: Array<{ tag: string; keywords: string[] }> = [
  { tag: 'git', keywords: ['git ', 'git commit', 'git push', 'git diff', 'git status', 'git log'] },
  { tag: 'test', keywords: ['test', 'assert', 'spec.', '.spec', 'jest', 'mocha'] },
  { tag: 'database', keywords: ['sqlite', 'select ', 'insert into', 'update ', 'create table', 'database', '.db'] },
  { tag: 'network', keywords: ['fetch(', 'http://', 'https://', 'axios', 'api call', 'endpoint'] },
  { tag: 'file', keywords: ['edit_file', 'read_file', 'write_file', 'create_file', 'delete_file'] },
  { tag: 'build', keywords: ['npm run build', 'tsc', 'webpack', 'vite', 'compile'] }
];

const FILE_PATH_PATTERN = /(?:[\w\-./\\]+)\.(\w{1,6})\b/g;

/**
 * Deterministic keyword/pattern heuristic — no LLM call on the observation
 * capture hot path. Mirrors classifyNoteType's approach (src/core/classify.ts)
 * but returns a set of tags instead of a single label.
 */
export function extractConcepts(functionName: string, functionArgs?: unknown, compressedText?: string): string[] {
  const argsStr = functionArgs ? JSON.stringify(functionArgs) : '';
  const haystack = `${functionName} ${argsStr} ${compressedText || ''}`.toLowerCase();
  const tags = new Set<string>();

  let match: RegExpExecArray | null;
  FILE_PATH_PATTERN.lastIndex = 0;
  while ((match = FILE_PATH_PATTERN.exec(haystack)) !== null) {
    const lang = EXTENSION_TO_LANGUAGE[match[1]];
    if (lang) tags.add(lang);
  }

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      tags.add(rule.tag);
    }
  }

  return Array.from(tags).slice(0, 6);
}
```

- [x] **Step 4: Run test to verify `extractConcepts` passes**

Run: `npm run test:unit`
Expected: PASS — `✓ extractConcepts tags file/language/tool-category concepts deterministically`

- [x] **Step 5: Write the failing test for storage + retrieval**

Add to `test/test-memory.ts`:

```typescript
  // Concepts are stored on save and retrievable by tag.
  const conceptSession = db.createSession(projectPath, 'Concept tagging test session');
  const taggedObs = db.saveObservation(conceptSession.id, 'edit_file', { path: 'src/server.ts' }, 'hook');
  const untaggedObs = db.saveObservation(conceptSession.id, 'noop_tool', {}, 'hook');
  const byTag = db.getObservationsByConcept(projectPath, 'typescript', 10);
  assert.ok(byTag.some((o) => o.id === taggedObs.id), 'getObservationsByConcept must return the tagged observation');
  assert.ok(!byTag.some((o) => o.id === untaggedObs.id), 'getObservationsByConcept must not return an observation without that tag');
  console.log('✓ Concepts are persisted on saveObservation and queryable via getObservationsByConcept');
```

- [x] **Step 6: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getObservationsByConcept is not a function`.

- [x] **Step 7: Wire storage into `database.ts`**

Add the migration (in `src/core/database.ts`, alongside `migrateEmbeddingColumns` — copy its exact style):

```typescript
  private migrateConceptsColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(observations)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'concepts')) {
      this.db.exec(`ALTER TABLE observations ADD COLUMN concepts TEXT`);
    }
  }
```

Call it from `ensureSchema()` alongside the other migration calls:

```typescript
    this.migrateEmbeddingColumns();
    this.migrateConceptsColumn();
```

Add the import at the top of `database.ts`:

```typescript
import { extractConcepts } from './concepts';
```

In `saveObservation`, compute and store concepts alongside the existing content-hash dedup check (the concepts are stored on the row that's actually inserted — a deduped repeat returns the existing row untouched, which already carries concepts from its first save):

```typescript
    const stmt = this.db.prepare(`
      INSERT INTO observations (
        id, session_id, function_name, function_args, function_result,
        compressed_data, original_tokens, compressed_tokens, tokens_saved,
        timestamp, status, observation_type, content_hash, concepts
      ) VALUES (@id, @session_id, @function_name, @function_args, @function_result,
        @compressed_data, @original_tokens, @compressed_tokens, @tokens_saved,
        @timestamp, @status, @observation_type, @content_hash, @concepts)
    `);
    stmt.run({
      ...obs,
      content_hash: contentHash,
      concepts: JSON.stringify(extractConcepts(functionName, functionArgs))
    });
```

(This replaces the existing `stmt.run({ ...obs, content_hash: contentHash });` line from the dedup task — same statement, one more bound column.)

Add the query method, placed near `getObservationsForSession`:

```typescript
  getObservationsByConcept(projectPath: string | undefined, concept: string, limit = 20): Observation[] {
    const isAll = !projectPath || projectPath === 'all';
    const norm = isAll ? '' : projectPath!.replace(/\\/g, '/');
    const filterClause = isAll ? '' : "AND (REPLACE(s.project_path, '\\', '/') = ? OR s.project_path = ?)";
    const filterParams = isAll ? [concept, limit] : [concept, norm, projectPath, limit];

    return this.db.prepare(`
      SELECT o.* FROM observations o
      JOIN sessions s ON s.id = o.session_id
      WHERE o.concepts IS NOT NULL
        AND EXISTS (SELECT 1 FROM json_each(o.concepts) WHERE value = ?)
        ${filterClause}
      ORDER BY o.timestamp DESC
      LIMIT ?
    `).all(...filterParams) as Observation[];
  }
```

- [x] **Step 8: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ Concepts are persisted on saveObservation and queryable via getObservationsByConcept`

- [x] **Step 9: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 10: Commit**

```bash
git add src/core/concepts.ts src/core/database.ts test/test-memory.ts
git commit -m "feat: deterministic concept tagging on observations"
```

---

### Task 2: Wire semantic search into `memory_search_index`

**Files:**
- Modify: `src/core/database.ts` (new `mergeIndexEntries` pure method)
- Modify: `src/mcp/server.ts` (`memory_search_index` tool handler, ~line 344-365)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `MemoryDatabase.mergeIndexEntries(resultSets: IndexEntry[][], limit: number): IndexEntry[]` — merges multiple ranked `IndexEntry[]` arrays by `id`, summing scores for an id that appears in more than one set (a hit that matches both keyword and semantic search ranks higher than either alone), then sorts descending and truncates to `limit`.
- Consumes: `MemoryDatabase.searchIndex` (existing, unchanged) and `MemoryDatabase.semanticSearch` (existing, from the round-2 plan) — both already return `IndexEntry[]`, no signature changes to either.
- Consumes (in `server.ts` only): `GeminiClient.embedText(text: string): Promise<Float32Array | null>` (existing, from the round-2 plan).

**Design note:** `MemoryDatabase.searchIndex` stays synchronous and keyword-only — no network dependency enters the DB layer. The async orchestration (computing the query embedding, then calling both search paths and merging) happens in the MCP tool handler, which already owns a `GeminiClient` instance. When `GEMINI_API_KEY` isn't set (this project's default agy-only mode), `embedText` returns `null` immediately with no network attempt, and the merge degrades to keyword-only results — identical to today's behavior, not a regression.

- [x] **Step 1: Write the failing test for `mergeIndexEntries`**

Add to `test/test-memory.ts`:

```typescript
  // mergeIndexEntries: an id present in more than one result set scores
  // higher than appearing in only one, and the merged list is deduplicated.
  const keywordHits: IndexEntry[] = [
    { id: 'obs_1', type: 'observation', title: 'a', snippet: '', date: 1, score: 5 },
    { id: 'obs_2', type: 'observation', title: 'b', snippet: '', date: 2, score: 3 }
  ];
  const semanticHits: IndexEntry[] = [
    { id: 'obs_1', type: 'observation', title: 'a', snippet: '', date: 1, score: 4 },
    { id: 'obs_3', type: 'observation', title: 'c', snippet: '', date: 3, score: 10 }
  ];
  const merged = db.mergeIndexEntries([keywordHits, semanticHits], 10);
  assert.strictEqual(merged.length, 3, 'merge must deduplicate obs_1 into a single entry');
  const obs1Entry = merged.find((e) => e.id === 'obs_1')!;
  assert.strictEqual(obs1Entry.score, 9, 'obs_1 must have its scores summed across both result sets (5 + 4)');
  const obs3Entry = merged.find((e) => e.id === 'obs_3')!;
  assert.strictEqual(obs3Entry.score, 10, 'obs_3 (semantic-only) must keep its own score');
  assert.strictEqual(merged[0].id, 'obs_3', 'the highest single score (10, semantic-only) must sort first, ahead of obs_1\'s summed 9');
  console.log('✓ mergeIndexEntries sums scores for ids found in multiple result sets and sorts by total');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.mergeIndexEntries is not a function`.

- [x] **Step 3: Implement `mergeIndexEntries`**

Add to `src/core/database.ts`, near `searchIndex`:

```typescript
  mergeIndexEntries(resultSets: IndexEntry[][], limit: number): IndexEntry[] {
    const byId = new Map<string, IndexEntry>();
    for (const set of resultSets) {
      for (const entry of set) {
        const existing = byId.get(entry.id);
        if (existing) {
          existing.score += entry.score;
        } else {
          byId.set(entry.id, { ...entry });
        }
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ mergeIndexEntries sums scores for ids found in multiple result sets and sorts by total`

- [x] **Step 5: Wire into the MCP tool handler**

In `src/mcp/server.ts`, replace the `memory_search_index` handler body (~line 352-357):

```typescript
  async ({ projectPath, query, limit }) => {
    try {
      const keywordResults = db.searchIndex(projectPath, query, limit);
      let results = keywordResults;

      const queryVector = await gemini.embedText(query);
      if (queryVector) {
        const semanticResults = db.semanticSearch(projectPath, queryVector, limit);
        results = db.mergeIndexEntries([keywordResults, semanticResults], limit);
      }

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
```

- [x] **Step 6: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 7: Commit**

```bash
git add src/core/database.ts src/mcp/server.ts test/test-memory.ts
git commit -m "feat: merge semantic search results into memory_search_index"
```

---

### Task 3: Custom session titles

**Files:**
- Modify: `src/core/database.ts` (new `custom_title` column + migration, `setSessionTitle` method, `title` fallback logic reused in `searchIndex`)
- Modify: `src/worker/daemon.ts` (`formatSummaryForViewer`, ~line 144-167)
- Modify: `src/mcp/server.ts` (new `memory_set_title` tool)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `MemoryDatabase.setSessionTitle(sessionId: string, title: string): void`.
- Produces: `Session.custom_title?: string` field (interface addition).
- Consumes: nothing from other tasks.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // Custom session titles override the default user_prompt-derived title
  // everywhere a session's display title is read.
  const titleSession = db.createSession(projectPath, 'original prompt text');
  db.setSessionTitle(titleSession.id, 'My Custom Title');
  const reloadedTitleSession = db.getSession(titleSession.id);
  assert.strictEqual(reloadedTitleSession?.custom_title, 'My Custom Title', 'setSessionTitle must persist the override');
  console.log('✓ setSessionTitle persists a custom_title on the session row');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.setSessionTitle is not a function`.

- [x] **Step 3: Write minimal implementation**

Add the `custom_title` field to the `Session` interface (`src/core/database.ts`, in the existing `interface Session { ... }` block):

```typescript
export interface Session {
  id: string;
  project_path: string;
  user_prompt?: string;
  custom_title?: string;
  summary?: string;
  summary_json?: string;
  created_at: number;
  ended_at?: number;
  status: SessionStatus;
  total_observations: number;
  tokens_saved: number;
}
```

Add the migration, alongside the others:

```typescript
  private migrateCustomTitleColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'custom_title')) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN custom_title TEXT`);
    }
  }
```

Call it from `ensureSchema()`:

```typescript
    this.migrateConceptsColumn();
    this.migrateCustomTitleColumn();
```

Add the setter method, near `endSession`:

```typescript
  setSessionTitle(sessionId: string, title: string): void {
    this.db.prepare(`UPDATE sessions SET custom_title = ? WHERE id = ?`).run(title, sessionId);
  }
```

In `searchIndex` (session-entry mapping, the `title:` line inside `sessionEntries`), prefer the override:

```typescript
      return {
        id: s.id,
        type: 'session',
        title: s.custom_title || s.user_prompt || `Session ${new Date(s.created_at).toISOString().split('T')[0]}`,
        snippet,
        date: s.created_at,
        score: this.scoreMatch((s as any).rank, s.created_at, 1.5)
      };
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ setSessionTitle persists a custom_title on the session row`

- [x] **Step 5: Wire into the viewer-facing summary format**

In `src/worker/daemon.ts`, in `formatSummaryForViewer` (~line 158), prefer the override:

```typescript
    request: session.custom_title || session.user_prompt || `Work in ${projectName}`,
```

- [x] **Step 6: Add the MCP tool**

In `src/mcp/server.ts`, add a new tool near `memory_end_session`:

```typescript
server.tool(
  'memory_set_title',
  'Set a custom display title for a session, overriding the auto-derived one shown in search results and the viewer.',
  {
    sessionId: z.string().describe('The session ID to rename'),
    title: z.string().describe('The custom title to display for this session')
  },
  async ({ sessionId, title }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      db.setSessionTitle(sessionId, title);
      return { content: [{ type: 'text' as const, text: `Session ${sessionId} title set to: ${title}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_set_title error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);
```

- [x] **Step 7: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 8: Commit**

```bash
git add src/core/database.ts src/worker/daemon.ts src/mcp/server.ts test/test-memory.ts
git commit -m "feat: add custom session titles via memory_set_title"
```

---

### Task 4: Harden the no-subprocess architecture as a tested guarantee

**Files:**
- Create: `test/test-architecture.ts`
- Create: `ARCHITECTURE.md`
- Modify: `package.json` (add a `test:architecture` script)

**Interfaces:** none — this task adds a regression test and a doc, no runtime code changes.

**Context:** this project already avoids the exact failure class claude-mem's Chroma/`uvx` semantic-search fallback carries — this session independently found and fixed a Windows bug where an unrelated `uvx`-wrapped MCP server (tree-sitter) hung on SIGTERM and blocked the whole IDE's `RefreshMcpServers`, which is why the round-2 plan chose Gemini-API embeddings + in-process cosine similarity over a vector-DB subprocess. That decision is currently enforced by nobody — a future contributor (or a future me) could add `uvx`/`chromadb`/`spawn('python'...)` back in without anything failing until a Windows user hits the same hang again. This task makes the guarantee testable and documented.

- [x] **Step 1: Write the failing test**

Create `test/test-architecture.ts`:

```typescript
import fs from 'fs';
import path from 'path';
import assert from 'assert';

const SRC_ROOT = path.join(__dirname, '..', 'src');
const FORBIDDEN_PATTERNS = [/\buvx\b/, /\bchromadb\b/, /\bchroma-mcp\b/];

function listTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files = files.concat(listTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

async function main() {
  console.log('=== ARCHITECTURE GUARD: no subprocess-based search dependency ===');

  // 1. No forbidden subprocess tooling referenced anywhere in src/.
  const tsFiles = listTsFiles(SRC_ROOT);
  for (const file of tsFiles) {
    const content = fs.readFileSync(file, 'utf-8').toLowerCase();
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not reference a subprocess vector-store tool (matched ${pattern}) — semantic search must stay in-process (Gemini API embeddings + cosine similarity), never a spawned uvx/chromadb subprocess. See ARCHITECTURE.md.`);
    }
  }
  console.log(`✓ No forbidden subprocess tooling found across ${tsFiles.length} source files`);

  // 2. No forbidden dependency declared in package.json.
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const depName of Object.keys(allDeps)) {
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.ok(!pattern.test(depName.toLowerCase()), `package.json must not depend on ${depName} — this project intentionally never adds a subprocess-based vector store.`);
    }
  }
  console.log('✓ No forbidden dependency declared in package.json');

  console.log('=== ALL ARCHITECTURE GUARDS PASSED ===');
}

main().catch((err) => {
  console.error('Architecture guard failed:', err.message);
  process.exit(1);
});
```

- [x] **Step 2: Run test to verify it currently passes (this is a guard, not a bugfix — confirm it's green on the current, already-compliant codebase)**

Run: `npx ts-node test/test-architecture.ts`
Expected: PASS — `=== ALL ARCHITECTURE GUARDS PASSED ===`. If this fails, something in the current codebase already violates the guarantee — stop and report, do not weaken the test to make it pass.

- [x] **Step 3: Add the npm script**

In `package.json`, add alongside the existing `test`/`test:unit` scripts:

```json
    "test:architecture": "ts-node test/test-architecture.ts",
```

- [x] **Step 4: Write the doc**

Create `ARCHITECTURE.md`:

```markdown
# Architecture Decisions

## No subprocess dependency for semantic search

Upstream claude-mem's semantic search fans out to a `uvx`-spawned ChromaDB
subprocess, falling back to keyword search if `uvx`/chroma-mcp is
unavailable. This project deliberately does not do that.

**Why:** this project independently hit and fixed a Windows-specific bug
where an unrelated `uvx`-wrapped MCP server (tree-sitter) hung on SIGTERM
and blocked the whole IDE's `RefreshMcpServers` call — starving every other
configured MCP server, not just the hung one. A second `uvx` child process
for semantic search would reintroduce that exact failure class on the exact
platform (Windows) this project targets first.

**What we do instead:** semantic search (`MemoryDatabase.semanticSearch`,
`src/core/database.ts`) uses the Gemini API's `text-embedding-004` model
(`GeminiClient.embedText`, `src/gemini/client.ts`) to get a vector, stores
it as a BLOB column, and compares via brute-force cosine similarity in JS
at query time. No subprocess, no new dependency — the same
`@google/generative-ai` SDK already used for summarization.

**Trade-off accepted:** embeddings require a real `GEMINI_API_KEY`. When
running through the agy CLI fallback (this project's default when no key
is set — agy has no embedding endpoint, it's a chat CLI), semantic search
silently degrades to keyword-only FTS5 search. This is the same degradation
shape claude-mem itself uses when its Chroma path is unavailable, just with
a different unavailability condition.

**Enforced by:** `test/test-architecture.ts` (`npm run test:architecture`)
fails the build if `uvx`, `chromadb`, or `chroma-mcp` ever appears in `src/`
or in `package.json`'s dependencies. If a future change genuinely needs to
cross this line, that test failing is the signal to have this conversation
again first, not to delete the test.
```

- [x] **Step 5: Run the guard test via the new script**

Run: `npm run test:architecture`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add test/test-architecture.ts ARCHITECTURE.md package.json
git commit -m "test: add architecture guard against reintroducing a subprocess search dependency"
```

---

## Manual Verification

After all four tasks are committed and built, restart the daemon (kill the process on port 37788 so `hook-runner.ts` respawns it with the new build):

1. **Concepts (Task 1):** trigger a real tool call that edits a `.ts` file in a live session, then check `sqlite3 data/*.db "SELECT concepts FROM observations ORDER BY timestamp DESC LIMIT 1"` shows a JSON array containing `"typescript"`.
2. **Semantic search (Task 2):** requires `GEMINI_API_KEY` set. Call `memory_search_index` with a paraphrased query that shares no keywords with a past session's content but is topically related; confirm it now returns that session where it previously returned nothing. Without a key, confirm behavior is unchanged from before this plan (keyword-only).
3. **Custom titles (Task 3):** call `memory_set_title` on an existing session, then call `memory_search_index` with a query matching that session and confirm the returned title is the custom one, not the original prompt.
4. **Architecture guard (Task 4):** run `npm run test:architecture` — confirm it's part of the normal verification routine going forward (mention it in any future CI changes, though wiring it into `.github/workflows/ci.yml` is not part of this plan's scope).
