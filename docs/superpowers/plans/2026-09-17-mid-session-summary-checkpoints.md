# Mid-Session Summary Checkpoints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close a real gap found by deep-diving claude-mem's source: a long-running Antigravity conversation currently produces exactly ONE summary, 5 minutes after it goes idle, computed from scratch by re-reading every observation since session start — no matter how much happened during it — and worse, the currently-active session is invisible to its own later turns, because `ContextManager.buildContext` only ever reads sessions with `status != 'active'` (`getRecentSessions`). claude-mem avoids both problems with (a) a budget-triggered mid-session flush, appended to a separate summary-history table instead of overwriting a single column, and (b) each flush is a **delta merge on top of the previous one** — its observer model is a persistent multi-turn conversation thread that already has its own prior `<summary>` in context, so the model naturally rolls forward what's newly completed instead of re-deriving the whole narrative every time. Adopt both, without the parts that require host events Antigravity doesn't give us (no `SessionStart`, no `compact`, no true `SessionEnd`) and without literally maintaining a persistent multi-turn chat thread (unnecessary complexity, fragile across daemon restarts) — the same delta-merge benefit is achievable by passing the previous checkpoint's summary text into a fresh one-shot prompt each time.

**Architecture:** Four tasks. A new append-only `session_summary_checkpoints` table (Task 1) plus a non-terminal, delta-aware summarization path that writes to it instead of ending the session (Task 2, refactored out of the existing `SessionSummarizer.summarize`, extended to pass the previous checkpoint forward instead of recomputing from all observations every time). A char-budget tracker in the daemon's `PostToolUse` handler fires that path mid-session (Task 3), independent of and coexisting with the existing 5-minute Stop-debounce (which still produces the final summary and still ends the session, unchanged — now also cheaply delta-merged on top of the latest checkpoint when one exists). Finally, `ContextManager.buildContext` is extended to surface the current project's own still-active session's latest checkpoint, so a long session can finally see its own accumulated progress on a later turn (Task 4) — a capability that doesn't exist today at all, active or otherwise.

**Tech Stack:** TypeScript, better-sqlite3, existing project conventions (assert-based script tests via ts-node, no test framework, no new npm dependencies).

**Spec:** N/A — derived from two source-level deep-dives of claude-mem 13.25.1 performed in this session's research thread: an initial pass over `sqlite/SessionStore.js`/`scripts/worker-service.cjs` (found the append-only `session_summaries` table — its `UNIQUE(memory_session_id)` constraint was explicitly removed by a migration, `removeSessionSummariesUniqueConstraint` — and five flush-trigger reasons: `"stop"`, `"budget"`, `"compact"`, `"idle"`, `"manual"`), and a second, deeper pass (`docs/claude-mem-incremental-summary-deep-dive.md`, independently authored, cross-checked line-by-line against the live bundle for this revision) that found the actual delta-merge mechanism: a persistent `conversationHistory` array, a `"--- MODE SWITCH: PROGRESS SUMMARY ---"` prompt (`function dT(t,e)`), and a 400,000-char observer-recycling cap (`function PA(t,e=4e5)`, `conversationMaxChars()`) — all three confirmed present verbatim in `scripts/worker-service.cjs`. That second doc's own comparison table has two verified errors about THIS project (claims a 30-second idle debounce; actual is `5 * 60 * 1000` at `daemon.ts:230` — and claims version `0.1.0`; actual is `0.2.0`) — corrected here, not carried forward. `"compact"`-triggered re-injection and true `SessionEnd` remain confirmed NOT portable — Antigravity's hook surface (`PreInvocation`/`PreToolUse`/`PostToolUse`/`PostInvocation`/`Stop`, this project's own `hooks.json`) has no equivalent of either.

## Global Constraints

