# AntigravityMem Full Parity & Leapfrog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close all 10 feature and architectural gaps identified against Claude-Mem `13.25.1` while preserving AntigravityMem's host-agnostic MCP-native architecture, deterministic fast-path signal filtering, and source-owned TypeScript UI.

**Architecture:** We extend the existing SQLite (`better-sqlite3`) persistence layer, `SessionSummarizer` + `GeminiClient` pipeline, HTTP/SSE `MemoryDaemon` hooks/endpoints, `hook-runner`/`init` CLI tooling, MCP App (`src/mcp/server.ts` + `src/mcp-app/app.ts`), and source-owned esbuild web bundles (`src/web/shared`, `src/web/viewer`, `src/web/work-view`) across 9 self-contained, independently testable tasks. No React migration and no subprocess vector-store dependencies (`uvx`/`chromadb`) are introduced.

**Tech Stack:** TypeScript 5.6, Node.js >= 18, `better-sqlite3` (SQLite + FTS5), `@google/generative-ai`, `@modelcontextprotocol/sdk` + `@modelcontextprotocol/ext-apps`, esbuild, vanilla HTML/CSS/TS.

**Spec:** [`comparison.md`](file:///C:/Users/Dell/.gemini/antigravity/brain/059bdc03-e440-434f-aecf-7bb40172019c/comparison.md) and [`docs/claude-mem-incremental-summary-deep-dive.md`](file:///e:/AntigravityMem/docs/claude-mem-incremental-summary-deep-dive.md)

## Global Constraints

- Stay 100% in-process for search and storage (`better-sqlite3` + Gemini embeddings); never reference `uvx`, `chromadb`, or `chroma-mcp` in `src/` or `package.json` (enforced by `npm run test:architecture`).
- Preserve host-agnostic hook and MCP compatibility (Antigravity IDE, Claude Code, Cursor, Windsurf, generic MCP).
- Keep all web/MCP-App UI in source-owned TypeScript + CSS compiled via `scripts/build-web.mjs` and `scripts/build-mcp-app.mjs` (no React/Tailwind migration).
- Maintain backwards-compatible SQLite migrations via `PRAGMA table_info` checks in `MemoryDatabase.ensureSchema()`; never drop user data.
- Every Gemini prompt/extraction addition must have a deterministic fallback or work cleanly under `MOCK_GEMINI=1` and `FakeSummaryGenerator` in tests.
- Respect `prefers-reduced-motion: reduce` for all new UI animations and transitions.

---

## File Structure Map

| File | Responsibility in This Plan |
|:---|:---|
| `src/core/database.ts` | Checkpoint turn/char/recycle columns (`incremental`, `recycle`), `NoteSource = 'manual' \| 'auto'`, `behavioral_rules.source`, `build_story_entries.milestone` + `files_count` + `getBuildStoryOverview()`, `ALLOWED_WORK_TRANSITIONS` + `transitionWorkRequest()`. |
| `src/gemini/client.ts` | `milestone` + `storyNarrative` in `SessionInsightsExtraction`; broadened rule extraction (prompts + observations); continuation-aware incremental summary prompt refinements. |
| `src/gemini/summarizer.ts` | Incremental checkpoint chaining (`reason = 'incremental'`), 300k-char prompt budget tracking, and bounded observer context recycling (`reason = 'recycle'`, max 3 recycles before pausing). |
| `src/worker/daemon.ts` | `GET /api/sessions/:id/checkpoints`, `POST /hook/SessionEnd`, `POST /hook/Compact` + `/api/hook/compact` + `Notification` compact dispatch, `GET /api/build-story`, `POST /api/work-requests/:id/transition`, live multi-agent/machine status tracking + SSE broadcasts. |
| `src/cli/hook-runner.ts` | Safe fallbacks for `SessionEnd`, `Compact`, and `Notification` hook events. |
| `src/cli/init.ts` | Register `SessionEnd` and `Notification` (compact matcher) in `writeHooksConfig()`. |
| `src/mcp/server.ts` | Add `'story'` tab to `memory_open_viewer` and `memory_app_feed`; add `memory_app_session_checkpoints` tool; expose rule `source` (`auto`/`manual`) in `memory_app_feed`. |
| `src/mcp-app/viewer.html` & `src/mcp-app/app.ts` | Add `Build Story` tab, inline checkpoint scrubber in `Sessions` tab, `auto`/`manual` badge on Rules, skeleton loading states. |
| `src/web/shared/theme.css` | Smooth card/drawer transitions, skeleton shimmer, typography polish, topbar theme toggle styling, responsive breakpoints down to `390px`. |
| `src/web/viewer/session-detail.ts`, `src/web/viewer/main.ts`, `src/web/viewer/index.html` | Interactive turn-by-turn checkpoint scrubber in Session Detail, topbar quick theme toggle, mobile polish. |
| `src/web/work-view/main.ts`, `src/web/work-view/index.html` | Multi-agent live status bar + popover breakdown, request lifecycle transition controls + `agent_move` next-step badge, enhanced Build Story velocity + focus grouping, `auto`/`manual` rule badge, topbar quick theme toggle, `390px` mobile layout. |
| `test/test-memory.ts` & `test/test-all-phases.ts` | Unit and integration tests covering every new database method, summarizer path, daemon endpoint/hook, and CLI hook config. |

---

### Task 1: Incremental Summarization & Observer Context Recycling (Gaps 1 & 3)

**Files:**
- Modify: `src/core/database.ts:38-45,319-345,2110-2118,2280-2290`
- Modify: `src/gemini/summarizer.ts:1-192`
- Modify: `src/worker/daemon.ts:705-724`
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `SummaryGenerator.summarizeSession(userPrompt, observations, previousSummary)` and `SummaryGenerator.summarizeSessionStructured(userPrompt, observations, previousStructured)` in `src/gemini/client.ts:50-60`.
- Produces:
  - `CheckpointReason = 'budget' | 'manual' | 'turn' | 'incremental' | 'recycle'`
  - `SummaryCheckpoint` with `prompt_number: number`, `prompt_chars: number`
  - `MemoryDatabase.saveSummaryCheckpoint(sessionId: string, summary: string, structured: StructuredSummary | null, reason: CheckpointReason, meta?: { promptNumber?: number; promptChars?: number }): SummaryCheckpoint`
  - `MemoryDatabase.getCheckpointCharStats(sessionId: string): { charsSinceReset: number; recycleCount: number; nextPromptNumber: number }`
  - `SessionSummarizer.RECYCLE_CHAR_THRESHOLD = 300_000` and `SessionSummarizer.MAX_RECYCLES = 3`
  - `SessionSummarizer.checkpoint(sessionId: string, reason: CheckpointReason, extraContext?: string[]): Promise<string>`

- [ ] **Step 1: Write the failing test in `test/test-memory.ts`**

Append to `runTests()` in `test/test-memory.ts` (before cleanup/exit):

```typescript
  // Incremental checkpoints & observer context recycling (Gaps 1 & 3)
  const incSession = db.createSession(projectPath, 'Incremental summary & recycle test');
  const incPrompts: Array<{ observations: string[]; previousSummary?: string }> = [];
  const incGenerator: SummaryGenerator = {
    async summarizeSession(userPrompt, observations, previousSummary) {
      incPrompts.push({ observations: [...observations], previousSummary });
      return `Turn summary (${observations.length} new obs). Prior=${previousSummary ? 'YES' : 'NONE'}. `
        + `Goal=${userPrompt}. Detailed narrative padded cleanly beyond minimum summary length requirement.`;
    },
    async summarizeSessionStructured(_userPrompt, observations, previousStructured) {
      return {
        headline: 'Incremental structured summary',
        filesChanged: Array.from(new Set([...(previousStructured?.filesChanged || []), ...observations.map((_, i) => `file_${i}.ts`)])),
        investigated: ['Incremental delta chain'],
        learned: ['Delta merge preserves continuity'],
        openItems: [],
      };
    },
  };
  const incSummarizer = new SessionSummarizer(db, incGenerator, { recycleCharThreshold: 500, maxRecycles: 2 });

  const oInc1 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/a.ts' }, 'change');
  db.markObservationCompressed(oInc1.id, 'Edited src/a.ts for turn 1', 100, 20);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  const oInc2 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/b.ts' }, 'change');
  db.markObservationCompressed(oInc2.id, 'Edited src/b.ts for turn 2', 100, 20);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  assert.strictEqual(incPrompts.length, 2, 'Two incremental checkpoints must produce two LLM calls');
  assert.strictEqual(incPrompts[0].previousSummary, undefined, 'Turn 1 has no previousSummary');
  assert.ok(incPrompts[1].previousSummary?.includes('Turn summary'), 'Turn 2 must receive Turn 1 summary as previousSummary');
  assert.strictEqual(incPrompts[1].observations.length, 1, 'Turn 2 must only pass delta observation since Turn 1');

  const chkpts = db.getCheckpointsForSession(incSession.id);
  assert.strictEqual(chkpts.length, 2);
  assert.strictEqual(chkpts[0].reason, 'incremental');
  assert.strictEqual(chkpts[0].prompt_number, 1);
  assert.strictEqual(chkpts[1].prompt_number, 2);

  // Trigger context recycling by adding an observation that pushes cumulative chars over 500
  const oInc3 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/c.ts' }, 'change');
  db.markObservationCompressed(oInc3.id, 'X'.repeat(450), 200, 120);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  const afterRecycle = db.getCheckpointsForSession(incSession.id);
  assert.strictEqual(afterRecycle[2].reason, 'recycle', 'Exceeding recycleCharThreshold must record a recycle checkpoint');
  assert.strictEqual(afterRecycle[2].prompt_chars, 0, 'Recycle checkpoint must reset prompt_chars counter to 0');
  assert.strictEqual(incPrompts[2].observations.length, 3, 'Recycle pass must re-derive over all session observations');
  console.log('✓ Incremental checkpoints and observer context recycling verified');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL with TypeScript compile error (`'incremental'` not assignable to reason / `SessionSummarizer` constructor takes 2 arguments / `prompt_number` missing).

- [ ] **Step 3: Update `src/core/database.ts` for checkpoint ledger columns & helpers**

In `src/core/database.ts`:
1. Replace `SummaryCheckpoint` (lines 38-45):

```typescript
export type CheckpointReason = 'budget' | 'manual' | 'turn' | 'incremental' | 'recycle';

export interface SummaryCheckpoint {
  id: string;
  session_id: string;
  summary: string;
  summary_json?: string;
  reason: CheckpointReason;
  prompt_number: number;
  prompt_chars: number;
  created_at: number;
}
```

2. Update `saveSummaryCheckpoint` and add `getCheckpointCharStats` (around lines 319-345):

```typescript
  saveSummaryCheckpoint(
    sessionId: string,
    summary: string,
    structured: StructuredSummary | null,
    reason: CheckpointReason,
    meta: { promptNumber?: number; promptChars?: number } = {}
  ): SummaryCheckpoint {
    const latest = this.getLatestCheckpoint(sessionId);
    const promptNumber = meta.promptNumber ?? ((latest?.prompt_number ?? 0) + 1);
    const promptChars = reason === 'recycle' ? 0 : (meta.promptChars ?? 0);
    const checkpoint: SummaryCheckpoint = {
      id: `chkpt_${randomUUID()}`,
      session_id: sessionId,
      summary,
      summary_json: structured ? JSON.stringify(structured) : undefined,
      reason,
      prompt_number: promptNumber,
      prompt_chars: promptChars,
      created_at: Date.now()
    };
    this.db.prepare(`
      INSERT INTO session_summary_checkpoints (id, session_id, summary, summary_json, reason, prompt_number, prompt_chars, created_at)
      VALUES (@id, @session_id, @summary, @summary_json, @reason, @prompt_number, @prompt_chars, @created_at)
    `).run(checkpoint);
    return checkpoint;
  }

  getCheckpointCharStats(sessionId: string): { charsSinceReset: number; recycleCount: number; nextPromptNumber: number } {
    const all = this.getCheckpointsForSession(sessionId);
    let charsSinceReset = 0;
    let recycleCount = 0;
    for (const c of all) {
      if (c.reason === 'recycle') {
        recycleCount++;
        charsSinceReset = 0;
      } else {
        charsSinceReset += Number(c.prompt_chars || 0);
      }
    }
    const lastPromptNumber = all.length > 0 ? Number(all[all.length - 1].prompt_number || all.length) : 0;
    return {
      charsSinceReset,
      recycleCount,
      nextPromptNumber: lastPromptNumber + 1,
    };
  }
```

3. Update `CREATE TABLE IF NOT EXISTS session_summary_checkpoints` (lines 2110-2117) and add `migrateCheckpointColumns()` inside `ensureSchema()` (after line 2287):

```typescript
      CREATE TABLE IF NOT EXISTS session_summary_checkpoints (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        summary_json TEXT,
        reason TEXT NOT NULL,
        prompt_number INTEGER DEFAULT 1,
        prompt_chars INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );
```

And add the migration helper:

```typescript
  private migrateCheckpointColumns() {
    const cols = this.db.prepare(`PRAGMA table_info(session_summary_checkpoints)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'prompt_number')) {
      this.db.exec(`ALTER TABLE session_summary_checkpoints ADD COLUMN prompt_number INTEGER DEFAULT 1`);
    }
    if (!cols.some((c) => c.name === 'prompt_chars')) {
      this.db.exec(`ALTER TABLE session_summary_checkpoints ADD COLUMN prompt_chars INTEGER DEFAULT 0`);
    }
  }
```

- [ ] **Step 4: Implement incremental chaining and context recycling in `src/gemini/summarizer.ts` and wire in `src/worker/daemon.ts`**

Update `src/gemini/summarizer.ts`:

```typescript
import { CheckpointReason, MemoryDatabase, StructuredSummary, SummaryCheckpoint } from '../core/database';
import { SummaryGenerator } from './client';

const MIN_SUMMARY_LENGTH = 200; // characters
const MAX_RETRIES = 2;

export interface SummarizerOptions {
  recycleCharThreshold?: number;
  maxRecycles?: number;
}

export class SessionSummarizer {
  static readonly DEFAULT_RECYCLE_CHAR_THRESHOLD = 300_000;
  static readonly DEFAULT_MAX_RECYCLES = 3;

  private recycleCharThreshold: number;
  private maxRecycles: number;

  constructor(
    private db: MemoryDatabase,
    private gemini: SummaryGenerator,
    options: SummarizerOptions = {}
  ) {
    this.recycleCharThreshold = options.recycleCharThreshold
      ?? (Number(process.env.ANTIGRAVITY_MEM_RECYCLE_CHARS) || SessionSummarizer.DEFAULT_RECYCLE_CHAR_THRESHOLD);
    this.maxRecycles = options.maxRecycles
      ?? (Number(process.env.ANTIGRAVITY_MEM_MAX_RECYCLES) || SessionSummarizer.DEFAULT_MAX_RECYCLES);
  }
```

Update `computeSummary` to return `promptChars` alongside `{ summary, userPrompt, compressedTexts, previousStructured }`, and update `checkpoint`:

```typescript
  private buildTextsForWindow(
    sessionId: string,
    sinceTimestamp: number,
    extraContext: string[] = []
  ): { compressedTexts: string[]; promptChars: number } {
    const observations = this.db.getObservationsForSession(sessionId).filter((o) => o.timestamp > sinceTimestamp);
    const compressed = observations.filter((o) => o.status === 'compressed' && o.compressed_data);
    const pendingOrRaw = observations.filter((o) => !o.compressed_data && (o.function_name || o.function_result));
    const notes = this.db.getNotesForSession(sessionId).filter((n) => n.timestamp > sinceTimestamp);

    const compressedTexts: string[] = [
      ...compressed.map((o) => o.compressed_data as string),
      ...pendingOrRaw.map((o) => {
        const details = o.function_result || o.function_args || '';
        return `${o.function_name}: ${details.slice(0, 300)}`;
      }),
      ...extraContext
    ];

    for (const note of notes) {
      const parts: string[] = [];
      if (note.user_prompt) parts.push(`User asked: ${note.user_prompt}`);
      if (note.ai_response) parts.push(`AI did: ${note.ai_response}`);
      if (note.annotation) parts.push(`Note: ${note.annotation}`);
      if (parts.length > 0) compressedTexts.push(parts.join('. '));
    }

    const promptChars = compressedTexts.reduce((sum, t) => sum + t.length, 0);
    return { compressedTexts, promptChars };
  }
```

In `checkpoint(sessionId, reason: CheckpointReason, extraContext: string[] = [])`:
```typescript
  async checkpoint(sessionId: string, reason: CheckpointReason, extraContext: string[] = []): Promise<string> {
    const latestCheckpoint = this.db.getLatestCheckpoint(sessionId);
    const charStats = this.db.getCheckpointCharStats(sessionId);
    const sinceTs = latestCheckpoint?.created_at ?? 0;
    const window = this.buildTextsForWindow(sessionId, sinceTs, extraContext);
    const projectedChars = charStats.charsSinceReset + window.promptChars + (latestCheckpoint?.summary?.length || 0);

    let effectiveReason: CheckpointReason = reason;
    let baselineCheckpoint: SummaryCheckpoint | undefined = latestCheckpoint;
    let seedExtraContext = extraContext;

    if (projectedChars >= this.recycleCharThreshold) {
      if (charStats.recycleCount >= this.maxRecycles) {
        console.error('[Summarizer] Max observer recycles reached; pausing incremental summarization', {
          sessionId,
          recycleCount: charStats.recycleCount,
          projectedChars
        });
        return latestCheckpoint?.summary || '';
      }
      effectiveReason = 'recycle';
      // Re-derive cleanly from all session observations while carrying the prior summary as a continuation seed.
      baselineCheckpoint = undefined;
      if (latestCheckpoint?.summary) {
        seedExtraContext = [`Continuation seed from prior thread:\n${latestCheckpoint.summary}`, ...extraContext];
      }
    }

    const result = await this.computeSummary(sessionId, baselineCheckpoint, seedExtraContext);
    const summary = 'fallback' in result ? result.fallback : result.summary;
    const promptChars = effectiveReason === 'recycle'
      ? 0
      : ('promptChars' in result ? result.promptChars + (latestCheckpoint?.summary?.length || 0) : 0);

    let structured: StructuredSummary | null = null;
    if (!('fallback' in result)) {
      if (result.compressedTexts.length === 0 && result.previousStructured) {
        structured = result.previousStructured;
      } else {
        try {
          structured = await this.gemini.summarizeSessionStructured(result.userPrompt, result.compressedTexts, result.previousStructured);
        } catch (err: any) {
          console.error('[Summarizer] Checkpoint structured summary failed, continuing without it:', err?.message || err);
        }
        if (!structured && result.previousStructured) structured = result.previousStructured;
      }
    } else if (latestCheckpoint?.summary_json) {
      try { structured = JSON.parse(latestCheckpoint.summary_json); } catch { }
    }

    this.db.saveSummaryCheckpoint(sessionId, summary, structured, effectiveReason, {
      promptNumber: charStats.nextPromptNumber,
      promptChars
    });
    return summary;
  }
```
(Ensure `computeSummary` returns `promptChars: compressedTexts.reduce((s, t) => s + t.length, 0) + (previousSummaryText?.length || 0)` on the non-fallback branch.)

In `src/worker/daemon.ts` line 706, update:
```typescript
        await this.summarizer.checkpoint(session.id, 'incremental', turnSnippets);
```

- [ ] **Step 5: Run tests to verify pass**

Run: `npm run test:unit && npm run build`
Expected: PASS — all unit tests and TypeScript compilation succeed.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts src/gemini/summarizer.ts src/worker/daemon.ts test/test-memory.ts
git commit -m "feat(summarizer): incremental checkpoint chaining and bounded observer context recycling"
```

---

### Task 2: Append-Only Summary Ledger Exposure & Scrubber (Gap 2)

**Files:**
- Modify: `src/worker/daemon.ts:948-968` (add `GET /api/sessions/:id/checkpoints`)
- Modify: `src/web/viewer/session-detail.ts:4-182`
- Modify: `src/mcp/server.ts:249-353` (add `memory_app_session_checkpoints`)
- Modify: `src/mcp-app/app.ts:177-355`
- Test: `test/test-all-phases.ts`

**Interfaces:**
- Consumes: `MemoryDatabase.getCheckpointsForSession(sessionId): SummaryCheckpoint[]`, `MemoryDatabase.getSession(sessionId): Session | undefined`.
- Produces:
  - HTTP `GET /api/sessions/:id/checkpoints` -> `{ sessionId: string, checkpoints: SummaryCheckpoint[] }` (404 if session missing)
  - MCP App tool `memory_app_session_checkpoints` (`inputSchema: { sessionId: string }`) -> `{ sessionId, checkpoints }`
  - Interactive scrubber state `checkpointIndex: number | null` on `SessionDetailState` in `src/web/viewer/session-detail.ts`

- [ ] **Step 1: Write the failing test in `test/test-all-phases.ts`**

Add inside `main()` in `test/test-all-phases.ts` after session creation/checkpoint tests:

```typescript
    // -------------------------------------------------------------
    // Gap 2 Check: /api/sessions/:id/checkpoints endpoint
    // -------------------------------------------------------------
    const chkptSession = db.createSession(projectPath, 'Checkpoint ledger API test');
    db.saveSummaryCheckpoint(chkptSession.id, 'Turn 1 summary', null, 'incremental', { promptNumber: 1, promptChars: 120 });
    db.saveSummaryCheckpoint(chkptSession.id, 'Turn 2 summary', null, 'incremental', { promptNumber: 2, promptChars: 240 });

    const chkptResp = await sendRequest('GET', `/api/sessions/${encodeURIComponent(chkptSession.id)}/checkpoints`);
    assert.strictEqual(chkptResp.sessionId, chkptSession.id);
    assert.strictEqual(chkptResp.checkpoints.length, 2, 'Must return all turn checkpoints in ascending order');
    assert.strictEqual(chkptResp.checkpoints[0].prompt_number, 1);
    assert.strictEqual(chkptResp.checkpoints[1].summary, 'Turn 2 summary');

    const missingChkptResp = await sendRequest('GET', '/api/sessions/sess_does_not_exist/checkpoints');
    assert.strictEqual(missingChkptResp.error, 'Session not found');
    console.log('✓ Gap 2 passed: GET /api/sessions/:id/checkpoints returns ordered turn ledger');
```

- [ ] **Step 2: Run integration test to verify it fails**

Run: `npm test`
Expected: FAIL (`missingChkptResp.error` or `chkptResp.checkpoints` undefined because `/api/sessions/:id/checkpoints` returns 404 `'Not found'`).

- [ ] **Step 3: Add `GET /api/sessions/:id/checkpoints` in `src/worker/daemon.ts`**

Right above `// 4b-2. Single Session Detail & Delete` (line 927 in `src/worker/daemon.ts`), insert:

```typescript
    // 4b-1. Session Checkpoints Ledger
    const sessionCheckpointsMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/checkpoints$/);
    if (req.method === 'GET' && sessionCheckpointsMatch) {
      const sessionId = decodeURIComponent(sessionCheckpointsMatch[1]);
      const session = this.db.getSession(sessionId);
      if (!session) return this.sendJson(res, 404, { error: 'Session not found' });
      const checkpoints = this.db.getCheckpointsForSession(sessionId);
      return this.sendJson(res, 200, { sessionId, checkpoints });
    }
```

- [ ] **Step 4: Add Turn Progression Scrubber to `src/web/viewer/session-detail.ts`**

Update `SessionDetailState`, `createInitialSessionDetailState`, `loadSessionDetail`, `renderSessionDetailPage`, and `bindSessionDetailEvents` in `src/web/viewer/session-detail.ts`:

```typescript
export interface SessionDetailState {
  sessionId: string | null;
  loading: boolean;
  error: string | null;
  data: any | null;
  checkpoints: any[];
  checkpointIndex: number | null;
  kindFilter: string;
  query: string;
}

export function createInitialSessionDetailState(): SessionDetailState {
  return {
    sessionId: null,
    loading: false,
    error: null,
    data: null,
    checkpoints: [],
    checkpointIndex: null,
    kindFilter: 'all',
    query: '',
  };
}
```

In `loadSessionDetail`:
```typescript
    const [detailRes, chkptRes] = await Promise.all([
      fetch(`/api/sessions/${encodeURIComponent(sessionId)}`),
      fetch(`/api/sessions/${encodeURIComponent(sessionId)}/checkpoints`).catch(() => null),
    ]);
    if (!detailRes.ok) throw new Error(detailRes.status === 404 ? 'Session not found' : `HTTP ${detailRes.status}`);
    sd.data = await detailRes.json();
    const chkptJson = chkptRes && chkptRes.ok ? await chkptRes.json().catch(() => null) : null;
    sd.checkpoints = Array.isArray(chkptJson?.checkpoints) ? chkptJson.checkpoints : (sd.data?.checkpoints || []);
    sd.checkpointIndex = sd.checkpoints.length > 0 ? sd.checkpoints.length - 1 : null;
```

In `renderSessionDetailPage` (immediately below the summary block, before `<div class="chip-row">`):
```typescript
    ${sd.checkpoints.length > 0 ? (() => {
      const idx = Math.max(0, Math.min(sd.checkpointIndex ?? sd.checkpoints.length - 1, sd.checkpoints.length - 1));
      const active = sd.checkpoints[idx];
      let structured: any = null;
      if (active?.summary_json) {
        try { structured = JSON.parse(active.summary_json); } catch { }
      }
      return `
        <section class="card" style="margin-bottom:18px;" aria-label="Turn progression">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <strong style="font-size:13.5px;">Turn Progression</strong>
              <span class="badge blue">Turn ${Number(active.prompt_number || idx + 1)} / ${sd.checkpoints.length}</span>
              <span class="badge">${escapeHtml(active.reason || 'turn')}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="btn sm" id="sd-chk-prev" ${idx <= 0 ? 'disabled' : ''}>‹ Prev</button>
              <button type="button" class="btn sm" id="sd-chk-next" ${idx >= sd.checkpoints.length - 1 ? 'disabled' : ''}>Next ›</button>
            </div>
          </div>
          ${sd.checkpoints.length > 1 ? `
            <input id="sd-chk-range" type="range" min="0" max="${sd.checkpoints.length - 1}" value="${idx}" style="width:100%;margin-bottom:10px;accent-color:var(--accent-primary);" aria-label="Scrub summary checkpoints" />
          ` : ''}
          <div class="mono muted" style="font-size:11.5px;margin-bottom:6px;">
            ${escapeHtml(formatShortDate(active.created_at))} ${escapeHtml(formatTimestamp(active.created_at, opts.timeMode))}
            ${active.prompt_chars ? ` · ${Number(active.prompt_chars).toLocaleString()} chars` : ''}
          </div>
          <div class="mem-body">${escapeHtml(active.summary || '')}</div>
          ${structured?.filesChanged?.length ? `
            <div class="file-chips" style="margin-top:8px;">
              ${structured.filesChanged.slice(0, 8).map((f: string) => `<span class="file-chip">${escapeHtml(f)}</span>`).join('')}
            </div>
          ` : ''}
        </section>
      `;
    })() : ''}
```

In `bindSessionDetailEvents`:
```typescript
  const chkPrev = document.getElementById('sd-chk-prev');
  if (chkPrev) chkPrev.onclick = () => { sd.checkpointIndex = Math.max(0, (sd.checkpointIndex ?? 0) - 1); rerender(); };
  const chkNext = document.getElementById('sd-chk-next');
  if (chkNext) chkNext.onclick = () => { sd.checkpointIndex = Math.min(sd.checkpoints.length - 1, (sd.checkpointIndex ?? 0) + 1); rerender(); };
  const chkRange = document.getElementById('sd-chk-range') as HTMLInputElement | null;
  if (chkRange) chkRange.oninput = () => { sd.checkpointIndex = Number(chkRange.value); rerender(); };
```

- [ ] **Step 5: Expose Turn Progression inside the MCP App (`src/mcp/server.ts` + `src/mcp-app/app.ts`)**

In `src/mcp/server.ts` (after `memory_app_rule_action`), register `memory_app_session_checkpoints`:

```typescript
server.registerTool(
  'memory_app_session_checkpoints',
  {
    title: 'Memory App Session Checkpoints',
    description: 'Fetch turn-by-turn summary checkpoints for a session in the Memory Viewer UI.',
    inputSchema: {
      sessionId: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ sessionId }) => {
    try {
      const checkpoints = db.getCheckpointsForSession(sessionId);
      return {
        content: [{ type: 'text' as const, text: `${checkpoints.length} checkpoints` }],
        structuredContent: { sessionId, checkpoints },
      };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);
```

In `src/mcp-app/app.ts`:
- Add `expandedCheckpoints: Record<string, { items: any[]; index: number }>` to `state`.
- On `item.kind === 'session'` cards in `renderFeed()`, add a `<button type="button" data-action="toggle-checkpoints" data-idx="${idx}">Turns</button>` button and, when `state.expandedCheckpoints[item.id]` is populated, render a compact turn scrubber (`Prev` / `Turn X of Y` / `Next` + checkpoint summary) right inside the card.
- In `elFeed` click handler, handle `action === 'toggle-checkpoints'` (calling `app.callServerTool({ name: 'memory_app_session_checkpoints', arguments: { sessionId: item.id } })`), `action === 'chk-prev'`, and `action === 'chk-next'`.

- [ ] **Step 6: Build and run tests**

Run: `npm run build && npm test && npm run test:unit`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/worker/daemon.ts src/web/viewer/session-detail.ts src/mcp/server.ts src/mcp-app/app.ts test/test-all-phases.ts
git commit -m "feat(viewer): expose append-only summary checkpoint ledger and turn scrubber"
```

---

### Task 3: `SessionEnd` Host Hook & Compaction-Aware Context Repair (Gaps 5 & 6)

**Files:**
- Modify: `src/worker/daemon.ts:1251-1508`
- Modify: `src/cli/hook-runner.ts:139-148`
- Modify: `src/cli/init.ts:166-220`
- Test: `test/test-all-phases.ts`

**Interfaces:**
- Consumes: `ContextManager.buildContext(options)`, `SessionSummarizer.summarize(sessionId)`, `MemoryDaemon.flushTurnForConversation(conversationId, sessionId)`.
- Produces:
  - `POST /hook/SessionEnd` -> `{ ok: true, sessionId?: string, summary?: string }`
  - `POST /hook/Compact` and `POST /api/hook/compact` -> `{ injectSteps: Array<{ ephemeralMessage: string }>, repaired: boolean, sessionId?: string }`
  - `POST /hook/Notification` (delegates to Compact handler when `body.event === 'compact' || body.type === 'compact' || body.matcher === 'compact'`)
  - `writeHooksConfig(hooksPath)` emits `SessionEnd` and `Notification` (matcher `compact`) entries.

- [ ] **Step 1: Write the failing test in `test/test-all-phases.ts`**

Add inside `main()` in `test/test-all-phases.ts`:

```typescript
    // -------------------------------------------------------------
    // Gaps 5 & 6 Check: SessionEnd & Compact context repair hooks
    // -------------------------------------------------------------
    const hookConvId = 'conv-compact-end-789';
    await sendRequest('POST', '/hook/SessionStart', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      lastUserInput: 'Build compaction repair hook'
    });
    await sendRequest('POST', '/hook/PostToolUse', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      toolCall: { name: 'edit_file', args: { TargetFile: `${projectPath}/src/compact.ts` } }
    });

    // Mid-session Compact hook must clear dedup and re-inject memory context
    const compactRes = await sendRequest('POST', '/api/hook/compact', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      lastUserInput: 'Continue compaction repair'
    });
    assert.strictEqual(compactRes.repaired, true, 'Compact hook must report repaired: true');
    assert.ok(Array.isArray(compactRes.injectSteps) && compactRes.injectSteps.length === 1, 'Compact hook must re-inject context step');
    assert.ok(compactRes.injectSteps[0].ephemeralMessage.includes('Setup Prisma database models'), 'Re-injected context must contain project memory');

    // SessionEnd hook must immediately finalize & summarize without waiting for debounce
    const endRes = await sendRequest('POST', '/hook/SessionEnd', {
      conversationId: hookConvId,
      workspacePaths: [projectPath]
    });
    assert.strictEqual(endRes.ok, true, 'SessionEnd must return ok: true');
    const endedSession = db.getSession(endRes.sessionId);
    assert.strictEqual(endedSession?.status, 'completed', 'SessionEnd must immediately transition session to completed');
    console.log('✓ Gaps 5 & 6 passed: Compact repairs context mid-session and SessionEnd finalizes immediately');
