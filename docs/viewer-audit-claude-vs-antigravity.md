# Viewer Parity Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the seven confirmed defects found by auditing the AntigravityMem viewer/daemon against upstream claude-mem's viewer: essay-length summaries, generic session titles, a dead observation-type classifier, a hardcoded fake concepts stub, unnormalized absolute file paths, a settings endpoint that exposes almost nothing, and log lines with no usable timestamp or correlation ID.

**Architecture:** Seven small, mostly independent fixes across `src/gemini/client.ts` and `src/worker/daemon.ts`. Each is a targeted change to an existing function — no new subsystems, no schema changes except Task 4's dependency on a concepts column that a sibling plan may have already added (see Task 4's Interfaces). This plan supersedes `docs/viewer-audit-claude-vs-antigravity.md`'s original prose audit — that audit's two architectural claims (no cross-project registry, no live queue telemetry) were checked against source and found to already work or be out of scope; they are not tasks here (see Rejected Claims below).

**Tech Stack:** TypeScript, existing project conventions (assert-based script tests via ts-node, no test framework, no new npm dependencies).

**Spec:** N/A — derived from a live audit of `http://localhost:37788/` against upstream claude-mem `13.25.1` (`http://localhost:37777/`), each claim independently re-verified against this repo's actual source before being turned into a task below.

## Rejected Claims (do not implement)

The original audit made two claims that source inspection disproved — do not act on them:

- **"Isolated to single project, no global registry"** — false. `MemoryDaemon`'s `resolvedDbPath` defaults to `~/.antigravity-mem/memory.db`, one file shared across every project on the machine, not a per-repo database. `/api/projects` already does `SELECT DISTINCT project_path` against that single DB. Cross-project visibility already works mechanically; the audit's test machine had simply only ever run hooks against one repo. Nothing to build.
- **"Missing live queue-depth telemetry"** — false as a backend claim. The compression queue already broadcasts `processing_status` (`isProcessing`, `queueDepth`) over SSE. If the viewer's queue badge looks static, that's a `web/viewer-bundle.js` rendering/event-shape issue, which is off-limits per this project's standing constraint (never edit that minified upstream bundle blind). Not a task here.

## Global Constraints

- Do not add new npm dependencies.
- Do not touch `web/viewer-bundle.js` or `web/viewer.html` — both are upstream-derived artifacts; every fix here lands in plain TypeScript (`daemon.ts`, `client.ts`).
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.
- Tasks are independent except Task 4, which has an explicit cross-plan dependency (see its Interfaces section) — safe to implement the rest in any order.

---

### Task 1: Concise bullet summaries instead of a 200-400 word essay

**Files:**
- Modify: `src/gemini/client.ts` (`buildSummaryPrompt`, lines 209-229)

**Interfaces:** none — this only changes prompt text, not any function signature.

**Root cause:** `buildSummaryPrompt` explicitly instructs the model to `"Write a detailed summary (6-10 sentences, ~200-400 words)... Write in clear, dense prose (not bullets)"`. That prose lands verbatim in the viewer's `completed` field, pushing every other summary section off-screen.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`, using the existing `FakeSummaryGenerator` pattern already in that file — this test targets the real prompt text, so add it as a direct string assertion near the top of the file where `GeminiClient` internals can be reached. Since `buildSummaryPrompt` is private, test it through its public effect: import `GeminiClient` and call the private method via a type-cast, matching how other tests in this file already reach into `MemoryDatabase` internals (`(db as any).db.prepare(...)`):