- Do not add new npm dependencies.
- Do not touch `web/viewer-bundle.js` or `web/viewer.html`.
- Do not attempt to detect or react to Antigravity context-window compaction — no such hook exists; do not build speculative infrastructure for it.
- The existing Stop-debounce path (`daemon.ts`, `getOrCreateSessionForConversation`'s pending-finalize timer) and `SessionSummarizer.summarize` (final, session-ending) must remain behaviorally unchanged for the common case (a session that never crosses the budget threshold behaves exactly as it does today).
- New DB table added via the existing migration/schema pattern in `src/core/database.ts`'s `ensureSchema()` (a `CREATE TABLE IF NOT EXISTS` block, consistent with the existing `sessions`/`observations`/`notes` tables — not a `PRAGMA table_info`/`ALTER TABLE` migration, since this is a brand new table, not a new column on an existing one).
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.

---

### Task 1: `session_summary_checkpoints` table

**Files:**
- Modify: `src/core/database.ts` (new table in `ensureSchema()`, new interface, `saveSummaryCheckpoint`, `getLatestCheckpoint`, `getCheckpointsForSession`)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `export interface SummaryCheckpoint { id: string; session_id: string; summary: string; summary_json?: string; reason: 'budget' | 'manual'; created_at: number; }`
- Produces: `MemoryDatabase.saveSummaryCheckpoint(sessionId: string, summary: string, structured: StructuredSummary | null, reason: 'budget' | 'manual'): SummaryCheckpoint`
- Produces: `MemoryDatabase.getLatestCheckpoint(sessionId: string): SummaryCheckpoint | undefined`
- Produces: `MemoryDatabase.getCheckpointsForSession(sessionId: string): SummaryCheckpoint[]`
- Consumes: nothing from other tasks.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // Checkpoints are append-only per session — multiple saves must not
  // overwrite each other, and getLatestCheckpoint must return the newest.
  const checkpointSession = db.createSession(projectPath, 'Checkpoint test session');
  const firstCheckpoint = db.saveSummaryCheckpoint(checkpointSession.id, 'First checkpoint summary', null, 'budget');
  const secondCheckpoint = db.saveSummaryCheckpoint(checkpointSession.id, 'Second checkpoint summary', null, 'budget');
  assert.notStrictEqual(firstCheckpoint.id, secondCheckpoint.id, 'each checkpoint save must insert a new row, not overwrite');
  const allCheckpoints = db.getCheckpointsForSession(checkpointSession.id);
  assert.strictEqual(allCheckpoints.length, 2, 'both checkpoints must be retrievable — this is an append-only history, not a single overwritten column');
  const latest = db.getLatestCheckpoint(checkpointSession.id);
  assert.strictEqual(latest?.summary, 'Second checkpoint summary', 'getLatestCheckpoint must return the most recent one');
  console.log('✓ session_summary_checkpoints is append-only and getLatestCheckpoint returns the newest row');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.saveSummaryCheckpoint is not a function`.

- [x] **Step 3: Write minimal implementation**

Add the interface near `StructuredSummary` in `src/core/database.ts`:

```typescript
export interface SummaryCheckpoint {
  id: string;
  session_id: string;
  summary: string;
  summary_json?: string;
  reason: 'budget' | 'manual';
  created_at: number;
}
```

Add the table to the schema string inside `ensureSchema()`, alongside the other `CREATE TABLE IF NOT EXISTS` blocks:

```sql
      CREATE TABLE IF NOT EXISTS session_summary_checkpoints (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        summary_json TEXT,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
```

Add the methods near `saveStructuredSummary`:

```typescript
  saveSummaryCheckpoint(sessionId: string, summary: string, structured: StructuredSummary | null, reason: 'budget' | 'manual'): SummaryCheckpoint {
    const checkpoint: SummaryCheckpoint = {
      id: `chkpt_${randomUUID()}`,
      session_id: sessionId,
      summary,
      summary_json: structured ? JSON.stringify(structured) : undefined,
      reason,
      created_at: Date.now()
    };
    this.db.prepare(`
      INSERT INTO session_summary_checkpoints (id, session_id, summary, summary_json, reason, created_at)
      VALUES (@id, @session_id, @summary, @summary_json, @reason, @created_at)
    `).run(checkpoint);
    return checkpoint;
  }

  getLatestCheckpoint(sessionId: string): SummaryCheckpoint | undefined {
    return this.db.prepare(
      `SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(sessionId) as SummaryCheckpoint | undefined;
  }

  getCheckpointsForSession(sessionId: string): SummaryCheckpoint[] {
    return this.db.prepare(
      `SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at ASC`
    ).all(sessionId) as SummaryCheckpoint[];
  }
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ session_summary_checkpoints is append-only and getLatestCheckpoint returns the newest row`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add append-only session_summary_checkpoints table"
```

---

### Task 2: Delta-aware, non-terminal checkpoint summarization path

**Files:**
- Modify: `src/gemini/client.ts` (`SummaryGenerator` interface, `summarizeSession`, `summarizeSessionStructured`, `buildSummaryPrompt`, `buildStructuredSummaryPrompt` — each gains an optional "previous" parameter)
- Modify: `src/gemini/summarizer.ts` (extract shared logic, make it delta-aware, add `checkpoint` method)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `SessionSummarizer.checkpoint(sessionId: string, reason: 'budget' | 'manual'): Promise<string>` — computes a summary, but calls `db.saveSummaryCheckpoint(...)` instead of `db.endSession(...)`, and does NOT change the session's `status` — it stays `'active'`.
- Modifies: `SummaryGenerator.summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string>` and `SummaryGenerator.summarizeSessionStructured(userPrompt: string, observations: string[], previousStructured?: StructuredSummary | null): Promise<StructuredSummary | null>` — both gain a third optional parameter. Optional parameters are backward-compatible in TypeScript, so `test/test-memory.ts`'s existing `FakeSummaryGenerator` (which implements the 2-parameter shape) still satisfies the interface unchanged — no edit needed there for the existing tests to keep passing.
- Consumes: `MemoryDatabase.saveSummaryCheckpoint`, `MemoryDatabase.getLatestCheckpoint` (Task 1).

**Design — this is the delta-merge mechanism, adapted from claude-mem's real one:** claude-mem's observer keeps a persistent multi-turn LLM conversation, so the model always has its own prior `<summary>` in context and naturally rolls it forward. We don't want a persistent chat thread (it wouldn't survive a daemon restart, and this project's whole `GeminiClient`/agy-fallback design is one-shot-call-based). The same benefit is achievable statelessly: when a previous checkpoint exists, (a) only fetch observations/notes newer than that checkpoint's `created_at` (not the whole session from the start), and (b) pass the previous checkpoint's summary text into the prompt with an explicit "merge forward" instruction. When no previous checkpoint exists (the common case — a short session, or the very first checkpoint of a long one), behavior is identical to today: all observations, no previous-summary context, same output shape.

- [x] **Step 1: Write the failing test for the delta behavior**

Add to `test/test-memory.ts`. This test needs a fixture that actually records what `previousSummary`/`previousStructured` it was called with — `FakeSummaryGenerator` doesn't need to change for other tests, but this test defines its own local spy:

```typescript
  // checkpoint() must be delta-aware: the second checkpoint in a session must
  // pass the first checkpoint's summary forward and must NOT re-send
  // observations that were already covered by the first checkpoint.
  class SpySummaryGenerator implements SummaryGenerator {
    calls: Array<{ observations: string[]; previousSummary?: string }> = [];
    async summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string> {
      this.calls.push({ observations, previousSummary });
      return `FAKE DELTA SUMMARY call ${this.calls.length}. Padded to satisfy the minimum-length quality gate for this deterministic test fixture used only in this one assertion block.`;
    }
    async summarizeSessionStructured(): Promise<StructuredSummary | null> {
      return null;
    }
  }
  const spy = new SpySummaryGenerator();
  const deltaSummarizer = new SessionSummarizer(db, spy);
  const deltaSession = db.createSession(projectPath, 'Delta checkpoint test session');
  db.saveObservation(deltaSession.id, 'edit_file', { path: 'first.ts' }, undefined);
  const firstCheckpointSummary = await deltaSummarizer.checkpoint(deltaSession.id, 'budget');
  assert.strictEqual(spy.calls.length, 1, 'first checkpoint must call the generator once');
  assert.strictEqual(spy.calls[0].previousSummary, undefined, 'the first checkpoint must have no previous summary to merge forward');

  // Simulate time passing so the second observation is newer than the first checkpoint.
  await new Promise((resolve) => setTimeout(resolve, 5));
  db.saveObservation(deltaSession.id, 'edit_file', { path: 'second.ts' }, undefined);
  await deltaSummarizer.checkpoint(deltaSession.id, 'budget');
  assert.strictEqual(spy.calls.length, 2, 'second checkpoint must call the generator again');
  assert.strictEqual(spy.calls[1].previousSummary, firstCheckpointSummary, 'the second checkpoint must pass the first checkpoint\'s summary forward as previousSummary');
  assert.ok(
    spy.calls[1].observations.some((o) => o.includes('second.ts')) && !spy.calls[1].observations.some((o) => o.includes('first.ts')),
    'the second checkpoint must only include observations newer than the first checkpoint, not re-send the whole session'
  );
  console.log('✓ checkpoint() is delta-aware: merges forward from the previous checkpoint instead of recomputing from scratch');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `deltaSummarizer.checkpoint is not a function`, and `SpySummaryGenerator`'s 3-parameter `summarizeSession` doesn't yet match a `SummaryGenerator` interface that only declares 2.

- [x] **Step 3: Extend the `SummaryGenerator` interface and `GeminiClient`**

In `src/gemini/client.ts`, update the interface:

```typescript
export interface SummaryGenerator {
  summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string>;
  summarizeSessionStructured(userPrompt: string, observations: string[], previousStructured?: StructuredSummary | null): Promise<StructuredSummary | null>;
}
```

Update `summarizeSession` to accept and forward the new parameter to the prompt builder:

```typescript
  async summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string> {
    const prompt = this.buildSummaryPrompt(userPrompt, observations, previousSummary);
    console.error('[Gemini] summarizeSession input', { userPrompt, observationCount: observations.length, hasPrevious: !!previousSummary });
    if (this.mock) {
      return this.viaAgyOrThrow(prompt, 'summarizeSession');
    }
    try {
      return await this.callModelWithBackoff('summarizeSession', prompt, { temperature: 0.3, maxOutputTokens: 800 });
    } catch (err) {
      return this.viaAgyOrThrow(prompt, 'summarizeSession', err);
    }
  }
```

Update `buildSummaryPrompt` (the one Task 1 of the viewer-parity-fixes plan already rewrote to request 3-5 bullet points — read its current content first and extend it, don't revert that change):

```typescript
  private buildSummaryPrompt(userPrompt: string, observations: string[], previousSummary?: string): string {
    const lines = observations.map((obs, i) => `${i + 1}. ${obs}`).join('\n');
    const previousBlock = previousSummary
      ? [
          'Previous progress summary (from earlier in this same session):',
          previousSummary,
          '',
          'New actions taken since that summary:',
          lines,
          '',
          'Merge the previous progress with these new actions into ONE updated summary — roll forward what is now complete, add newly learned things, and drop anything the previous summary listed as "left incomplete" that these new actions actually finished. Do not just concatenate the two.'
        ]
      : ['Actions taken during the session:', lines];

    return [
      'You are summarizing a coding session for a developer memory system.',
      'The summary will be stored and used to restore context in future sessions.',
      '',
      `User goal: ${userPrompt}`,
      '',
      ...previousBlock,
      '',
      'Write a concise summary as 3-5 short bullet points (one line each, starting with "-"), covering:',
      '- What was accomplished (the main outcome)',
      '- Key files/components touched',
      '- Any notable technical decision or trade-off',
      '- What is left incomplete, if anything',
      '',
      'Each bullet must be a single short sentence. Do not write prose paragraphs.',
      'This must be useful enough that a developer reading it cold can understand what happened.'
    ].join('\n');
  }
```

Apply the identical pattern to `summarizeSessionStructured`/`buildStructuredSummaryPrompt` — accept an optional `previousStructured: StructuredSummary | null` parameter, and when present, include its `investigated`/`learned`/`openItems` arrays in the prompt with the same "merge forward, don't just concatenate" instruction, asking the model to return one updated structured object rather than only the delta.

- [x] **Step 4: Rewrite `SessionSummarizer` to be delta-aware**

In `src/gemini/summarizer.ts`, replace the summary-computation logic with a version that accepts an optional prior checkpoint and filters observations/notes to only what's newer than it:

```typescript
  private async computeSummary(sessionId: string, sinceCheckpoint?: SummaryCheckpoint): Promise<{ summary: string; userPrompt: string; compressedTexts: string[]; previousStructured: StructuredSummary | null } | { fallback: string }> {
    const session = this.db.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);

    const sinceTimestamp = sinceCheckpoint?.created_at ?? 0;
    const observations = this.db.getObservationsForSession(sessionId).filter((o) => o.timestamp > sinceTimestamp);
    const compressed = observations.filter((o) => o.status === 'compressed' && o.compressed_data);
    const pendingOrRaw = observations.filter((o) => !o.compressed_data && (o.function_name || o.function_result));
    const notes = this.db.getNotesForSession(sessionId).filter((n) => n.timestamp > sinceTimestamp);

    if (compressed.length === 0 && pendingOrRaw.length === 0 && notes.length === 0 && !sinceCheckpoint) {
      const fallback = `Session started with intent: "${session.user_prompt || 'Development task'}". Work was initiated and session completed.`;
      return { fallback };
    }

    const compressedTexts: string[] = [
      ...compressed.map((o) => o.compressed_data as string),
      ...pendingOrRaw.map((o) => {
        const details = o.function_result || o.function_args || '';
        return `${o.function_name}: ${details.slice(0, 300)}`;
      })
    ];
    for (const note of notes) {
      const parts: string[] = [];
      if (note.user_prompt) parts.push(`User asked: ${note.user_prompt}`);
      if (note.ai_response) parts.push(`AI did: ${note.ai_response}`);
      if (note.annotation) parts.push(`Note: ${note.annotation}`);
      if (parts.length > 0) compressedTexts.push(parts.join('. '));
    }

    const userPrompt = session.user_prompt || 'Coding session';
    const previousSummaryText = sinceCheckpoint?.summary;
    const previousStructured: StructuredSummary | null = sinceCheckpoint?.summary_json ? JSON.parse(sinceCheckpoint.summary_json) : null;

    let summary = '';
    try {
      summary = await this.gemini.summarizeSession(userPrompt, compressedTexts, previousSummaryText);
    } catch (err: any) {
      console.error('[Summarizer] summarizeSession failed, will fall back to a deterministic summary:', err?.message || err);
    }

    let retries = 0;
    while (summary.length < MIN_SUMMARY_LENGTH && retries < MAX_RETRIES) {
      retries++;
      try {
        summary = await this.gemini.summarizeSession(
          `${userPrompt} (IMPORTANT: provide a detailed, comprehensive summary — the previous attempt was too brief)`,
          compressedTexts,
          previousSummaryText
        );
      } catch (err: any) {
        console.error('[Summarizer] Retry attempt failed:', err?.message || err);
      }
    }

    if (summary.length < MIN_SUMMARY_LENGTH) {
      summary = this.enrichShortSummary(summary, session.user_prompt, compressedTexts);
    }

    return { summary, userPrompt, compressedTexts, previousStructured };
  }
```

Rewrite `summarize` (final, session-ending) to pass the latest checkpoint forward when one exists — cheaper and better for a long session, byte-identical behavior to today when none exists:

```typescript
  async summarize(sessionId: string): Promise<string> {
    const latestCheckpoint = this.db.getLatestCheckpoint(sessionId);
    const result = await this.computeSummary(sessionId, latestCheckpoint);
    if ('fallback' in result) {
      this.db.endSession(sessionId, result.fallback, 'summarized');
      return result.fallback;
    }
    const { summary, userPrompt, compressedTexts, previousStructured } = result;
    this.db.endSession(sessionId, summary, 'summarized');
    try {
      const structured = await this.gemini.summarizeSessionStructured(userPrompt, compressedTexts, previousStructured);
      if (structured) this.db.saveStructuredSummary(sessionId, structured);
    } catch (err: any) {
      console.error('[Summarizer] Structured summary failed, continuing without it:', err?.message || err);
    }
    return summary;
  }
```

Add the new non-terminal method:

```typescript
  async checkpoint(sessionId: string, reason: 'budget' | 'manual'): Promise<string> {
    const latestCheckpoint = this.db.getLatestCheckpoint(sessionId);
    const result = await this.computeSummary(sessionId, latestCheckpoint);
    const summary = 'fallback' in result ? result.fallback : result.summary;
    let structured: StructuredSummary | null = null;
    if (!('fallback' in result)) {
      try {
        structured = await this.gemini.summarizeSessionStructured(result.userPrompt, result.compressedTexts, result.previousStructured);
      } catch (err: any) {
        console.error('[Summarizer] Checkpoint structured summary failed, continuing without it:', err?.message || err);
      }
    }
    this.db.saveSummaryCheckpoint(sessionId, summary, structured, reason);
    return summary;
  }
```

Add the import for `StructuredSummary` and `SummaryCheckpoint` at the top of `summarizer.ts`:

```typescript
import { MemoryDatabase, StructuredSummary, SummaryCheckpoint } from '../core/database';
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ checkpoint() is delta-aware: merges forward from the previous checkpoint instead of recomputing from scratch`

- [x] **Step 6: Full suite + build (regression check)**

Run: `npm run test:unit` (full file — confirms the `computeSummary` rewrite didn't change `summarize()`'s existing behavior for sessions with no checkpoint, since all prior summarize-related tests must still pass unchanged) then `npm run build`
Expected: both clean.

- [x] **Step 7: Commit**

```bash
git add src/gemini/client.ts src/gemini/summarizer.ts test/test-memory.ts
git commit -m "feat: add delta-aware, non-terminal checkpoint summarization path"
```

---

### Task 3: Budget-triggered mid-session checkpoint firing

**Files:**
- Modify: `src/core/settings-store.ts` (new `summaryBudgetChars` setting)
- Modify: `src/worker/daemon.ts` (PostToolUse handler, new in-memory char-budget tracker)

**Interfaces:**
- Produces: `PersistedSettings.summaryBudgetChars: number` (default `20000`).
- Consumes: `SessionSummarizer.checkpoint` (Task 2).

**Design:** track accumulated raw observation text (function args + result length) per session in an in-memory `Map<string, number>` on `MemoryDaemon`, incremented in the PostToolUse handler right after `saveObservation`. When the accumulated count crosses `summaryBudgetChars`, fire `summarizer.checkpoint(session.id, 'budget')` asynchronously (fire-and-forget — this must never block the hook response, matching this project's existing pattern of async compression) and reset that session's counter to 0.

- [x] **Step 1: Extend settings**

In `src/core/settings-store.ts`:

```typescript
export interface PersistedSettings {
  recentLimit: number;
  summaryBudgetChars: number;
}

const DEFAULT_SETTINGS: PersistedSettings = { recentLimit: 5, summaryBudgetChars: 20000 };

function settingsPath(dataDir: string): string {
  return path.join(dataDir, 'settings.json');
}

export function loadSettings(dataDir: string): PersistedSettings {
  try {
    const raw = fs.readFileSync(settingsPath(dataDir), 'utf-8');
    const parsed = JSON.parse(raw);
    const recentLimit = Number(parsed.recentLimit);
    const summaryBudgetChars = Number(parsed.summaryBudgetChars);
    return {
      recentLimit: Number.isFinite(recentLimit) && recentLimit >= 1 ? recentLimit : DEFAULT_SETTINGS.recentLimit,
      summaryBudgetChars: Number.isFinite(summaryBudgetChars) && summaryBudgetChars >= 1000 ? summaryBudgetChars : DEFAULT_SETTINGS.summaryBudgetChars
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
```

(`saveSettings` is unchanged — it already serializes whatever shape `PersistedSettings` is.)

- [x] **Step 2: Add the tracker and firing logic to `daemon.ts`**

Add a new private field near `conversationToSession`:

```typescript
  private sessionCharBudget: Map<string, number> = new Map();
```

In the PostToolUse hook handler (`src/worker/daemon.ts`, the `if (req.method === 'POST' && url.pathname === '/hook/PostToolUse')` block), insert this immediately after the existing `this.db.updateObservationResult(obs.id, toolResult);` line (both `toolArgs` and `toolResult` are already in scope by that point):

```typescript
      const argsLen = toolArgs ? JSON.stringify(toolArgs).length : 0;
      const accumulated = (this.sessionCharBudget.get(session.id) || 0) + argsLen + toolResult.length;
      if (accumulated >= this.settings.summaryBudgetChars) {
        this.sessionCharBudget.set(session.id, 0);
        this.summarizer.checkpoint(session.id, 'budget')
          .then((summary) => {
            this.log('Daemon', `Budget checkpoint saved for session ${session.id}`, { chars: accumulated });
            this.broadcast('session_checkpoint', { sessionId: session.id, summary });
          })
          .catch((err) => this.log('Daemon', 'Budget checkpoint failed', { error: err.message }));
      } else {
        this.sessionCharBudget.set(session.id, accumulated);
      }
```

Clean up the counter when a session ends, in the Stop-hook debounce callback's `finally` block (the one that already does `this.conversationToSession.delete(conversationId)`):

```typescript
          } finally {
            this.conversationToSession.delete(conversationId);
            this.sessionCharBudget.delete(sessionId!);
          }
```

- [x] **Step 3: Build**

Run: `npm run build`
Expected: clean.

- [x] **Step 4: Regression check**

Run: `npm run test:unit`
Expected: clean — this task has no new unit-testable pure logic beyond what Task 1/2 already cover (the tracker itself is simple arithmetic inside an HTTP handler, exercised by `test/test-all-phases.ts`'s manual verification below, not a new assert-based unit test).

- [x] **Step 5: Commit**

```bash
git add src/core/settings-store.ts src/worker/daemon.ts
git commit -m "feat: fire a budget-triggered mid-session summary checkpoint"
```

---

### Task 4: Surface the current session's latest checkpoint in context injection

**Files:**
- Modify: `src/core/context-manager.ts` (`buildContext`, `formatContext`)
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `MemoryDatabase.getActiveSessions(projectPath?: string): Session[]` (already exists, from the conversation-scoped-sessions plan) and `MemoryDatabase.getLatestCheckpoint(sessionId: string): SummaryCheckpoint | undefined` (Task 1).
- No signature change to `buildContext` — same `BuildContextOptions` in, same `string` out; the new section is additive.

**Why:** `ContextManager.buildContext` only ever reads sessions via `getRecentSessions`, which filters `status != 'active'` — the session currently in progress is invisible to itself on a later turn. This is a capability that doesn't exist in this codebase at all today, active or otherwise, not a regression to fix.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // The current project's own still-active session's latest checkpoint must
  // appear in buildContext — today an active session is invisible to itself.
  const contextManager = new ContextManager(db);
  const activeCheckpointSession = db.createSession(projectPath, 'Long session in progress');
  db.saveSummaryCheckpoint(activeCheckpointSession.id, 'Refactored the auth module so far', null, 'budget');
  const contextWithActiveSession = contextManager.buildContext({ projectPath, currentPrompt: '' });
  assert.ok(contextWithActiveSession.includes('Refactored the auth module so far'), 'buildContext must surface the active session\'s latest checkpoint summary');
  assert.ok(/in progress/i.test(contextWithActiveSession), 'the active session\'s section must be labeled distinctly from completed sessions');
  console.log('✓ buildContext surfaces the current active session\'s latest checkpoint');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — the checkpoint text does not appear anywhere in the built context string.

- [x] **Step 3: Write minimal implementation**

In `src/core/context-manager.ts`, modify `buildContext` to also fetch active sessions and pass them through:

```typescript
  buildContext({ projectPath, currentPrompt = '', recentLimit = 5, searchLimit = 3 }: BuildContextOptions): string {
    const recent = this.db.getRecentSessions(projectPath, recentLimit);
    const relevant = currentPrompt
      ? this.db.searchSessionsRanked(projectPath, currentPrompt, searchLimit)
      : [];

    const sessions = this.deduplicate([...recent, ...relevant]);
    const includedSessionIds = new Set(sessions.map((s) => s.id));

    const relatedNotes = currentPrompt
      ? this.db
          .searchNotes(projectPath, currentPrompt, 8)
          .filter((n) => !includedSessionIds.has(n.session_id))
      : [];

    const activeSessions = this.db.getActiveSessions(projectPath);

    return this.formatContext(sessions, relatedNotes, activeSessions);
  }
```

Add an `activeSessions` parameter to `formatContext` and a new section, inserted right after the `parts.push('Use these past sessions to ground your response.');` line (before the completed-sessions loop):

```typescript
  private formatContext(sessions: Session[], relatedNotes: NoteWithSession[] = [], activeSessions: Session[] = []): string {
    if (sessions.length === 0 && relatedNotes.length === 0 && activeSessions.length === 0) {
      return 'No prior memory for this project.';
    }

    const parts: string[] = [];
    parts.push('# Antigravity Memory Context');
    parts.push('Use these past sessions to ground your response.');

    if (activeSessions.length > 0) {
      activeSessions.forEach((active) => {
        const checkpoint = this.db.getLatestCheckpoint(active.id);
        if (!checkpoint) return;
        parts.push(`\n## Session in progress (started ${new Date(active.created_at).toISOString().split('T')[0]})`);
        if (active.user_prompt) parts.push(`Task: ${active.user_prompt}`);
        parts.push(`So far: ${checkpoint.summary.length > MAX_PROSE_SUMMARY_CHARS ? checkpoint.summary.slice(0, MAX_PROSE_SUMMARY_CHARS) + '…' : checkpoint.summary}`);
      });
    }

    if (sessions.length > 0) {
```

(The rest of `formatContext` — the completed-sessions loop and the related-notes section — is unchanged; only the new `if (activeSessions.length > 0)` block and the updated function signature/early-return condition are new.)

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ buildContext surfaces the current active session's latest checkpoint`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/core/context-manager.ts test/test-memory.ts
git commit -m "feat: surface the current active session's latest checkpoint in context injection"
```

---

## Manual Verification

After all four tasks are committed and built, restart the daemon (kill the process on port 37788 so `hook-runner.ts` respawns it with the new build):

1. **Budget checkpoint firing (Task 3):** temporarily lower `summaryBudgetChars` via `POST /api/settings` (e.g. to `500`) to make it easy to trigger, then perform a couple of tool calls with substantial args/results in a live session. Confirm via `sqlite3 data/*.db "SELECT session_id, reason, created_at FROM session_summary_checkpoints ORDER BY created_at DESC LIMIT 5"` that a checkpoint row appears without the session ending (`SELECT status FROM sessions WHERE id = '<id>'` still shows `active`).
2. **Self-visible long session (Task 4):** in that same still-active, still-in-progress session, trigger another turn (another `PreInvocation`) and confirm the injected context now includes a `## Session in progress` block reflecting the checkpoint just captured — this is context the model could not see about its own current session before this plan.
3. **No regression to the common case:** a short session that never crosses the budget threshold should behave identically to before this plan — one checkpoint-free summary, produced by the existing Stop-debounce path, session correctly ended.