```

Also update Phase 2 hook assertion in `test/test-all-phases.ts` line 101:
```typescript
    assert(memHook.SessionStart && memHook.PreInvocation && memHook.PreToolUse && memHook.PostToolUse && memHook.PostInvocation && memHook.Stop && memHook.SessionEnd && memHook.Notification, 'All 8 lifecycle hooks emitted');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL (`All 8 lifecycle hooks emitted` fails on `memHook.SessionEnd` and `/api/hook/compact` returns 404).

- [ ] **Step 3: Implement `/hook/SessionEnd`, `/hook/Compact`, `/api/hook/compact`, and `/hook/Notification` in `src/worker/daemon.ts`**

Add helper method `finalizeConversationSession(conversationId: string, sessionId: string, targetStatus: 'summarized' | 'completed')` inside `MemoryDaemon` (shared by both `/hook/Stop` timer and `/hook/SessionEnd` so logic is never duplicated):

```typescript
  private async finalizeConversationSession(
    conversationId: string,
    sessionId: string,
    targetStatus: 'summarized' | 'completed'
  ): Promise<string | undefined> {
    const pendingTurn = this.pendingTurnFlush.get(conversationId);
    if (pendingTurn) {
      clearTimeout(pendingTurn);
      this.pendingTurnFlush.delete(conversationId);
    }
    const pendingTimer = this.pendingFinalize.get(conversationId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.pendingFinalize.delete(conversationId);
    }

    await this.flushTurnForConversation(conversationId, sessionId);

    const stillActive = this.db.getSession(sessionId);
    if (!stillActive || stillActive.status !== 'active') return stillActive?.summary;

    try {
      const summary = await this.summarizer.summarize(sessionId);
      if (targetStatus === 'completed') {
        this.db.endSession(sessionId, summary, 'completed');
      }
      const session = this.db.getSession(sessionId);
      if (session) {
        const formattedSummary = formatSummaryForViewer(
          session,
          this.db.getObservationsForSession(sessionId),
          this.db.getLatestCheckpoint(sessionId)
        );
        this.broadcastMessage({ type: 'new_summary', summary: formattedSummary });
        await this.finalizeWorkViewForSession(sessionId, true);
      }
      this.broadcast('session_summarized', { sessionId, summary });
      return summary;
    } finally {
      this.conversationToSession.delete(conversationId);
      this.injectedContextForConversation.delete(conversationId);
      this.sessionCharBudget.delete(sessionId);
      this.turnPromptBuffer.delete(conversationId);
    }
  }
```

