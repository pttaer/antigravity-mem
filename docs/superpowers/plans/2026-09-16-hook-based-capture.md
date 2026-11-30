# Hook-Based Deterministic Capture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `antigravity-memory`'s voluntary MCP-tool-call capture (Gemini must choose to call `memory_save_note`/`memory_observe`/etc.) with deterministic capture wired through Antigravity's native `hooks.json` lifecycle events — `PreInvocation` (context injection), `PreToolUse` (observation capture), and `Stop` (session summarization) — so memory works whether or not the model ever calls a memory tool.

**Architecture:** Three new standalone Node scripts under `src/hooks/` are registered as `hooks.json` command handlers. They read the event's JSON payload from stdin, resolve/create a session keyed by Antigravity's `conversationId` (new DB column), do a fast synchronous SQLite read/write, and — for anything requiring a Gemini call — `spawn(..., {detached: true}).unref()` the *existing* `antigravity-mem compress`/`summarize` CLI commands so the hook itself returns in well under its timeout budget. Existing MCP tools stay registered but are re-labeled manual/debug tools; they are no longer the primary capture path. No new daemon/socket process is introduced — SQLite (already WAL-mode) plus detached background spawns is sufficient and is the smallest thing that works.

**Tech Stack:** TypeScript, `better-sqlite3`, Node `child_process.spawn`, existing `commander` CLI (`src/cli/index.ts`), existing `@google/generative-ai` client. No new dependencies.

**Spec:** This plan's design rationale is the conversation preceding it (harsh gap analysis of `antigravity-memory` vs. `claude-mem`, plus live inspection of `C:\Users\Dell\.gemini\antigravity-cli\builtin\skills\agy-customizations\docs\hooks.md` and the real, currently-active `C:\Users\Dell\.gemini\config\hooks.json`). There is no separate spec document — this header plus Global Constraints below is the spec of record.

## Global Constraints

- **hooks.json format is event-keyed at the top level**, verified against the live file at `C:\Users\Dell\.gemini\config\hooks.json`: `{"PreInvocation": [...], "PreToolUse": [...], "PostToolUse": [...], "PostInvocation": [...], "Stop": [...]}`, each an array of `{matcher, hooks: [{name, type, command, timeout}]}`. Trust this over the doc's alternate name-keyed example — the live file is what Antigravity actually reads today.
- **Hook handler objects support only `name`, `type`, `command`, `timeout`** — there is no `env` field. Hook scripts cannot receive `GEMINI_API_KEY` / `ANTIGRAVITY_MEM_DB` via hooks.json the way MCP config passes `env`; they must read a locally persisted config file instead (Task 2).
- **Hooks run synchronously and block the agent loop** (`hooks.md` line 331) — every hook script must return well under its configured `timeout` (10000ms in this plan). Any Gemini API call must be offloaded to a detached background process, never awaited inline in `PreInvocation`/`PreToolUse`.
- **`PreToolUse` must always output `{"decision":"allow"}`** — this plan never blocks or asks for a tool call; a capture failure must never break the user's actual workflow (fail-open).
- **`Stop` must never output `{"decision":"continue"}`** unless intentionally forcing the agent to keep going — this plan only ever returns `{}` (allow the stop) after kicking off a background summarize.
- **Existing MCP tools (`memory_start_session`, `memory_save_note`, `memory_observe`, `memory_end_session`) are kept, not deleted**, per explicit decision — hooks become the real capture path; these tools are re-labeled manual/debug only.
- **Command execution on Windows runs via `cmd /c`** (per `hooks.md`) — always use absolute paths (no `~`-relative shell assumptions) and quote paths containing spaces.
- **Merging into `hooks.json` must be additive**, never destructive — re-running `antigravity-mem init` must only touch the `antigravity-memory`-named handler inside each event's `matcher: "*"` group, leaving any other plugin's hooks (e.g. `claude-mem`) untouched. This generalizes the existing lesson in `FAILS.MD` about `merge: false` wiping MCP config.
- **No new runtime dependency** (no bun, no IPC daemon, no HTTP server) — reuse `better-sqlite3` WAL mode + detached `child_process.spawn` for everything async.
- **Follow existing test convention**: this repo has no test framework — `test/test-memory.ts` is a single `assert`-based script run via `ts-node` (`npm test`). New automated checks extend that file the same way; do not introduce Jest/Mocha/etc.

---

### Task 1: Session ↔ Antigravity conversationId correlation

**Files:**
- Modify: `src/core/database.ts`
- Modify: `test/test-memory.ts`

**Interfaces:**
- Produces: `Session.conversation_id?: string`, `MemoryDatabase.createSession(projectPath: string, userPrompt?: string, conversationId?: string): Session` (3rd param added, backward compatible), `MemoryDatabase.getSessionByConversationId(conversationId: string): Session | undefined`