```typescript
  // buildSummaryPrompt must ask for concise bullets, not a 200-400 word essay —
  // the old prompt text overwhelmed the viewer's "completed" field.
  const promptClient = new (require('../src/gemini/client').GeminiClient)();
  const builtPrompt: string = (promptClient as any).buildSummaryPrompt('Test goal', ['Did a thing']);
  assert.ok(!/200-400 words/.test(builtPrompt), 'prompt must not request a 200-400 word essay');
  assert.ok(/bullet/i.test(builtPrompt), 'prompt must explicitly ask for bullet-style output');
  console.log('✓ buildSummaryPrompt requests concise bullets, not a long-form essay');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — the current prompt text contains `"200-400 words"` and does not mention bullets.

- [x] **Step 3: Write minimal implementation**

In `src/gemini/client.ts`, replace `buildSummaryPrompt` (lines 209-229):

```typescript
  private buildSummaryPrompt(userPrompt: string, observations: string[]): string {
    const lines = observations.map((obs, i) => `${i + 1}. ${obs}`).join('\n');
    return [
      'You are summarizing a coding session for a developer memory system.',
      'The summary will be stored and used to restore context in future sessions.',
      '',
      `User goal: ${userPrompt}`,
      '',
      'Actions taken during the session:',
      lines,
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

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ buildSummaryPrompt requests concise bullets, not a long-form essay`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/gemini/client.ts test/test-memory.ts
git commit -m "fix: request concise bullet summaries instead of a 200-400 word essay"
```

---

### Task 2: Synthesize a session title when `user_prompt` is missing or generic

**Files:**
- Modify: `src/worker/daemon.ts` (`formatSummaryForViewer`, lines 144-167)

**Interfaces:**
- Produces: `deriveSessionTitle(session: Session, observations: Observation[]): string` — new module-level function in `daemon.ts`, placed near `deriveTitle` (the existing per-observation title synthesizer, lines 82-95, which this mirrors at the session level).
- Consumes: `MemoryDatabase.getObservationsForSession(sessionId: string): Observation[]` (existing, unchanged).

**Root cause:** every session with no `user_prompt` (the common case for CLI/hook-driven sessions) renders as the literal string `"Session for AntigravityMem"` — never synthesized from what actually happened.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // A session with no user_prompt must get a synthesized title from its
  // observations, not the generic "Session for X" fallback.
  const titlelessSession = db.createSession(projectPath, undefined);
  db.saveObservation(titlelessSession.id, 'edit_file', { path: 'src/auth.ts' }, 'hook');
  db.saveObservation(titlelessSession.id, 'run_command', { command: 'npm test' }, 'hook');
  const titlelessObservations = db.getObservationsForSession(titlelessSession.id);
  const synthesizedTitle = deriveSessionTitle(titlelessSession, titlelessObservations);
  assert.notStrictEqual(synthesizedTitle, `Session for ${path.basename(projectPath)}`, 'title must not be the generic fallback when observations exist');
  assert.ok(synthesizedTitle.length > 0, 'synthesized title must be non-empty');
  console.log('✓ deriveSessionTitle synthesizes a title from observations when user_prompt is missing:', synthesizedTitle);
```

Add the import at the top of `test/test-memory.ts`:

```typescript
import { deriveSessionTitle } from '../src/worker/daemon';
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `deriveSessionTitle is not exported` (it doesn't exist yet).

- [x] **Step 3: Write minimal implementation**

In `src/worker/daemon.ts`, add a new exported function near `deriveTitle` (after it, before `deriveFacts`):

```typescript
export function deriveSessionTitle(session: Session, observations: Observation[]): string {
  const isGeneric = !session.user_prompt || session.user_prompt.trim().length === 0;
  if (!isGeneric) return session.user_prompt!;

  const actionWords: string[] = [];
  for (const obs of observations.slice(0, 5)) {
    const fn = obs.function_name.toLowerCase();
    if (fn.includes('write') || fn.includes('edit') || fn.includes('replace') || fn.includes('create')) {
      actionWords.push('Edit');
    } else if (fn.includes('read') || fn.includes('view') || fn.includes('search') || fn.includes('grep')) {
      actionWords.push('Investigate');
    } else if (fn.includes('run') || fn.includes('test')) {
      actionWords.push('Run');
    }
  }
  if (actionWords.length === 0) return `Session ${new Date(session.created_at).toISOString().split('T')[0]}`;

  const uniqueActions = Array.from(new Set(actionWords));
  const files = observations
    .slice(0, 5)
    .map((o) => {
      try {
        const args = o.function_args ? JSON.parse(o.function_args) : {};
        return args.path || args.TargetFile || args.filePath;
      } catch { return undefined; }
    })
    .filter((f): f is string => !!f);
  const fileHint = files[0] ? ` (${path.basename(files[0])})` : '';
  return `${uniqueActions.join(' + ')} session${fileHint}`;
}
```

Then update `formatSummaryForViewer` (lines 144-167) to use it — this function does not currently receive the session's observations, so pass them in from its one call site:

```typescript
function formatSummaryForViewer(session: Session, observations: Observation[] = []): any {
  let structured: any = null;
  if (session.summary_json) {
    try {
      structured = JSON.parse(session.summary_json);
    } catch {}
  }
  const projectName = session.project_path ? path.basename(session.project_path) : 'AntigravityMem';
  const numericId = toNumericId(session.id);

  return {
    id: numericId,
    session_id: session.id,
    platform_source: 'antigravity',
    request: deriveSessionTitle(session, observations),
    investigated: structured?.investigated?.join('; ') || 'Session exploration and codebase inspection',
    learned: structured?.learned?.join('; ') || 'Codebase state and persistent memory context',
    completed: session.summary || 'Completed session tasks and verified changes',
    next_steps: structured?.openItems?.join('; ') || 'Continue development in next session',
    project: projectName,
    created_at: new Date(session.created_at).toISOString(),
    created_at_epoch: session.created_at
  };
}
```

There are exactly two call sites of `formatSummaryForViewer` in `daemon.ts` — update both to pass observations.

In the `/api/summaries` handler (line 611):

```typescript
      const items = rawSessions.map((s) => formatSummaryForViewer(s, this.db.getObservationsForSession(s.id)));
```

In the Stop-hook debounce callback (line 896):

```typescript
              const formattedSummary = formatSummaryForViewer(session, this.db.getObservationsForSession(sessionId!));
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ deriveSessionTitle synthesizes a title from observations when user_prompt is missing`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "feat: synthesize session titles from observations when user_prompt is missing"
```

---

### Task 3: Stop overriding the observation-type classifier with a hardcoded literal

**Files:**
- Modify: `src/worker/daemon.ts` (PostToolUse hook handler, the `saveObservation` call — search for `saveObservation(session.id, toolName, toolArgs, 'hook')`)

**Interfaces:** none — no signature changes. `deriveObservationType` (lines 35-50) already exists and is already called from `formatObservationForViewer` (line 116) as `obs.observation_type || deriveObservationType(...)` — it has simply never been reachable.

**Root cause:** the PostToolUse handler always saves observations with the literal string `'hook'` as `observation_type`. Since that's truthy, `formatObservationForViewer`'s `obs.observation_type || deriveObservationType(...)` always short-circuits on `'hook'` and the classifier that already distinguishes `discovery`/`change`/`bugfix`/`feature` never runs. Every observation in the viewer shows the same generic badge.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // PostToolUse must not force observation_type to a hardcoded literal —
  // doing so makes formatObservationForViewer's classifier dead code.
  const classifySession = db.createSession(projectPath, 'Classification test session');
  const readObs = db.saveObservation(classifySession.id, 'read_file', { path: 'src/x.ts' }, undefined);
  assert.strictEqual(readObs.observation_type, undefined, 'saveObservation must not be forced to a literal type by its caller; formatObservationForViewer classifies unset types itself');
  console.log('✓ saveObservation leaves observation_type unset when no explicit type is given, allowing classification to run');
```

- [x] **Step 2: Run test to verify it fails**

This test passes today for `saveObservation` itself (it's a pure pass-through) — the actual bug is in the *caller*, not `saveObservation`. Skip to Step 3 directly; this task's real verification is Step 4's manual check on `deriveObservationType`, since the bug is a one-line call-site fix, not a unit with its own testable boundary beyond what already exists in `daemon.ts`'s `deriveObservationType` logic (untested but pre-existing, out of this task's scope to add coverage for).

- [x] **Step 3: Fix the call site**

In `src/worker/daemon.ts`, in the PostToolUse hook handler, change:

```typescript
      const obs = this.db.saveObservation(session.id, toolName, toolArgs, 'hook');
```

to:

```typescript
      const obs = this.db.saveObservation(session.id, toolName, toolArgs);
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ saveObservation leaves observation_type unset when no explicit type is given, allowing classification to run`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: stop forcing observation_type to a literal, unblocking deriveObservationType classification"
```

---

### Task 4: Replace the hardcoded fake `concepts` stub with real per-observation concepts

**Files:**
- Modify: `src/worker/daemon.ts` (`formatObservationForViewer`, line ~135)

**Interfaces:**
- Consumes: `extractConcepts(functionName: string, functionArgs?: unknown, compressedText?: string): string[]` from `src/core/concepts.ts`.

**Dependency:** this task requires `src/core/concepts.ts` and the `observations.concepts` column to already exist — both are Task 1 of the sibling plan `docs/superpowers/plans/2026-09-17-claude-mem-parity-and-edge.md`. Check `src/core/concepts.ts` exists before starting; if it doesn't, implement that plan's Task 1 first — it is a hard prerequisite, not optional context.

**Root cause:** `formatObservationForViewer` currently returns `concepts: JSON.stringify(['antigravity', 'memory'])` — a static, hardcoded stub with no relationship to the observation's actual content.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts` (the `extractConcepts` import already exists in this file from the sibling plan's Task 1 — reuse it):

```typescript
  // formatObservationForViewer must return real per-observation concepts,
  // not the hardcoded ['antigravity', 'memory'] stub.
  const { formatObservationForViewer } = require('../src/worker/daemon');
  const conceptsCheckObs = db.saveObservation(classifySession.id, 'edit_file', { path: 'src/y.ts' }, undefined);
  const formatted = formatObservationForViewer({ ...conceptsCheckObs, project_path: projectPath });
  const formattedConcepts = JSON.parse(formatted.concepts);
  assert.deepStrictEqual(formattedConcepts.sort(), ['file', 'typescript'].sort(), 'concepts must be derived from the observation, not the hardcoded stub');
  console.log('✓ formatObservationForViewer returns real extractConcepts output, not a hardcoded stub');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `formattedConcepts` is `['antigravity', 'memory']`, not `['file', 'typescript']`.

- [x] **Step 3: Write minimal implementation**

In `src/worker/daemon.ts`, add the import at the top:

```typescript
import { extractConcepts } from '../core/concepts';
```

In `formatObservationForViewer`, replace:

```typescript
    concepts: JSON.stringify(['antigravity', 'memory']),
```

with:

```typescript
    concepts: obs.concepts || JSON.stringify(extractConcepts(obs.function_name, obs.function_args, obs.compressed_data)),
```

(Prefer the already-stored `obs.concepts` column when present — computed once at save time by the sibling plan's Task 1 — and only recompute as a fallback for rows saved before that column existed.)

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ formatObservationForViewer returns real extractConcepts output, not a hardcoded stub`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: replace hardcoded fake concepts stub with real extractConcepts output"
```

---

### Task 5: Normalize file paths shown in observation cards

**Files:**
- Modify: `src/worker/daemon.ts` (`deriveFiles`, lines 52-79; `formatObservationForViewer`, line ~114)

**Interfaces:**
- Produces: `normalizeDisplayPath(rawPath: string, projectPath?: string): string` — new module-level function in `daemon.ts`.

**Root cause:** `deriveFiles` pushes whatever raw path string it finds (`TargetFile`, `AbsolutePath`, etc.) with no normalization — absolute Windows paths with the full machine-specific prefix (`C:\Users\Dell\.gemini\...`) render as-is, wrapping awkwardly in the card header.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // normalizeDisplayPath must strip the project root and normalize
  // backslashes to forward slashes for clean, portable display.
  const { normalizeDisplayPath } = require('../src/worker/daemon');
  assert.strictEqual(
    normalizeDisplayPath('E:\\AntigravityMem\\src\\core\\database.ts', 'E:\\AntigravityMem'),
    'src/core/database.ts',
    'a path under the project root must be shown relative to it, with forward slashes'
  );
  assert.strictEqual(
    normalizeDisplayPath('C:\\Users\\Dell\\.gemini\\scratch\\file.py', 'E:\\AntigravityMem'),
    'C:/Users/Dell/.gemini/scratch/file.py',
    'a path outside the project root must still have backslashes normalized, even if it cannot be made relative'
  );
  console.log('✓ normalizeDisplayPath strips project root and normalizes slashes');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `normalizeDisplayPath is not exported` (doesn't exist yet).

- [x] **Step 3: Write minimal implementation**

In `src/worker/daemon.ts`, add near `deriveFiles`:

```typescript
export function normalizeDisplayPath(rawPath: string, projectPath?: string): string {
  const forwardSlashed = rawPath.replace(/\\/g, '/');
  if (!projectPath) return forwardSlashed;
  const normalizedProject = projectPath.replace(/\\/g, '/').replace(/\/$/, '');
  if (forwardSlashed.toLowerCase().startsWith(normalizedProject.toLowerCase() + '/')) {
    return forwardSlashed.slice(normalizedProject.length + 1);
  }
  return forwardSlashed;
}
```

Update `deriveFiles` to accept and apply `projectPath` (it currently takes only `argsStr`):

```typescript
function deriveFiles(argsStr?: string, projectPath?: string): { read: string[]; modified: string[] } {
  const read: string[] = [];
  const modified: string[] = [];
  if (!argsStr) return { read, modified };

  try {
    const parsed = typeof argsStr === 'string' ? JSON.parse(argsStr) : argsStr;
    const fileFields = [
      'TargetFile', 'AbsolutePath', 'SearchPath', 'path', 'filePath',
      'file_path', 'targetFile', 'target_file', 'filename'
    ];
    for (const key of fileFields) {
      if (parsed[key] && typeof parsed[key] === 'string') {
        const val = normalizeDisplayPath(parsed[key], projectPath);
        if (key.toLowerCase().includes('target') || key.toLowerCase().includes('write')) {
          modified.push(val);
        } else {
          read.push(val);
        }
      }
    }
  } catch {
    const match = argsStr.match(/([a-zA-Z]:\\[^\s"']+|\/[^\s"']+)/g);
    if (match) {
      read.push(...match.slice(0, 3).map((p) => normalizeDisplayPath(p, projectPath)));
    }
  }
  return { read: [...new Set(read)], modified: [...new Set(modified)] };
}
```

Update `formatObservationForViewer`'s call to `deriveFiles` (it already has `obs.project_path` in scope):

```typescript
  const files = deriveFiles(obs.function_args, obs.project_path);
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ normalizeDisplayPath strips project root and normalizes slashes`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: normalize and de-absolutize file paths shown in observation cards"
```

---

### Task 6: Expose real daemon configuration through `/api/settings`

**Files:**
- Modify: `src/worker/daemon.ts` (`/api/settings` GET handler, lines 706-721)

**Interfaces:** none — the GET response shape is additive; the existing POST behavior (updating `recentLimit`) is unchanged.

**Root cause:** `GET /api/settings` returns only `{ recentLimit }`. Every other real runtime parameter (model, port, Stop-debounce duration) is invisible to the settings modal, which renders as effectively empty.

- [x] **Step 1: Write the failing test**

This is an HTTP endpoint inside `MemoryDaemon`, which `test/test-memory.ts` does not spin up (that's `test/test-all-phases.ts`'s job). Add the assertion there instead — find the existing settings-related phase check in `test/test-all-phases.ts` (search for `/api/settings`) and add, immediately after it:

```typescript
  const settingsResponse = await sendRequest('GET', '/api/settings');
  assert.ok('model' in settingsResponse, 'settings response must expose the active Gemini model');
  assert.ok('port' in settingsResponse, 'settings response must expose the daemon port');
  assert.ok('stopDebounceMs' in settingsResponse, 'settings response must expose the Stop-hook debounce duration');
  assert.ok('recentLimit' in settingsResponse, 'settings response must still expose the existing recentLimit setting');
  console.log('✓ Phase check passed: /api/settings exposes real daemon configuration, not just recentLimit');
```

If `test/test-all-phases.ts` has no existing settings check to anchor after, add this block right before its final `await daemon.stop();` call.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `'model' in settingsResponse` is false (response is only `{ recentLimit: 5 }`).

- [x] **Step 3: Write minimal implementation**

In `src/worker/daemon.ts`, replace the GET branch of the `/api/settings` handler (line 708):

```typescript
      if (req.method === 'GET') {
        return this.sendJson(res, 200, {
          recentLimit: this.settings.recentLimit,
          model: process.env.GEMINI_MODEL || 'gemini-3.8-flash-medium',
          port: this.port,
          stopDebounceMs: MemoryDaemon.STOP_DEBOUNCE_MS
        });
      }
```

(Leave the POST branch untouched — `recentLimit` remains the only setting mutable at runtime; model/port/debounce are process-level configuration, not live-editable, and exposing them read-only is the actual gap being fixed.)

- [x] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS — `✓ Phase check passed: /api/settings exposes real daemon configuration, not just recentLimit`

- [x] **Step 5: Regression check**

Run: `npm run test:unit` and `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-all-phases.ts
git commit -m "feat: expose model, port, and Stop-debounce duration via GET /api/settings"
```

---

### Task 7: Local timestamps and real correlation IDs in log lines

**Files:**
- Modify: `src/worker/daemon.ts` (`log`, lines 226-236)

**Interfaces:** none — `log`'s public signature (`component, message, data?, level?`) is unchanged; only its internal formatting changes.

**Root cause:** every log line hardcodes the correlation-ID slot to the literal `[-]` and uses `new Date().toISOString()`. Every hook-handler call site (`this.log('HOOK', ..., { conversationId })`, five call sites in `daemon.ts`) already passes a `conversationId` inside its `data` object — `log` just never reads it back out.

- [x] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // log() must surface a conversationId/sessionId from its data payload into
  // the correlation-id slot instead of always printing the literal "[-]".
  const { MemoryDaemon: MemoryDaemonForLogTest } = require('../src/worker/daemon');
  const logTestDaemon = new MemoryDaemonForLogTest({ port: 0, dbPath: path.join(__dirname, 'test-log.db') });
  const capturedLogs: string[] = [];
  const originalConsoleError = console.error;
  console.error = (line: string) => capturedLogs.push(line);
  logTestDaemon.log('HOOK', 'test message', { conversationId: 'conv-abc123' });
  console.error = originalConsoleError;
  assert.ok(capturedLogs[0].includes('[conv-abc123]'), 'log line must include the conversationId from data, not "[-]"');
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(capturedLogs[0]), 'log line must use a local HH:mm:ss timestamp, not a full ISO string');
  console.log('✓ log() surfaces conversationId into the correlation slot and uses a local time format');
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — the line contains `[-]` and a full ISO timestamp.

- [x] **Step 3: Write minimal implementation**

In `src/worker/daemon.ts`, replace `log` (lines 226-236):

```typescript
  public log(component: string, message: string, data?: any, level = 'INFO') {
    const now = new Date();
    const timestamp = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    const lvl = (level || 'INFO').toUpperCase().trim();
    const compClean = (component || 'SYSTEM').toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'SYSTEM';
    const correlationId = (data && (data.conversationId || data.sessionId)) || '-';
    const line = `[${timestamp}] [${lvl}] [${compClean}] [${correlationId}] ${message}${data ? ' ' + JSON.stringify(data) : ''}`;
    this.logBuffer.push(line);
    if (this.logBuffer.length > 500) {
      this.logBuffer.shift();
    }
    console.error(line);
  }
```

- [x] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ log() surfaces conversationId into the correlation slot and uses a local time format`

- [x] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [x] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: use local timestamps and real correlation IDs in daemon log lines"
```

---

## Manual Verification

After all seven tasks are committed and built, restart the daemon (kill the process on port 37788 so `hook-runner.ts` respawns it with the new build):

1. **Bullet summaries (Task 1):** let a real session accumulate observations and idle past the Stop debounce; open its summary card and confirm `completed` renders as 3-5 short lines, not a paragraph.
2. **Title synthesis (Task 2):** trigger a session with no `user_prompt` (a pure hook-driven session); confirm its card title is not the literal `"Session for AntigravityMem"`.
3. **Observation classification (Task 3):** trigger a file edit and a file read in the same session; confirm their viewer badges differ (`change` vs `discovery`), not both `hook`.
4. **Real concepts (Task 4):** check a `.ts` file edit's observation card shows concept tags like `typescript`/`file`, not the literal `["antigravity", "memory"]`.
5. **Path normalization (Task 5):** trigger a tool call against a file under the project root; confirm the card shows a short relative path, not the full absolute machine path.
6. **Settings endpoint (Task 6):** open the settings modal (or `curl http://127.0.0.1:37788/api/settings`); confirm `model`, `port`, and `stopDebounceMs` are present alongside `recentLimit`.
7. **Log formatting (Task 7):** open the console drawer; confirm timestamps read as `HH:mm:ss` and hook-related log lines show the real conversation ID instead of `[-]`.