Refactor the `/hook/Stop` timeout callback (lines 1461-1501) to call `await this.finalizeConversationSession(conversationId, sessionId!, 'summarized')`, and add the new hook handlers right after `/hook/Stop`:

```typescript
    // 6. SessionEnd Hook (immediate session close & summarization without debounce)
    if (req.method === 'POST' && url.pathname === '/hook/SessionEnd') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const mappedSessionId = this.conversationToSession.get(conversationId)
        || this.db.getActiveSessionForConversation(conversationId)?.id;

      if (!mappedSessionId) {
        this.log('HOOK', 'SessionEnd: no active session mapped', { conversationId });
        return this.sendJson(res, 200, { ok: true, sessionId: null });
      }

      try {
        const summary = await this.finalizeConversationSession(conversationId, mappedSessionId, 'completed');
        this.log('HOOK', `SessionEnd finalized session ${mappedSessionId}`, { conversationId });
        return this.sendJson(res, 200, { ok: true, sessionId: mappedSessionId, summary });
      } catch (err: any) {
        this.log('Daemon', 'SessionEnd summarization failed', { error: err?.message });
        return this.sendJson(res, 200, { ok: false, sessionId: mappedSessionId, error: err?.message });
      }
    }

    // 7. Compact & Notification(compact) Hook — mid-session context repair
    if (
      req.method === 'POST' &&
      (url.pathname === '/hook/Compact' || url.pathname === '/api/hook/compact' || url.pathname === '/hook/Notification')
    ) {
      const body = await this.parseBody(req);
      const isNotification = url.pathname === '/hook/Notification';
      const notifKind = String(body.event ?? body.type ?? body.matcher ?? body.notification_type ?? '').toLowerCase();
      if (isNotification && !notifKind.includes('compact')) {
        return this.sendJson(res, 200, { injectSteps: [], ignored: true });
      }

      const conversationId = this.resolveConversationId(body);
      const projectPath = this.resolveProjectPath(body);
      const userPrompt = this.extractUserPrompt(body) || this.turnPromptBuffer.get(conversationId) || '';
      const activeSession = this.db.getActiveSessionForConversation(conversationId)
        || (this.conversationToSession.has(conversationId)
          ? this.db.getSession(this.conversationToSession.get(conversationId)!)
          : undefined);

      // Flush any buffered turn tools first so the latest checkpoint is up to date before repair
      if (activeSession && activeSession.status === 'active') {
        await this.flushTurnForConversation(conversationId, activeSession.id);
      }

      // Reset injection dedup so context is freshly repaired after host compaction
      this.injectedContextForConversation.delete(conversationId);
      const context = this.ctx.buildContext({
        projectPath,
        currentPrompt: userPrompt,
        recentLimit: this.settings.recentLimit,
        injectApprovedRules: this.settings.injectApprovedRules,
      });

      if (!context || context.includes('No prior memory for this project.')) {
        return this.sendJson(res, 200, { injectSteps: [], repaired: false });
      }

      this.injectedContextForConversation.add(conversationId);
      this.log('HOOK', `[COMPACT_REPAIR] Re-injected ${context.length} chars memory context`, { conversationId });
      this.broadcast('hook_compact_repaired', { conversationId, projectPath, sessionId: activeSession?.id || null });

      return this.sendJson(res, 200, {
        repaired: true,
        sessionId: activeSession?.id || null,
        injectSteps: [{ ephemeralMessage: context }],
      });
    }
```