- [ ] **Step 1: Write the failing assertions**

Append to `test/test-memory.ts`, immediately before the `// 10. Close and cleanup` block (currently line 94):

```typescript
  // 11. Conversation-id correlation (hook capture support)
  const convId = 'conv_test_123';
  const session2 = db.createSession(projectPath, undefined, convId);
  assert.strictEqual(session2.conversation_id, convId, 'createSession should store conversation_id');
  const found = db.getSessionByConversationId(convId);
  assert(found, 'Should find session by conversation id');
  assert.strictEqual(found!.id, session2.id, 'getSessionByConversationId should return the matching session');
  console.log('✓ Session correlated by conversation_id:', session2.id);

  const notFound = db.getSessionByConversationId('conv_does_not_exist');
  assert.strictEqual(notFound, undefined, 'Unknown conversation_id should return undefined');
  console.log('✓ Unknown conversation_id returns undefined');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL with a TypeScript error — `Expected 1-2 arguments, but got 3` (createSession) and/or `Property 'getSessionByConversationId' does not exist on type 'MemoryDatabase'`.

- [ ] **Step 3: Add the column, migration, and methods**

In `src/core/database.ts`, add `conversation_id?: string;` to the `Session` interface (after `id: string;`, line 10):

```typescript
export interface Session {
  id: string;
  conversation_id?: string;
  project_path: string;
  user_prompt?: string;
  summary?: string;
  created_at: number;
  ended_at?: number;
  status: SessionStatus;
  total_observations: number;
  tokens_saved: number;
}
```

Replace `createSession` (currently lines 82-104) with:

```typescript
  createSession(projectPath: string, userPrompt?: string, conversationId?: string): Session {
    const session: Session = {
      id: `sess_${uuidv4()}`,
      conversation_id: conversationId,
      project_path: projectPath,
      user_prompt: userPrompt,
      summary: undefined,
      created_at: Date.now(),
      ended_at: undefined,
      status: 'active',
      total_observations: 0,
      tokens_saved: 0
    };

    const stmt = this.db.prepare(`
      INSERT INTO sessions (
        id, conversation_id, project_path, user_prompt, summary, created_at, ended_at,
        status, total_observations, tokens_saved
      ) VALUES (@id, @conversation_id, @project_path, @user_prompt, @summary, @created_at,
        @ended_at, @status, @total_observations, @tokens_saved)
    `);
    stmt.run(session);
    return session;
  }

  getSessionByConversationId(conversationId: string): Session | undefined {
    return this.db.prepare(
      `SELECT * FROM sessions WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(conversationId) as Session | undefined;
  }
```

Add `conversation_id TEXT` to the `sessions` table in the schema string inside `ensureSchema` (currently lines 380-390):

```typescript
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        conversation_id TEXT,
        project_path TEXT NOT NULL,
        user_prompt TEXT,
        summary TEXT,
        created_at INTEGER NOT NULL,
        ended_at INTEGER,
        status TEXT DEFAULT 'active',
        total_observations INTEGER DEFAULT 0,
        tokens_saved INTEGER DEFAULT 0
      );
```

Immediately after `this.db.exec(schema);` at the end of `ensureSchema` (currently line 470), add a migration call and its implementation:

```typescript
    this.db.exec(schema);
    this.migrateConversationIdColumn();
  }

  private migrateConversationIdColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    const hasColumn = cols.some((c) => c.name === 'conversation_id');
    if (!hasColumn) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN conversation_id TEXT`);
    }
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_sessions_conversation_id ON sessions(conversation_id)`);
  }
```