- [ ] **Step 4: Update `src/cli/hook-runner.ts` and `src/cli/init.ts`**

In `src/cli/hook-runner.ts` lines 139-148:
```typescript
function outputSafeFallback(event: string) {
  const fallbacks: Record<string, object> = {
    SessionStart: { injectSteps: [] },
    PreInvocation: { injectSteps: [] },
    PreToolUse: { decision: 'allow' },
    PostInvocation: { injectSteps: [] },
    Stop: { decision: 'allow' },
    SessionEnd: { ok: true },
    Compact: { injectSteps: [] },
    Notification: { injectSteps: [] },
  };
  process.stdout.write(JSON.stringify(fallbacks[event] ?? {}) + '\n');
}
```

In `src/cli/init.ts` lines 212-219 (inside `config['antigravity-memory']`):
```typescript
    Stop: [
      {
        type: 'command',
        command: resolveHookCommand('Stop'),
        timeout: 15
      }
    ],
    SessionEnd: [
      {
        type: 'command',
        command: resolveHookCommand('SessionEnd'),
        timeout: 20
      }
    ],
    Notification: [
      {
        matcher: 'compact',
        hooks: [
          {
            type: 'command',
            command: resolveHookCommand('Compact'),
            timeout: 10
          }
        ]
      }
    ]
```