(This closes the `ensureSchema` method one line later than before — make sure the final `}` after the migration call closes `ensureSchema`, and the class itself still closes correctly at the end of the file.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, ending with `✓ All verification tests passed cleanly!` including the two new checkmark lines.

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: correlate sessions to Antigravity conversationId"
```

---

### Task 2: Local config file for hook-script env (hooks.json cannot pass env)

**Files:**
- Create: `src/core/config.ts`
- Modify: `src/gemini/client.ts`
- Modify: `src/cli/init.ts`

**Interfaces:**
- Produces: `loadLocalConfig(): LocalConfig`, `saveLocalConfig(cfg: LocalConfig): void`, `resolveDbPath(): string`, `resolveApiKey(): string`, `resolveModel(): string` from `src/core/config.ts`
- Consumes (Task 1): none

- [ ] **Step 1: Create the config module**

Create `src/core/config.ts`:

```typescript
import fs from 'fs';
import path from 'path';
import os from 'os';

export interface LocalConfig {
  apiKey?: string;
  dbPath?: string;
  model?: string;
}

const CONFIG_PATH = path.join(os.homedir(), '.antigravity-mem', 'config.json');

export function loadLocalConfig(): LocalConfig {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return {};
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

export function saveLocalConfig(cfg: LocalConfig): void {
  const dir = path.dirname(CONFIG_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const merged = { ...loadLocalConfig(), ...cfg };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2) + '\n');
}

export function resolveDbPath(): string {
  return (
    process.env.ANTIGRAVITY_MEM_DB ||
    loadLocalConfig().dbPath ||
    path.join(os.homedir(), '.antigravity-mem', 'memory.db')
  );
}

export function resolveApiKey(): string {
  return process.env.GEMINI_API_KEY || loadLocalConfig().apiKey || '';
}

export function resolveModel(): string {
  return process.env.GEMINI_MODEL || loadLocalConfig().model || 'gemini-2.5-flash-lite';
}
```

Why this exists: `hooks.json` handler objects only support `name`/`type`/`command`/`timeout` (no `env`), confirmed against both the live `hooks.json` and `hooks.md`. Hook scripts (Tasks 4-6) run as bare `node <script>.js` processes with no way to receive `GEMINI_API_KEY` or `ANTIGRAVITY_MEM_DB` from the hook config itself, so they read this file instead.

- [ ] **Step 2: Wire GeminiClient to fall back to the local config**

In `src/gemini/client.ts`, add the import at the top (after line 1):

```typescript
import { resolveApiKey, resolveModel } from '../core/config';
```

Replace the constructor's default parameter and model line (currently lines 14 and 28):

```typescript
  constructor(private apiKey: string = process.env.GEMINI_API_KEY || resolveApiKey()) {
```

```typescript
    this.modelName = process.env.GEMINI_MODEL || resolveModel();
```

- [ ] **Step 3: Persist config during `init`**

In `src/cli/init.ts`, add the import (after line 13):

```typescript
import { saveLocalConfig } from '../core/config';
```

After the API key is confirmed (immediately after `success('API key configured');`, currently line 151), add:

```typescript
  saveLocalConfig({ apiKey, dbPath: DB_PATH, model: 'gemini-2.5-flash-lite' });
  success('Local config saved for hook scripts (~/.antigravity-mem/config.json)');
```

- [ ] **Step 4: Manual verification (no automated test — touches real home directory)**

This file reads/writes the real `~/.antigravity-mem/config.json`, which an automated test run must not clobber on a dev machine — verify by hand instead:

Run:
```bash
npm run build
node -e "const {saveLocalConfig, loadLocalConfig} = require('./dist/core/config'); saveLocalConfig({apiKey:'test-key'}); console.log(loadLocalConfig());"
```
Expected: prints `{ apiKey: 'test-key', dbPath: undefined, model: undefined }` or similar, and `~/.antigravity-mem/config.json` now contains `{"apiKey":"test-key"}`. Manually delete/restore that file afterward if it held a real key before this test.

- [ ] **Step 5: Commit**

```bash
git add src/core/config.ts src/gemini/client.ts src/cli/init.ts
git commit -m "feat: persist API key/db path locally for hook scripts"
```

---

### Task 3: Shared hook utilities (stdin reader, session resolver)

**Files:**
- Create: `src/hooks/stdin.ts`
- Create: `src/hooks/session-resolver.ts`
- Modify: `test/test-memory.ts`

**Interfaces:**
- Consumes (Task 1): `MemoryDatabase.getSessionByConversationId`, `MemoryDatabase.createSession(projectPath, userPrompt?, conversationId?)`
- Produces: `readStdinJson<T>(): Promise<T>` from `src/hooks/stdin.ts`; `resolveSession(db: MemoryDatabase, conversationId: string, projectPath: string): Session` from `src/hooks/session-resolver.ts` — used by Tasks 4-6

- [ ] **Step 1: Write the failing assertion for resolveSession**

Append to `test/test-memory.ts`, right after the Task 1 additions (before `// 10. Close and cleanup`):

```typescript
  // 12. resolveSession: create-then-reuse by conversationId
  const { resolveSession } = require('../src/hooks/session-resolver');
  const convId2 = 'conv_resolver_test';
  const resolvedFirst = resolveSession(db, convId2, projectPath);
  assert.strictEqual(resolvedFirst.conversation_id, convId2, 'first resolveSession call should create a session with this conversationId');
  const resolvedSecond = resolveSession(db, convId2, projectPath);
  assert.strictEqual(resolvedSecond.id, resolvedFirst.id, 'second resolveSession call with same conversationId should reuse the same session');
  console.log('✓ resolveSession creates once, reuses on repeat calls:', resolvedFirst.id);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/hooks/session-resolver'`.

- [ ] **Step 3: Implement the two utility modules**

Create `src/hooks/stdin.ts`:

```typescript
export function readStdinJson<T = any>(): Promise<T> {
  return new Promise((resolve, reject) => {
    let raw = '';
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => { raw += chunk; });
    process.stdin.on('end', () => {
      try {
        resolve(raw.trim() ? JSON.parse(raw) : ({} as T));
      } catch (err) {
        reject(err);
      }
    });
    process.stdin.on('error', reject);
  });
}
```

Create `src/hooks/session-resolver.ts`:

```typescript
import { MemoryDatabase, Session } from '../core/database';

export function resolveSession(db: MemoryDatabase, conversationId: string, projectPath: string): Session {
  const existing = db.getSessionByConversationId(conversationId);
  if (existing) return existing;
  return db.createSession(projectPath, undefined, conversationId);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, including `✓ resolveSession creates once, reuses on repeat calls: sess_...`.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/stdin.ts src/hooks/session-resolver.ts test/test-memory.ts
git commit -m "feat: add shared stdin/session-resolver utilities for hook scripts"
```

---

### Task 4: PreInvocation hook — deterministic context injection

**Files:**
- Create: `src/hooks/pre-invocation.ts`

**Interfaces:**
- Consumes (Task 2): `resolveDbPath()`; (Task 3): `readStdinJson<T>()`, `resolveSession(db, conversationId, projectPath)`
- Consumes (existing): `MemoryDatabase` (`src/core/database.ts`), `ContextManager.buildContext(options)` (`src/core/context-manager.ts`)
- Produces: compiles to `dist/hooks/pre-invocation.js`, registered in `hooks.json` under `PreInvocation` by Task 7

- [ ] **Step 1: Implement the script**

Create `src/hooks/pre-invocation.ts`:

```typescript
#!/usr/bin/env node
import { MemoryDatabase } from '../core/database';
import { ContextManager } from '../core/context-manager';
import { resolveDbPath } from '../core/config';
import { resolveSession } from './session-resolver';
import { readStdinJson } from './stdin';

interface PreInvocationInput {
  conversationId: string;
  workspacePaths: string[];
}

async function main() {
  const input = await readStdinJson<PreInvocationInput>();
  const projectPath = input.workspacePaths?.[0] || process.cwd();

  const db = new MemoryDatabase(resolveDbPath());
  try {
    const session = resolveSession(db, input.conversationId, projectPath);
    const contextManager = new ContextManager(db);
    const contextBlock = contextManager.buildContext({
      projectPath,
      currentPrompt: session.user_prompt || ''
    });

    process.stdout.write(JSON.stringify({
      injectSteps: [{ ephemeralMessage: contextBlock }]
    }));
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('[hook:pre-invocation]', err);
  process.stdout.write(JSON.stringify({}));
});
```

Fail-open on error: stdout must always be valid JSON so a bug here never breaks the agent's turn — worst case, no context gets injected that turn.

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `dist/hooks/pre-invocation.js` exists, no TypeScript errors.

- [ ] **Step 3: Manual verification with a live-shaped payload**

Run (PowerShell or bash, adjust quoting per shell):
```bash
echo '{"conversationId":"conv_manual_1","workspacePaths":["E:/AntigravityMem"]}' | node dist/hooks/pre-invocation.js
```
Expected: stdout is a single JSON object like `{"injectSteps":[{"ephemeralMessage":"No prior memory for this project."}]}` (or real context if `E:/AntigravityMem` already has sessions in your dev DB). Confirm no stack trace was printed to stdout (stderr is fine).

- [ ] **Step 4: Commit**

```bash
git add src/hooks/pre-invocation.ts
git commit -m "feat: add PreInvocation hook for deterministic context injection"
```

---

### Task 5: PreToolUse hook — deterministic observation capture

**Files:**
- Create: `src/hooks/pre-tool-use.ts`

**Interfaces:**
- Consumes (Task 2): `resolveDbPath()`; (Task 3): `readStdinJson<T>()`, `resolveSession(db, conversationId, projectPath)`
- Consumes (existing): `MemoryDatabase.saveObservation(sessionId, functionName, functionArgs?, observationType?)`, existing CLI command `antigravity-mem compress -o <id>` (`src/cli/index.ts`, currently lines 204-223)
- Produces: compiles to `dist/hooks/pre-tool-use.js`, registered in `hooks.json` under `PreToolUse` by Task 7

- [ ] **Step 1: Implement the script**

Create `src/hooks/pre-tool-use.ts`:

```typescript
#!/usr/bin/env node
import path from 'path';
import { spawn } from 'child_process';
import { MemoryDatabase } from '../core/database';
import { resolveDbPath } from '../core/config';
import { resolveSession } from './session-resolver';
import { readStdinJson } from './stdin';

interface PreToolUseInput {
  conversationId: string;
  workspacePaths: string[];
  toolCall: { name: string; args: Record<string, unknown> };
}

const CLI_ENTRY = path.join(__dirname, '..', 'cli', 'index.js');

function spawnBackgroundCompress(observationId: string, dbPath: string) {
  const child = spawn(process.execPath, [CLI_ENTRY, 'compress', '-o', observationId], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, ANTIGRAVITY_MEM_DB: dbPath }
  });
  child.unref();
}

async function main() {
  const input = await readStdinJson<PreToolUseInput>();
  const projectPath = input.workspacePaths?.[0] || process.cwd();
  const dbPath = resolveDbPath();

  const db = new MemoryDatabase(dbPath);
  try {
    const session = resolveSession(db, input.conversationId, projectPath);
    const obs = db.saveObservation(session.id, input.toolCall.name, input.toolCall.args, 'tool_call');
    // ponytail: PostToolUse's payload carries no result/args (only stepIdx/error per
    // hooks.md), so this captures intent (args) only, compressed as-is. Richer
    // pre+post pairing needs parsing transcriptPath's transcript.jsonl for the actual
    // tool result — add that if args-only summaries prove too thin in practice.
    spawnBackgroundCompress(obs.id, dbPath);
  } finally {
    db.close();
  }

  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

main().catch((err) => {
  console.error('[hook:pre-tool-use]', err);
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
});
```

`decision: 'allow'` is unconditional, including in the catch block — this hook must never block or ask for a real tool call because memory capture failed.

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `dist/hooks/pre-tool-use.js` exists, no TypeScript errors.

- [ ] **Step 3: Manual verification with a live-shaped payload**

```bash
set MOCK_GEMINI=1
echo '{"conversationId":"conv_manual_2","workspacePaths":["E:/AntigravityMem"],"toolCall":{"name":"write_to_file","args":{"path":"foo.ts","content":"..."}}}' | node dist/hooks/pre-tool-use.js
```
(On bash: `MOCK_GEMINI=1` prefix instead of `set`.)

Expected: stdout is exactly `{"decision":"allow"}`. Then run `antigravity-mem stats` (or query the DB directly) and confirm an observation row for `write_to_file` exists and — after a second or two, since compression runs in a detached background process — has `status = 'compressed'` with `compressed_data` populated (mock text, since `MOCK_GEMINI=1`).

- [ ] **Step 4: Commit**

```bash
git add src/hooks/pre-tool-use.ts
git commit -m "feat: add PreToolUse hook for deterministic observation capture"
```

---

### Task 6: Stop hook — deterministic session summarization

**Files:**
- Create: `src/hooks/stop.ts`

**Interfaces:**
- Consumes (Task 2): `resolveDbPath()`; (Task 3): `readStdinJson<T>()`
- Consumes (existing): `MemoryDatabase.getSessionByConversationId` (Task 1), existing CLI command `antigravity-mem summarize -s <id>` (`src/cli/index.ts`, currently lines 236-247)
- Produces: compiles to `dist/hooks/stop.js`, registered in `hooks.json` under `Stop` by Task 7

- [ ] **Step 1: Implement the script**

Create `src/hooks/stop.ts`:

```typescript
#!/usr/bin/env node
import path from 'path';
import { spawn } from 'child_process';
import { MemoryDatabase } from '../core/database';
import { resolveDbPath } from '../core/config';
import { readStdinJson } from './stdin';

interface StopInput {
  conversationId: string;
  terminationReason: string;
}

const CLI_ENTRY = path.join(__dirname, '..', 'cli', 'index.js');

function spawnBackgroundSummarize(sessionId: string, dbPath: string) {
  const child = spawn(process.execPath, [CLI_ENTRY, 'summarize', '-s', sessionId], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, ANTIGRAVITY_MEM_DB: dbPath }
  });
  child.unref();
}

async function main() {
  const input = await readStdinJson<StopInput>();
  const dbPath = resolveDbPath();

  const db = new MemoryDatabase(dbPath);
  try {
    const session = db.getSessionByConversationId(input.conversationId);
    if (session && session.status === 'active') {
      spawnBackgroundSummarize(session.id, dbPath);
    }
  } finally {
    db.close();
  }

  process.stdout.write(JSON.stringify({}));
}

main().catch((err) => {
  console.error('[hook:stop]', err);
  process.stdout.write(JSON.stringify({}));
});
```

Never emit `{"decision":"continue"}` — this hook only ever allows the stop; it just kicks off a background summary first.

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `dist/hooks/stop.js` exists, no TypeScript errors.

- [ ] **Step 3: Manual verification with a live-shaped payload**

```bash
set MOCK_GEMINI=1
node -e "const {MemoryDatabase}=require('./dist/core/database'); const db=new MemoryDatabase(); const s=db.createSession('E:/AntigravityMem', 'manual stop-hook test', 'conv_manual_3'); db.saveObservation(s.id, 'edit_file', {path:'x.ts'}); console.log(s.id); db.close();"
echo '{"conversationId":"conv_manual_3","terminationReason":"model_stop"}' | node dist/hooks/stop.js
```
Expected: stop hook prints `{}`. After a couple seconds (background summarize), re-query the session (`antigravity-mem stats`, or a small `node -e` reading `getSession`) and confirm `status` is now `summarized` with a non-empty `summary`.

- [ ] **Step 4: Commit**

```bash
git add src/hooks/stop.ts
git commit -m "feat: add Stop hook for deterministic session summarization"
```

---

### Task 7: Wire hooks.json during init, keep MCP tools as manual/debug, update docs

**Files:**
- Modify: `src/cli/init.ts`
- Modify: `src/cli/index.ts`
- Modify: `src/mcp/server.ts`
- Modify: `README.md`
- Modify: `ProjectMemory.md`

**Interfaces:**
- Consumes (Task 2): `saveLocalConfig`
- Produces: `writeHooksConfig(): void` in `src/cli/init.ts`, called from `runInit()`

- [ ] **Step 1: Add hooks.json writer to init.ts**

In `src/cli/init.ts`, add near the top, after the existing `SUPPORTED_IDES` block (after line 60):

```typescript
// ─── Lifecycle hooks (hooks.json) ────────────────────────────────────────────

interface HookHandler {
  name: string;
  type: 'command';
  command: string;
  timeout: number;
}

interface HookGroup {
  matcher: string;
  hooks: HookHandler[];
}

type HooksFile = Record<string, HookGroup[]>;

const HOOKS_CONFIG_PATH = path.join(HOME, '.gemini', 'config', 'hooks.json');
const DIST_HOOKS_DIR = path.join(__dirname, '..', 'hooks');
const HOOK_NAME = 'antigravity-memory';

function upsertHook(config: HooksFile, event: string, command: string, timeout: number): void {
  const groups = config[event] ?? (config[event] = []);
  let group = groups.find((g) => g.matcher === '*');
  if (!group) {
    group = { matcher: '*', hooks: [] };
    groups.push(group);
  }
  const handler: HookHandler = { name: HOOK_NAME, type: 'command', command, timeout };
  const idx = group.hooks.findIndex((h) => h.name === HOOK_NAME);
  if (idx >= 0) group.hooks[idx] = handler;
  else group.hooks.push(handler);
}

function writeHooksConfig(): void {
  const dir = path.dirname(HOOKS_CONFIG_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  let config: HooksFile = {};
  if (fs.existsSync(HOOKS_CONFIG_PATH)) {
    try {
      config = JSON.parse(fs.readFileSync(HOOKS_CONFIG_PATH, 'utf-8'));
    } catch {
      config = {};
    }
  }

  const nodeBin = process.execPath;
  upsertHook(config, 'PreInvocation', `"${nodeBin}" "${path.join(DIST_HOOKS_DIR, 'pre-invocation.js')}"`, 10000);
  upsertHook(config, 'PreToolUse', `"${nodeBin}" "${path.join(DIST_HOOKS_DIR, 'pre-tool-use.js')}"`, 10000);
  upsertHook(config, 'Stop', `"${nodeBin}" "${path.join(DIST_HOOKS_DIR, 'stop.js')}"`, 10000);

  fs.writeFileSync(HOOKS_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
}
```

This is additive by construction: `upsertHook` only ever touches the array entry whose `name === 'antigravity-memory'`, leaving every other named handler (e.g. `claude-mem`) in place — mirrors the `merge: true` fix already documented in `FAILS.MD` for MCP config, generalized to hooks.json.

- [ ] **Step 2: Call it from runInit and persist local config**

In `src/cli/init.ts`, add the import (after line 13):

```typescript
import { saveLocalConfig } from '../core/config';
```

Immediately after `success('API key configured');` (currently line 151):

```typescript
  saveLocalConfig({ apiKey, dbPath: DB_PATH, model: 'gemini-2.5-flash-lite' });
  success('Local config saved for hook scripts (~/.antigravity-mem/config.json)');
```

(Note: this step and Task 2 Step 3 are the same edit — if Task 2 is done first, skip re-adding it here.)

After the IDE config loop (after the `for (const ide of selectedIdes) { ... }` block, currently ending at line 230, before the `// ─── Done ─` comment):

```typescript
  log('');
  try {
    writeHooksConfig();
    success(`Lifecycle hooks installed to ${HOOKS_CONFIG_PATH}`);
  } catch (err: any) {
    warn(`Failed to write hooks.json: ${err.message}`);
  }
```

- [ ] **Step 3: Update the post-install summary text**

Replace the "What happens now" block (currently lines 239-251) with:

```typescript
  log('What happens now:');
  log('');
  log('  1. Run: antigravity-mem verify  (checks setup)');
  log('  2. Restart your IDE(s)');
  log('  3. Memory now captures automatically via lifecycle hooks —');
  log('     no tool calls required from the model.');
  log('  4. Manual/debug MCP tools are still available if you want to');
  log('     inspect or annotate sessions by hand:');
  log('     • memory_get_context         — preview context for a project');
  log('     • memory_list_sessions       — browse session history');
  log('     • memory_save_note           — add a manual annotation');
  log('     • memory_cleanup_sessions    — prune stale/old sessions');
  log('     • memory_delete_session      — remove a specific session');
```

- [ ] **Step 4: Add a hooks.json check to `verify`**

In `src/cli/index.ts`, inside the `verify` command action (currently lines 41-111), after the "Check 3: Gemini API key" block and before "Check 4: Database connectivity" (before line 96), add:

```typescript
    // Check: hooks.json has our lifecycle hooks installed
    const hooksConfigPath = path.join(HOME, '.gemini', 'config', 'hooks.json');
    try {
      const hooksConfig = JSON.parse(fs.readFileSync(hooksConfigPath, 'utf-8'));
      const events = ['PreInvocation', 'PreToolUse', 'Stop'];
      const missing = events.filter(
        (evt) => !(hooksConfig[evt] || []).some((g: any) => (g.hooks || []).some((h: any) => h.name === 'antigravity-memory'))
      );
      if (missing.length === 0) {
        console.log('  ✅ Lifecycle hooks installed for PreInvocation, PreToolUse, Stop');
      } else {
        console.log(`  ❌ Missing lifecycle hooks: ${missing.join(', ')}. Run: antigravity-mem init`);
        ok = false;
      }
    } catch {
      console.log('  ❌ hooks.json not found or invalid:', hooksConfigPath, '— Run: antigravity-mem init');
      ok = false;
    }
```

- [ ] **Step 5: Demote the capture-path MCP tool descriptions**

In `src/mcp/server.ts`, update the description strings only (no behavior change) for these four tools:

`memory_start_session` (currently line 47):
```typescript
  'Manual/debug only — sessions are now created automatically by the PreInvocation lifecycle hook. Use this only if you need to force-create a session outside the normal flow.',
```

`memory_save_note` (currently line 108):
```typescript
  'Manual/debug only — add a free-form annotation to the active session. Automatic capture (via PreToolUse hook) already records tool calls; use this for extra context a hook cannot see, like a decision explained only in the chat.',
```

`memory_observe` (currently line 209):
```typescript
  'Manual/debug only — the PreToolUse lifecycle hook already records every tool call automatically. Use this only to log something that happened outside a tool call.',
```

`memory_end_session` (currently line 160):
```typescript
  'Manual/debug only — sessions are now summarized automatically by the Stop lifecycle hook when the agent loop ends. Use this to force an early summary before the session naturally ends.',
```

- [ ] **Step 6: Update README.md and ProjectMemory.md**

In `README.md`:
- Replace the paragraph starting "Inspired by [Claude-Mem]..." (currently lines 16) to drop the "Antigravity doesn't have those yet" claim, e.g.: "Inspired by [Claude-Mem](https://github.com/thedotmack/claude-mem) ([docs](https://docs.claude-mem.ai/introduction)). Like Claude-Mem, this uses native lifecycle hooks (`PreInvocation`/`PreToolUse`/`Stop`) for fully automatic capture — no tool-call cooperation required from the model — but stays 100% free by running on the Gemini free tier instead of a paid cloud worker."
- Replace the "How It Works" diagram (currently lines 81-110) to show hook-driven flow instead of "Gemini calls memory_get_context" / "Gemini calls memory_save_note" / "Gemini calls memory_end_session".
- Update the "How This Compares to Claude-Mem" table's "Memory Capture" row (currently line 185) to `Automatic via lifecycle hooks` for both columns, and add a row `**Cost to run**` — `Requires Claude API` vs `Free (Gemini free tier)` if not already distinct enough.
- Update the "Architecture" file tree (currently lines 137-149) to add:
  ```
  │   ├── hooks/pre-invocation.ts  # PreInvocation hook — injects context
  │   ├── hooks/pre-tool-use.ts    # PreToolUse hook — captures + compresses observations
  │   ├── hooks/stop.ts            # Stop hook — triggers session summarization
  │   ├── core/config.ts           # Local config (API key/db path) for hook scripts
  ```

In `ProjectMemory.md`, add a line under "Architecture" (after the "MCP Server" bullet, currently line 10):
```
- **Lifecycle Hooks**: `src/hooks/pre-invocation.ts`, `src/hooks/pre-tool-use.ts`, `src/hooks/stop.ts` registered in `~/.gemini/config/hooks.json` by `init` — this is now the primary capture path; MCP tools are manual/debug only.
```

- [ ] **Step 7: Build and commit**

Run: `npm run build`
Expected: no TypeScript errors.

```bash
git add src/cli/init.ts src/cli/index.ts src/mcp/server.ts README.md ProjectMemory.md
git commit -m "feat: install lifecycle hooks during init, demote MCP tools to manual use"
```

---

### Task 8: End-to-end manual verification

**Files:** none (verification only)

- [ ] **Step 1: Full build**

Run: `npm run build`
Expected: no errors, `dist/hooks/pre-invocation.js`, `dist/hooks/pre-tool-use.js`, `dist/hooks/stop.js`, `dist/core/config.js` all present.

- [ ] **Step 2: Snapshot the real hooks.json before touching it**

```bash
cp "$HOME/.gemini/config/hooks.json" "$HOME/.gemini/config/hooks.json.bak"
```

- [ ] **Step 3: Run init and confirm additive merge**

Run: `node dist/cli/index.js init` (answer prompts; reuse existing key if offered), then:

```bash
diff "$HOME/.gemini/config/hooks.json.bak" "$HOME/.gemini/config/hooks.json"
```

Expected: the diff shows only new `{"name":"antigravity-memory", ...}` entries added inside each event's `matcher:"*"` group — every existing `claude-mem`-named entry is still present, byte-for-byte, in the new file.

- [ ] **Step 4: Confirm `verify` passes**

Run: `node dist/cli/index.js verify`
Expected: all checks show `✅`, including the new hooks.json check from Task 7 Step 4.

- [ ] **Step 5: Simulate a full session lifecycle**

```bash
set MOCK_GEMINI=1
echo '{"conversationId":"conv_e2e_1","workspacePaths":["E:/AntigravityMem"]}' | node dist/hooks/pre-invocation.js
echo '{"conversationId":"conv_e2e_1","workspacePaths":["E:/AntigravityMem"],"toolCall":{"name":"write_to_file","args":{"path":"demo.ts"}}}' | node dist/hooks/pre-tool-use.js
echo '{"conversationId":"conv_e2e_1","terminationReason":"model_stop"}' | node dist/hooks/stop.js
```

Wait 2-3 seconds for the detached background processes, then:

```bash
node dist/cli/index.js stats
```

Expected: session count incremented by 1, observation count incremented by 1, and (query the DB directly if `stats` doesn't show it) the session for `conv_e2e_1` has `status = 'summarized'` with a non-empty `summary` — achieved with zero MCP tool calls made by any model.

- [ ] **Step 6: Restore hooks.json backup if this was a throwaway test run**

```bash
mv "$HOME/.gemini/config/hooks.json.bak" "$HOME/.gemini/config/hooks.json"
```

(Skip this step if you want to keep the newly-installed hooks active.)

---

## Self-Review

**Spec coverage:** Deterministic `PreInvocation` context injection (Task 4), deterministic `PreToolUse` observation capture (Task 5), deterministic `Stop` summarization (Task 6), session correlation by `conversationId` (Task 1), env-passing workaround since hooks.json has no `env` field (Task 2), additive hooks.json wiring mirroring the existing `FAILS.MD` merge lesson (Task 7), MCP tools kept but demoted per the explicit decision (Task 7 Step 5), end-to-end proof with zero model tool-call cooperation (Task 8). `PostToolUse`/`PostInvocation` are explicitly out of scope (documented in Task 5's ponytail comment and in Global Constraints) since their payload carries no tool result data to justify wiring them yet.

**Placeholder scan:** No TBD/TODO markers; every step has literal code, exact file paths, and line-number anchors taken from the files as read during planning.

**Type consistency:** `Session.conversation_id` (Task 1) is consumed identically by `resolveSession` (Task 3), `pre-invocation.ts` (Task 4), `pre-tool-use.ts` (Task 5), and `stop.ts` (Task 6). `resolveDbPath`/`resolveApiKey`/`resolveModel` (Task 2) are consumed with matching names and signatures everywhere they're imported. `CLI_ENTRY` path construction (`path.join(__dirname, '..', 'cli', 'index.js')`) is identical in Tasks 5 and 6, both correctly relative to `dist/hooks/*.js`.