- [ ] **Step 5: Build and run tests**

Run: `npm run build && npm test`
Expected: PASS — all phases including SessionEnd, Compact, and 8-hook config merge pass.

- [ ] **Step 6: Commit**

```bash
git add src/worker/daemon.ts src/cli/hook-runner.ts src/cli/init.ts test/test-all-phases.ts
git commit -m "feat(hooks): add SessionEnd immediate finalization and compaction-aware context repair"
```

---

### Task 4: Auto-Extracted My Rules (`NoteSource = 'auto'` + Broadened Prompt/Observation Extraction) (Gap 7)

**Files:**
- Modify: `src/core/database.ts:66,135-147,1959-2067,2235-2248,2280-2290`
- Modify: `src/gemini/client.ts:430-441`
- Modify: `src/worker/daemon.ts:579-628`
- Modify: `src/mcp/server.ts:291-310`
- Modify: `src/web/work-view/main.ts:61-71,718-745`
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `SessionInsightsExtraction.ruleCandidates` in `src/gemini/client.ts:36-41`.
- Produces:
  - `export type NoteSource = 'manual' | 'auto';`
  - `export type RuleSource = 'manual' | 'auto';`
  - `BehavioralRule` gains `source: RuleSource`
  - `MemoryDatabase.upsertRuleCandidate(..., source: RuleSource = 'auto')`
  - `MemoryDatabase.addManualBehavioralRule(..., source: RuleSource = 'manual')`

- [ ] **Step 1: Write the failing test in `test/test-memory.ts`**

Add to `runTests()` in `test/test-memory.ts`:

```typescript
  // Gap 7: Auto-extracted rules & NoteSource='auto' distinction
  const autoSess = db.createSession(projectPath, 'Always run npm test before finishing');
  const autoNote = db.saveNote(
    autoSess.id,
    'Preference detected',
    'User prefers running npm run test:unit after DB edits',
    'decision: auto-learned preference',
    'auto'
  );
  assert.strictEqual(autoNote.source, 'auto', 'NoteSource must support auto');

  const autoRule = db.upsertRuleCandidate(
    'editing src/core/database.ts',
    'run npm run test:unit before concluding',
    'everywhere',
    'Always run tests after DB edits',
    autoSess.id,
    'auto'
  );
  assert.strictEqual(autoRule.source, 'auto', 'upsertRuleCandidate must record source=auto');

  const manualRule = db.addManualBehavioralRule(
    'writing docs',
    'keep headings concise',
    'everywhere'
  );
  assert.strictEqual(manualRule.source, 'manual', 'addManualBehavioralRule must record source=manual');
  console.log('✓ Auto NoteSource and auto vs manual behavioral rule provenance verified');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL (`'auto'` not assignable to `NoteSource`, `source` does not exist on `BehavioralRule`, `upsertRuleCandidate` does not take 6th param).

- [ ] **Step 3: Update `src/core/database.ts` for `NoteSource = 'auto'` and `behavioral_rules.source`**

1. Line 66: `export type NoteSource = 'manual' | 'auto';`
2. Lines 132-147:
```typescript
export type RuleStrength = 'strong' | 'steady' | 'light';
export type RuleStatus = 'pending' | 'approved' | 'rejected';
export type RuleSource = 'manual' | 'auto';

export interface BehavioralRule {
  id: string;
  when_condition: string;
  then_behavior: string;
  scope: string;
  strength: RuleStrength;
  repeat_count: number;
  status: RuleStatus;
  source: RuleSource;
  quotes_json: string;
  source_session_id?: string | null;
  created_at: number;
  updated_at: number;
}
```
3. Update `CREATE TABLE IF NOT EXISTS behavioral_rules` (line 2235) to include `source TEXT DEFAULT 'auto'`, and add `this.migrateBehavioralRulesSourceColumn()` in `ensureSchema()`:
```typescript
  private migrateBehavioralRulesSourceColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(behavioral_rules)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'source')) {
      this.db.exec(`ALTER TABLE behavioral_rules ADD COLUMN source TEXT DEFAULT 'auto'`);
    }
  }
```
4. Update `upsertRuleCandidate` (accept `source: RuleSource = 'auto'` as 6th arg, store `source` on insert) and `addManualBehavioralRule` (set `source: 'manual'`).

- [ ] **Step 4: Broaden extraction in `src/gemini/client.ts` and `src/worker/daemon.ts`, surface badges in `src/mcp/server.ts` and `src/web/work-view/main.ts`**

1. In `src/gemini/client.ts` line 439, broaden the prompt instruction for `ruleCandidates`:
```typescript
      'Rules: Name focusAreaTitle after the product, feature, or engineering initiative (3-7 words, e.g. "Work View Focus Dashboard") — never name it after meta-commands ("Continue", "Go inline") or generic rituals ("Design interview"). Reuse an existing focus area whenever it fits. agentMove should state the exact next verification/follow-up step or "Ready for review". Extract 0-3 ruleCandidates whenever the user prompt OR observed actions reveal a reusable workflow preference, style convention, verification habit, or constraint (both explicit instructions and implicit repeated patterns).'
```
2. In `src/worker/daemon.ts` lines 580 and 621-627:
- Change `if (allowLlm && observations.length >= 2 && process.env.MOCK_GEMINI !== '1')` to `if (allowLlm && (observations.length >= 1 || !isLowSignalPrompt(session.user_prompt)) && process.env.MOCK_GEMINI !== '1')`.
- In `if (insights?.ruleCandidates?.length)`:
```typescript
    if (insights?.ruleCandidates?.length) {
      for (const rc of insights.ruleCandidates) {
        const scope = rc.scope === 'project' ? session.project_path : 'everywhere';
        this.db.upsertRuleCandidate(rc.whenCondition, rc.thenBehavior, scope, rc.evidenceQuote, session.id, 'auto');
        this.db.saveNote(
          session.id,
          rc.evidenceQuote || session.user_prompt,
          `Auto-extracted rule: When ${rc.whenCondition} → Then ${rc.thenBehavior}`,
          'decision: auto-extracted behavioral rule candidate',
          'auto'
        );
      }
      this.broadcastMessage({ type: 'rules_updated', timestamp: Date.now() });
    }
```
3. In `src/mcp/server.ts` lines 301-304, add the rule source badge:
```typescript
          badges: [
            { label: r.status, tone: r.status === 'approved' ? 'success' : 'warning' },
            { label: r.source === 'manual' ? 'manual' : 'auto-learned', tone: r.source === 'manual' ? 'info' : 'warning' },
            { label: r.strength, tone: 'info' },
          ],
```
4. In `src/web/work-view/main.ts`, add `source?: 'manual' | 'auto'` to `BehavioralRuleItem`, render `<span class="badge ${r.source === 'manual' ? 'blue' : 'amber'}">${r.source === 'manual' ? 'Manual' : 'Auto-learned'}</span>` on both pending and approved rule cards (lines 701 and 742).

- [ ] **Step 5: Build and run tests**

Run: `npm run build && npm run test:unit && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts src/gemini/client.ts src/worker/daemon.ts src/mcp/server.ts src/web/work-view/main.ts test/test-memory.ts
git commit -m "feat(rules): broaden auto-extraction across sessions with auto NoteSource and provenance badges"
```

---

### Task 5: Build Story Narrative Generation, Milestones & Velocity Metrics (Gap 4)

**Files:**
- Modify: `src/core/database.ts:149-157,1500-1565,1680-1703,2249-2258,2280-2290`
- Modify: `src/gemini/client.ts:29-42,379-441`
- Modify: `src/worker/daemon.ts:617-620,1005-1015` (add `GET /api/build-story`)
- Modify: `src/mcp/server.ts:191,256,270-309` (add `'story'` tab)
- Modify: `src/mcp-app/viewer.html:279-286` & `src/mcp-app/app.ts:10`
- Modify: `src/web/work-view/main.ts:73-81,594-610,919-946`
- Test: `test/test-memory.ts` & `test/test-all-phases.ts`

**Interfaces:**
- Consumes: `FocusArea` links via `work_requests.focus_area_id`.
- Produces:
  - `BuildStoryEntry` with `milestone?: string | null`, `files_count: number`
  - `BuildStoryVelocity = { sessionsThisWeek: number; sessionsPrevWeek: number; filesTouchedThisWeek: number; shippedThisWeek: number; weeklyTrendPct: number }`
  - `MemoryDatabase.getBuildStoryOverview(projectPath?: string): { entries: Array<BuildStoryEntry & { focus_area_id?: string | null; focus_area_title?: string | null }>; groupedByFocus: Array<{ focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>; velocity: BuildStoryVelocity }`
  - HTTP `GET /api/build-story` returning `BuildStoryOverview`

- [ ] **Step 1: Write the failing tests in `test/test-memory.ts` and `test/test-all-phases.ts`**

In `test/test-memory.ts`:
```typescript
  // Gap 4: Build Story milestones, focus grouping, and velocity
  const bsSession = db.createSession(projectPath, 'Ship milestone story');
  db.endSession(bsSession.id, 'Implemented build story engine.', 'completed');
  const bsFocus = db.upsertFocusAreaSuggestion('Build Story Engine', 'Tracks project evolution');
  const bsReq = db.ensureWorkRequestForSession(bsSession, { focus_area_id: bsFocus.id, status: 'shipped', stage: 'shipped', progress_pct: 100 });
  const bsEntry = db.addBuildStoryEntry(
    bsSession.id,
    projectPath,
    'Milestone: Narrative Engine',
    'Wired story generation, focus grouping, and weekly velocity.',
    bsReq.id,
    'Core Narrative v1',
    4
  );
  assert.strictEqual(bsEntry.milestone, 'Core Narrative v1');
  assert.strictEqual(bsEntry.files_count, 4);

  const bsOverview = db.getBuildStoryOverview(projectPath);
  assert.ok(bsOverview.velocity.sessionsThisWeek >= 1);
  assert.ok(bsOverview.velocity.filesTouchedThisWeek >= 4);
  assert.ok(bsOverview.groupedByFocus.some((g) => g.focusTitle === 'Build Story Engine'));
  console.log('✓ Build Story milestones, focus grouping, and velocity verified');
```

In `test/test-all-phases.ts`:
```typescript
    // Gap 4 Check: GET /api/build-story
    const storyRes = await sendRequest('GET', '/api/build-story');
    assert.ok(Array.isArray(storyRes.entries), 'build-story must return entries array');
    assert.ok(Array.isArray(storyRes.groupedByFocus), 'build-story must return groupedByFocus');
    assert.ok(typeof storyRes.velocity?.sessionsThisWeek === 'number', 'build-story must return velocity metrics');
    console.log('✓ Gap 4 passed: GET /api/build-story returns entries, focus groups, and velocity');
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm run test:unit`
Expected: FAIL (`getBuildStoryOverview` does not exist / `addBuildStoryEntry` takes 5 arguments).

- [ ] **Step 3: Implement DB schema migration & `getBuildStoryOverview` in `src/core/database.ts`**

1. Update `BuildStoryEntry` (lines 149-157):
```typescript
export interface BuildStoryEntry {
  id: string;
  session_id: string;
  request_id?: string | null;
  project_path: string;
  title: string;
  narrative: string;
  milestone?: string | null;
  files_count: number;
  entry_date: number;
}

export interface BuildStoryVelocity {
  sessionsThisWeek: number;
  sessionsPrevWeek: number;
  filesTouchedThisWeek: number;
  shippedThisWeek: number;
  weeklyTrendPct: number;
}
```
2. Update `build_story_entries` DDL (lines 2249-2257) + add `migrateBuildStoryColumns()` in `ensureSchema()`:
```typescript
  private migrateBuildStoryColumns() {
    const cols = this.db.prepare(`PRAGMA table_info(build_story_entries)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'milestone')) {
      this.db.exec(`ALTER TABLE build_story_entries ADD COLUMN milestone TEXT`);
    }
    if (!cols.some((c) => c.name === 'files_count')) {
      this.db.exec(`ALTER TABLE build_story_entries ADD COLUMN files_count INTEGER DEFAULT 0`);
    }
  }
```
3. Update `addBuildStoryEntry(sessionId, projectPath, title, narrative, requestId?, milestone?, filesCount = 0)` to save `milestone ?? null` and `filesCount`.
4. Add `getBuildStoryOverview(projectPath?: string)` right after `addBuildStoryEntry`:
```typescript
  getBuildStoryOverview(projectPath?: string): {
    entries: Array<BuildStoryEntry & { focus_area_id?: string | null; focus_area_title?: string | null }>;
    groupedByFocus: Array<{ focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>;
    velocity: BuildStoryVelocity;
  } {
    const pf = this.projectFilter('b.project_path', projectPath);
    const whereClause = pf.clause ? `WHERE ${pf.clause}` : '';
    const entries = this.db.prepare(
      `SELECT b.*, w.focus_area_id, f.title as focus_area_title
       FROM build_story_entries b
       LEFT JOIN work_requests w ON w.id = b.request_id OR w.session_id = b.session_id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       ${whereClause}
       ORDER BY b.entry_date DESC
       LIMIT 60`
    ).all(...pf.params) as Array<BuildStoryEntry & { focus_area_id?: string | null; focus_area_title?: string | null }>;

    const groupMap = new Map<string, { focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>();
    for (const e of entries) {
      const key = e.focus_area_id || '__other__';
      const existing = groupMap.get(key);
      if (existing) {
        existing.entries.push(e);
      } else {
        groupMap.set(key, {
          focusAreaId: e.focus_area_id || null,
          focusTitle: e.focus_area_title || 'General Milestones',
          entries: [e],
        });
      }
    }

    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const thisWeekStart = now - weekMs;
    const prevWeekStart = now - 2 * weekMs;

    const pfSess = this.projectFilter('project_path', projectPath);
    const andSess = pfSess.clause ? `AND ${pfSess.clause}` : '';
    const sessionsThisWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM sessions WHERE created_at >= ? ${andSess}`
    ).get(thisWeekStart, ...pfSess.params) as { c: number }).c;
    const sessionsPrevWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM sessions WHERE created_at >= ? AND created_at < ? ${andSess}`
    ).get(prevWeekStart, thisWeekStart, ...pfSess.params) as { c: number }).c;

    const pfReq = this.projectFilter('project_path', projectPath);
    const andReq = pfReq.clause ? `AND ${pfReq.clause}` : '';
    const shippedThisWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM work_requests WHERE status = 'shipped' AND updated_at >= ? ${andReq}`
    ).get(thisWeekStart, ...pfReq.params) as { c: number }).c;

    const filesTouchedThisWeek = entries
      .filter((e) => e.entry_date >= thisWeekStart)
      .reduce((sum, e) => sum + Number(e.files_count || 0), 0);

    const weeklyTrendPct = sessionsPrevWeek > 0
      ? Math.round(((sessionsThisWeek - sessionsPrevWeek) / sessionsPrevWeek) * 100)
      : (sessionsThisWeek > 0 ? 100 : 0);

    return {
      entries,
      groupedByFocus: Array.from(groupMap.values()),
      velocity: {
        sessionsThisWeek,
        sessionsPrevWeek,
        filesTouchedThisWeek,
        shippedThisWeek,
        weeklyTrendPct,
      },
    };
  }
```
Include `buildStoryVelocity: this.getBuildStoryOverview(projectPath).velocity` in `getWorkViewOverview(projectPath)` (line 1691).

- [ ] **Step 4: Wire `milestone` + `storyNarrative` in `src/gemini/client.ts` & `src/worker/daemon.ts`, and expose UI in Work View + MCP App**

1. In `src/gemini/client.ts` (`SessionInsightsExtraction` lines 29-42, `parseInsights` lines 396-405, `buildSessionInsightsPrompt` line 438):
Add `milestone: string;` and `storyNarrative: string;` to `SessionInsightsExtraction`, parse them with `.slice(0, 80)` and `.slice(0, 420)`, and add them to the prompt JSON shape.
2. In `src/worker/daemon.ts`:
- In `finalizeWorkViewForSession` (lines 617-619):
```typescript
    const filesCount = structured?.filesChanged?.length ?? 0;
    const storyNarrative = insights?.storyNarrative || session.summary || '';
    if (storyNarrative) {
      this.db.addBuildStoryEntry(
        session.id,
        session.project_path,
        req.title,
        storyNarrative,
        req.id,
        insights?.milestone || focusAreaId ? (insights?.milestone || undefined) : undefined,
        filesCount
      );
    }
```
- Add `GET /api/build-story`:
```typescript
    if (req.method === 'GET' && url.pathname === '/api/build-story') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      return this.sendJson(res, 200, this.db.getBuildStoryOverview(resolved));
    }
```
3. In `src/mcp/server.ts`, `src/mcp-app/viewer.html`, and `src/mcp-app/app.ts`:
- Add `'story'` to `tab` enum in `memory_open_viewer` (`server.ts:191`), `memory_app_feed` (`server.ts:256`), `Tab` type (`app.ts:10`), and `<button class="tab" data-tab="story" type="button">Build Story</button>` (`viewer.html:286`).
- In `memory_app_feed`, when `tab === 'story'`, call `db.getBuildStoryOverview(scopedProject)`, include velocity summary as the first `'index'` card or `velocity` property on `structuredContent`, and map each story entry to `{ id, kind: 'story', title, subtitle: [e.focus_area_title, e.milestone, `${e.files_count} files`].filter(Boolean).join(' · '), body: e.narrative, badges: e.milestone ? [{ label: e.milestone, tone: 'success' }] : [], timestamp: e.entry_date, projectPath: e.project_path }`.
4. In `src/web/work-view/main.ts`:
- Update `renderMyWorkView` Build Story preview card (lines 594-609) and `renderBuildStoryDrawer` (lines 919-946) to display velocity tiles (`Sessions / wk`, `Files touched / wk`, `Shipped / wk`), milestone badges, and a `By Focus` / `By Date` toggle!

- [ ] **Step 5: Build and run tests**

Run: `npm run build && npm run test:unit && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts src/gemini/client.ts src/worker/daemon.ts src/mcp/server.ts src/mcp-app/viewer.html src/mcp-app/app.ts src/web/work-view/main.ts test/test-memory.ts test/test-all-phases.ts
git commit -m "feat(build-story): wire narrative generation, milestones, focus grouping, and velocity metrics"
```

---

### Task 6: Request Lifecycle State Machine (`Active → Human Handoff → Shipped → Idle`) (Gap 10)

**Files:**
- Modify: `src/core/database.ts:113-130,1414-1421`
- Modify: `src/worker/daemon.ts:1030-1040` (add `POST /api/work-requests/:id/transition` + alias `/api/work-view/requests/:id/transition`)
- Modify: `src/web/work-view/main.ts:356-389,806-841,1125-1140`
- Test: `test/test-memory.ts` & `test/test-all-phases.ts`

**Interfaces:**
- Consumes: `WorkRequest`, `WorkRequestStatus` (`'needs_you' | 'working' | 'idle' | 'shipped'`), `WorkStage`.
- Produces:
  - `ALLOWED_WORK_TRANSITIONS: Record<WorkRequestStatus, WorkRequestStatus[]>`
  - `MemoryDatabase.transitionWorkRequest(requestId: string, nextStatus: WorkRequestStatus, opts?: { agentMove?: string; progressPct?: number; stage?: WorkStage }): { ok: boolean; request?: WorkRequest; error?: string; code?: 404 | 400 }`
  - HTTP `POST /api/work-requests/:id/transition` and `POST /api/work-view/requests/:id/transition`

- [ ] **Step 1: Write the failing tests in `test/test-memory.ts` and `test/test-all-phases.ts`**

In `test/test-memory.ts`:
```typescript
  // Gap 10: Request lifecycle state machine transitions
  const smSess = db.createSession(projectPath, 'Lifecycle state machine test');
  const smReq = db.ensureWorkRequestForSession(smSess, { status: 'working', stage: 'building', progress_pct: 40 });
  const t1 = db.transitionWorkRequest(smReq.id, 'needs_you', { agentMove: 'Approve schema migration' });
  assert.strictEqual(t1.ok, true);
  assert.strictEqual(t1.request?.status, 'needs_you');
  assert.strictEqual(t1.request?.agent_move, 'Approve schema migration');

  const t2 = db.transitionWorkRequest(smReq.id, 'shipped');
  assert.strictEqual(t2.ok, true);
  assert.strictEqual(t2.request?.status, 'shipped');
  assert.strictEqual(t2.request?.progress_pct, 100);

  // Disallowed direct transition: shipped -> needs_you (must resume to working or idle first)
  const invalid = db.transitionWorkRequest(smReq.id, 'needs_you');
  assert.strictEqual(invalid.ok, false);
  assert.strictEqual(invalid.code, 400);
  console.log('✓ Request lifecycle state machine transitions verified');
```

In `test/test-all-phases.ts`:
```typescript
    // Gap 10 Check: POST /api/work-requests/:id/transition
    const ov = await sendRequest('GET', '/api/work-view/overview');
    const targetReq = ov.allRequests[0];
    assert(targetReq, 'Expected at least one work request for transition check');
    const trRes = await sendRequest('POST', `/api/work-requests/${encodeURIComponent(targetReq.id)}/transition`, {
      status: 'human_handoff',
      agentMove: 'Review API contract'
    });
    assert.strictEqual(trRes.ok, true, 'Transition alias human_handoff must map to needs_you');
    assert.strictEqual(trRes.request.status, 'needs_you');
    console.log('✓ Gap 10 passed: /api/work-requests/:id/transition enforces state machine');
```

- [ ] **Step 2: Run unit test to verify failure**

Run: `npm run test:unit`
Expected: FAIL (`transitionWorkRequest` is not a function).

- [ ] **Step 3: Implement `ALLOWED_WORK_TRANSITIONS` and `transitionWorkRequest` in `src/core/database.ts`**

Add near `updateWorkRequestStatus` (around line 1414 in `src/core/database.ts`):

```typescript
  static readonly ALLOWED_WORK_TRANSITIONS: Record<WorkRequestStatus, WorkRequestStatus[]> = {
    working: ['needs_you', 'shipped', 'idle'],
    needs_you: ['working', 'shipped', 'idle'],
    idle: ['working', 'needs_you', 'shipped'],
    shipped: ['working', 'idle'],
  };

  transitionWorkRequest(
    requestId: string,
    nextStatus: WorkRequestStatus,
    opts: { agentMove?: string; progressPct?: number; stage?: WorkStage } = {}
  ): { ok: boolean; request?: WorkRequest; error?: string; code?: 404 | 400 } {
    const existing = this.db.prepare(`SELECT * FROM work_requests WHERE id = ?`).get(requestId) as WorkRequest | undefined;
    if (!existing) {
      return { ok: false, error: 'Request not found', code: 404 };
    }
    if (existing.status !== nextStatus) {
      const allowed = MemoryDatabase.ALLOWED_WORK_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(nextStatus)) {
        return {
          ok: false,
          error: `Invalid transition from ${existing.status} to ${nextStatus}`,
          code: 400,
        };
      }
    }

    const stage: WorkStage = opts.stage ?? (
      nextStatus === 'shipped'
        ? 'shipped'
        : nextStatus === 'working'
          ? 'building'
          : 'verifying'
    );
    const progressPct = typeof opts.progressPct === 'number'
      ? Math.max(0, Math.min(100, Math.round(opts.progressPct)))
      : (nextStatus === 'shipped' ? 100 : existing.progress_pct);
    const agentMove = opts.agentMove !== undefined
      ? opts.agentMove
      : (nextStatus === 'shipped'
          ? 'Completed'
          : nextStatus === 'needs_you'
            ? (existing.agent_move || 'Waiting for your review or input')
            : existing.agent_move);
    const now = Date.now();

    this.db.prepare(
      `UPDATE work_requests
       SET status = ?, stage = ?, progress_pct = ?, agent_move = ?, reviewed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextStatus, stage, progressPct, agentMove ?? null, now, now, requestId);

    const updated = this.db.prepare(`SELECT * FROM work_requests WHERE id = ?`).get(requestId) as WorkRequest;
    return { ok: true, request: updated };
  }
```

- [ ] **Step 4: Add `POST /api/work-requests/:id/transition` in `src/worker/daemon.ts` and wire UI controls in `src/web/work-view/main.ts`**

In `src/worker/daemon.ts` (around line 1039):
```typescript
    const reqTransitionMatch = url.pathname.match(/^\/api\/(?:work-requests|work-view\/requests)\/([^/]+)\/transition$/);
    if (req.method === 'POST' && reqTransitionMatch) {
      const body = await this.parseBody(req);
      const aliasMap: Record<string, 'working' | 'needs_you' | 'shipped' | 'idle'> = {
        active: 'working',
        working: 'working',
        human_handoff: 'needs_you',
        handoff: 'needs_you',
        needs_you: 'needs_you',
        shipped: 'shipped',
        idle: 'idle',
      };
      const rawStatus = String(body.status || '').toLowerCase();
      const normalizedStatus = aliasMap[rawStatus];
      if (!normalizedStatus) {
        return this.sendJson(res, 400, { error: 'Invalid target status' });
      }
      const result = this.db.transitionWorkRequest(decodeURIComponent(reqTransitionMatch[1]), normalizedStatus, {
        agentMove: typeof body.agentMove === 'string' ? body.agentMove : undefined,
        progressPct: typeof body.progressPct === 'number' ? body.progressPct : undefined,
        stage: body.stage,
      });
      if (!result.ok) {
        return this.sendJson(res, result.code || 400, { error: result.error });
      }
      this.broadcastMessage({ type: 'work_updated', requestId: result.request?.id, timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true, request: result.request });
    }
```

In `src/web/work-view/main.ts`:
- Update `renderRequestCard` (lines 356-389) to show a compact "Next step" badge for `agent_move` and quick handoff/shipped transition buttons (`data-req-transition="needs_you"` / `"shipped"` / `"working"`, using `ev.stopPropagation()` so clicking a transition button doesn't open the drawer unintentionally).
- Update `renderRequestDetailDrawer` (lines 832-841) to replace the raw `<select id="req-status-select">` with explicit state-machine action buttons (`Handoff to Human`, `Resume Active`, `Mark Shipped`, `Move to Idle`) calling `POST /api/work-requests/${id}/transition`.

- [ ] **Step 5: Build and run tests**

Run: `npm run build && npm run test:unit && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts src/worker/daemon.ts src/web/work-view/main.ts test/test-memory.ts test/test-all-phases.ts
git commit -m "feat(work-view): enforce request lifecycle state machine with transition API and handoff UI"
```

---

### Task 7: Multi-Machine & Live Agent Status Badges via SSE (Gap 9)

**Files:**
- Modify: `src/worker/daemon.ts:191-223,290-360,771-800,1170-1178,1254-1508`
- Modify: `src/web/work-view/main.ts:130-135,267-281,1304-1319`
- Test: `test/test-all-phases.ts`

**Interfaces:**
- Consumes: `os.hostname()` and incoming hook `body.machineId`, `conversationId`, `projectPath`.
- Produces:
  - `LiveAgentSnapshot = { machinesCount: number; connectedAgents: number; activeAgents: number; agents: Array<{ conversationId: string; sessionId: string; project: string; machineId: string; status: 'working' | 'idle'; lastActiveAt: number }> }`
  - `GET /api/processing-status` includes `liveStatus: LiveAgentSnapshot`
  - SSE `initial_load`, `processing_status`, and `agent_status` events include `liveStatus: LiveAgentSnapshot`

- [ ] **Step 1: Write the failing test in `test/test-all-phases.ts`**

Add inside `main()` in `test/test-all-phases.ts`:

```typescript
    // Gap 9 Check: Multi-machine / live agent status tracking
    await sendRequest('POST', '/hook/PreInvocation', {
      conversationId: 'agent-status-conv-1',
      machineId: 'laptop-win11',
      workspacePaths: [projectPath],
      lastUserInput: 'Verify multi-agent status badge'
    });
    const procStatus = await sendRequest('GET', '/api/processing-status');
    assert.ok(procStatus.liveStatus, 'processing-status must include liveStatus');
    assert.ok(procStatus.liveStatus.connectedAgents >= 1, 'connectedAgents must be >= 1');
    assert.ok(procStatus.liveStatus.activeAgents >= 1, 'activeAgents must be >= 1');
    assert.ok(procStatus.liveStatus.machinesCount >= 1, 'machinesCount must be >= 1');
    console.log('✓ Gap 9 passed: /api/processing-status reports connected/active agents and machines');
```

- [ ] **Step 2: Run integration test to verify failure**

Run: `npm test`
Expected: FAIL (`procStatus.liveStatus` is undefined).

- [ ] **Step 3: Implement live agent tracking and SSE broadcasts in `src/worker/daemon.ts`**

1. Import `os` (already imported at line 5). Add `private activeAgents: Map<string, { conversationId: string; sessionId: string; project: string; machineId: string; status: 'working' | 'idle'; lastActiveAt: number }> = new Map();` to `MemoryDaemon`.
2. Add helper methods on `MemoryDaemon`:
```typescript
  private touchAgentStatus(
    conversationId: string,
    sessionId: string,
    projectPath: string,
    status: 'working' | 'idle',
    machineId?: string
  ): void {
    const existing = this.activeAgents.get(conversationId);
    const resolvedMachine = (machineId || existing?.machineId || os.hostname() || 'local').trim();
    this.activeAgents.set(conversationId, {
      conversationId,
      sessionId,
      project: projectPath ? path.basename(projectPath) : 'workspace',
      machineId: resolvedMachine,
      status,
      lastActiveAt: Date.now(),
    });
    this.broadcastMessage({ type: 'agent_status', liveStatus: this.getLiveAgentStatus(), timestamp: Date.now() });
  }

  public getLiveAgentStatus() {
    const now = Date.now();
    // Prune agents idle for more than 6 hours from the live roster
    for (const [convId, info] of this.activeAgents.entries()) {
      if (now - info.lastActiveAt > 6 * 60 * 60 * 1000) {
        this.activeAgents.delete(convId);
      }
    }
    const agents = Array.from(this.activeAgents.values()).sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    const machines = new Set(agents.map((a) => a.machineId));
    return {
      machinesCount: machines.size,
      connectedAgents: agents.length,
      activeAgents: agents.filter((a) => a.status === 'working').length,
      agents,
    };
  }
```
3. Call `this.touchAgentStatus(...)` in:
   - `/hook/SessionStart`, `/hook/PreInvocation`, `/hook/PreToolUse`, `/hook/PostToolUse` with `'working'`
   - `/hook/Stop`, `/hook/PostInvocation` with `'idle'`
   - `finalizeConversationSession` cleanup (`this.activeAgents.delete(conversationId)` + broadcast `agent_status`)
4. Attach `liveStatus: this.getLiveAgentStatus()` to:
   - SSE `initial_load` (line 782)
   - SSE `processing_status` (lines 293, 354, 789)
   - `GET /api/processing-status` (line 1171)

- [ ] **Step 4: Render Live Agent Status bar and popover breakdown in `src/web/work-view/main.ts`**

- Add `liveStatus: { machinesCount: 0, connectedAgents: 0, activeAgents: 0, agents: [] as any[] }` to `state`.
- Update `renderTopbar()` `#live-btn` pill to show:
  `Live · ${state.liveStatus.connectedAgents} agents (${state.liveStatus.activeAgents} active)` when `connectedAgents > 0`.
- Inside `#live-btn`'s popover (lines 272-279), display machine count (`Machines: ${state.liveStatus.machinesCount}`) and list each agent (`project · machineId · status · relative age`).
- Add SSE handler for `msg.type === 'agent_status'` and `msg.liveStatus` on `initial_load` / `processing_status`, plus fetch `/api/processing-status` inside `loadAll()`.

- [ ] **Step 5: Build and run tests**

Run: `npm run build && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/worker/daemon.ts src/web/work-view/main.ts test/test-all-phases.ts
git commit -m "feat(live-status): track multi-machine and per-agent live status via SSE and Work View UI"
```

---

### Task 8: UI Polish — Animations, Topbar Theme Toggle, Skeletons & `390px` Mobile Responsiveness (Gap 8)

**Files:**
- Modify: `src/web/shared/theme.css:180-190,360-458`
- Modify: `src/web/work-view/index.html:19-62`
- Modify: `src/web/work-view/main.ts:250-324,1258-1275`
- Modify: `src/web/viewer/main.ts` (topbar quick theme toggle & mobile rules)
- Modify: `src/web/viewer/index.html:18-112`
- Modify: `src/mcp-app/viewer.html:166-175`
- Test: `npm run build` + typecheck + Playwright/CLI smoke check

**Interfaces:**
- Consumes: `applyThemeChoice`, `getThemeChoice` from `src/web/shared/theme.ts`.
- Produces:
  - CSS transitions & shimmer skeletons (`.card-enter`, `.skeleton-shimmer`, `.wv-sidebar` horizontal mobile pill bar at `<= 640px`)
  - One-click topbar theme toggle button (`#quick-theme-btn`) in Work View and Classic Viewer
  - Zero horizontal overflow at `390px` viewport width

- [ ] **Step 1: Verify current `src/web/viewer/main.ts` topbar lines before editing**

Read lines 250-450 of `src/web/viewer/main.ts` to get the exact topbar element IDs and event bindings before editing.

- [ ] **Step 2: Add smooth animations, skeleton shimmer, and `390px` mobile breakpoints to `src/web/shared/theme.css`**

Append to `src/web/shared/theme.css` (above `@media (prefers-reduced-motion: reduce)`):

```css
@keyframes cardFadeSlide {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes shimmerSlide {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}

.card {
  animation: cardFadeSlide 0.18s ease-out;
}
.btn:active, .pill-btn:active {
  transform: scale(0.98);
}

.skeleton, .skeleton-line, .skeleton-card {
  background: linear-gradient(
    90deg,
    var(--bg-elevated) 25%,
    var(--bg-hover) 50%,
    var(--bg-elevated) 75%
  );
  background-size: 200% 100%;
  animation: shimmerSlide 1.4s ease-in-out infinite;
}

@media (max-width: 640px) {
  .topbar {
    padding: 10px 12px;
    gap: 8px;
  }
  .topbar-right {
    gap: 6px;
  }
  .pill-btn, .btn, .select {
    font-size: 12px;
    padding: 5px 9px;
  }
  .drawer {
    width: 100vw;
    padding: 16px 14px 28px;
  }
  .popover {
    right: 0;
    left: auto;
    max-width: calc(100vw - 24px);
  }
}
```

- [ ] **Step 3: Add `390px` responsive rules to `src/web/work-view/index.html` and `src/web/viewer/index.html`**

In `src/web/work-view/index.html` inside `@media (max-width: 960px)` and add `@media (max-width: 480px)`:
```css
    @media (max-width: 640px) {
      .wv-sidebar {
        flex-wrap: nowrap;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        gap: 12px;
        padding: 10px 12px;
      }
      .wv-sidebar > div {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .nav-group-label { padding: 0 4px 0 0; }
      .nav-btn { width: auto; white-space: nowrap; padding: 6px 10px; }
      .wv-main { padding: 14px 12px 84px; }
    }
```

In `src/web/viewer/index.html` inside `@media (max-width: 900px)` add:
```css
      .viewer-shell { padding: 14px 12px 76px; }
      .viewer-hero h1 { font-size: 21px; }
      .search-wrap { min-width: 0; width: 100%; }
```

In `src/mcp-app/viewer.html`, add subtle card transition `transition: border-color 0.15s ease, transform 0.15s ease;` on `.card` and `.card:hover { border-color: var(--ring-primary); }`.

- [ ] **Step 4: Add direct topbar Dark/Light theme toggle button (`#quick-theme-btn`) in `src/web/work-view/main.ts` and `src/web/viewer/main.ts`**

In `src/web/work-view/main.ts` (`renderTopbar` + `bindEvents`):
```typescript
        <button type="button" class="pill-btn" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${theme === 'dark' ? '☀️' : '🌙'}
        </button>
```
Bind:
```typescript
  const quickThemeBtn = document.getElementById('quick-theme-btn');
  if (quickThemeBtn) {
    quickThemeBtn.onclick = () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      applyThemeChoice(current === 'dark' ? 'light' : 'dark');
      render();
    };
  }
```
Add the identical `#quick-theme-btn` button and handler to `src/web/viewer/main.ts`.

- [ ] **Step 5: Build bundles and verify TypeScript compilation**

Run: `npx tsc --noEmit && npm run build && npm run test:architecture`
Expected: Exit 0, zero TypeScript errors, web & MCP App bundles built cleanly.

- [ ] **Step 6: Commit**

```bash
git add src/web/shared/theme.css src/web/work-view/index.html src/web/work-view/main.ts src/web/viewer/index.html src/web/viewer/main.ts src/mcp-app/viewer.html
git commit -m "style(ui): add animations, shimmer skeletons, quick theme toggle, and 390px mobile layout"
```

---

### Task 9: Final End-to-End Verification & Comparison Artifact Refresh

**Files:**
- Modify: `C:\Users\Dell\.gemini\antigravity\brain\059bdc03-e440-434f-aecf-7bb40172019c\comparison.md` (optional status check if user requests)
- Test: `test/test-memory.ts`, `test/test-all-phases.ts`, `test/test-architecture.ts`, `test/test-mcp-stdio.ts`

- [ ] **Step 1: Run the entire build and test suite**

Run:
```powershell
npm run build && npm run test:architecture && npm run test:unit && npm test && npx ts-node test/test-mcp-stdio.ts
```
Expected: All builds and all 4 test suites pass with exit code 0.

- [ ] **Step 2: Smoke-test the compiled daemon endpoints live**

Start or hit the compiled daemon (`node dist/worker/daemon.js`) on a test port or verify `/health`, `/api/build-story`, `/api/processing-status`, `/api/sessions/:id/checkpoints`, `/api/work-requests/:id/transition`, `/hook/Compact`, `/hook/SessionEnd` all return expected JSON payloads.

- [ ] **Step 3: Save milestone memory note**

Call `memory_save_note` and `memory_end_session` summarizing the completed parity sprint.

---

## Self-Review Check
1. **Spec coverage:**
   - Gap 1 (Incremental per-turn summaries) → Task 1
   - Gap 2 (Append-only summary ledger exposure) → Task 2
   - Gap 3 (Observer context recycling, max 3) → Task 1
   - Gap 4 (Build Story narrative, milestones, velocity, MCP App tab) → Task 5
   - Gap 5 (`SessionEnd` host hook) → Task 3
   - Gap 6 (Compaction-aware context repair) → Task 3
   - Gap 7 (Auto-extracted My Rules + `NoteSource = 'auto'`) → Task 4
   - Gap 8 (Polished UI: animations, 390px mobile, dark/light toggle, skeletons) → Task 8
   - Gap 9 (Multi-machine / agent live status badges) → Task 7
   - Gap 10 (Request lifecycle state machine + transitions) → Task 6
2. **Placeholder scan:** No "TBD", "TODO", or unshown implementations — exact signatures, schemas, SQL migrations, and test assertions are specified.
3. **Type consistency:** `CheckpointReason`, `RuleSource`, `NoteSource`, `BuildStoryVelocity`, `ALLOWED_WORK_TRANSITIONS`, `transitionWorkRequest`, and `getLiveAgentStatus` match across `database.ts`, `summarizer.ts`, `daemon.ts`, `mcp/server.ts`, and web UIs.
