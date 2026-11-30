# Conversation-Scoped Session Isolation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix a real session-collision bug: when two Antigravity conversations are live on the same project at once, the second one's `PreInvocation`/`PreToolUse` hook can silently adopt the first conversation's still-active session, interleaving both conversations' observations into one session record. Root cause is `getOrCreateSessionForConversation` falling back to "any active session for this project," with no awareness of which conversation owns it.

**Architecture:** Persist `conversation_id` on the `sessions` row (today it exists only in an in-memory `Map` that also doesn't survive a daemon restart). Add a conversation-scoped lookup (`getActiveSessionForConversation`) and use it — not the project-wide `getActiveSession` — everywhere a hook needs to resolve "my" session. Two MCP tools (`memory_get_or_start_session`, `memory_session_start`) have the identical bug shape but are model-invoked, not hook-driven, so they get an optional `conversationId` parameter and a documented, honest limitation: the fix only applies when the calling model actually supplies one. A legacy display endpoint gets a small, related fix to list all active sessions for a project instead of showing only one.

**Tech Stack:** TypeScript, better-sqlite3, existing project conventions (assert-based script tests via ts-node, no test framework, no new npm dependencies). better-sqlite3 is synchronous and Node is single-threaded, so there is no read-then-write race within a single daemon process to guard against — the bug is a scoping error, not a concurrency race.

**Spec:** N/A — derived from live investigation of Antigravity's own hook protocol during this session's brainstorming: every hook call carries a `conversationId` distinct from `workspacePaths`/project path (`daemon.ts:317-318`), which only makes sense if Antigravity's own multi-conversation/parallel-agent feature expects concurrent conversations against one project to be normal. Confirmed via source: `getOrCreateSessionForConversation` (`daemon.ts:332-348`) and both `db.getActiveSession(projectPath)` call sites in `mcp/server.ts` (lines 54, 143) share the same scoping gap.

## Global Constraints

- Do not add new npm dependencies.
- Do not touch `web/viewer-bundle.js` or `web/viewer.html`.
- New DB column added via the migration-method pattern already established (`src/core/database.ts`, e.g. `migrateEmbeddingColumns`) — `PRAGMA table_info` check + conditional `ALTER TABLE`, called from `ensureSchema()`. Do not duplicate the column into the base `CREATE TABLE` literal.
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.
- Task 3 (MCP tool fix) is explicitly best-effort — do not attempt to make Antigravity's MCP protocol supply a `conversationId` it doesn't already give the model; the task adds an optional parameter and documents the limitation, nothing more.

---

### Task 1: Persist `conversation_id` on sessions and add conversation-scoped lookup

**Files:**
- Modify: `src/core/database.ts` (`Session` interface, `createSession`, new migration, new `getActiveSessionForConversation` method)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `Session.conversation_id?: string` field.
- Produces: `MemoryDatabase.createSession(projectPath: string, userPrompt?: string, conversationId?: string): Session` — adds a third optional parameter; existing two-argument call sites (there are several, in `mcp/server.ts` and `cli/index.ts`) remain valid unchanged.
- Produces: `MemoryDatabase.getActiveSessionForConversation(conversationId: string): Session | undefined` — `WHERE conversation_id = ? AND status = 'active'`, most recent first. Deliberately not scoped by project as well — a `conversationId` already uniquely identifies one conversation regardless of which project it's in.
- Consumes: nothing from other tasks.

- [ ] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // createSession persists conversation_id, and getActiveSessionForConversation
  // finds it back by conversation, not by project.
  const convASession = db.createSession(projectPath, 'conv A prompt', 'conv-aaa');
  const convBSession = db.createSession(projectPath, 'conv B prompt', 'conv-bbb');
  assert.notStrictEqual(convASession.id, convBSession.id, 'two different conversations on the same project must get two different sessions');
  const foundA = db.getActiveSessionForConversation('conv-aaa');
  const foundB = db.getActiveSessionForConversation('conv-bbb');
  assert.strictEqual(foundA?.id, convASession.id, 'getActiveSessionForConversation must find conv A\'s own session');
  assert.strictEqual(foundB?.id, convBSession.id, 'getActiveSessionForConversation must find conv B\'s own session, not conv A\'s');
  assert.strictEqual(db.getActiveSessionForConversation('conv-does-not-exist'), undefined, 'an unknown conversation id must return undefined, not someone else\'s session');
  console.log('✓ createSession persists conversation_id and getActiveSessionForConversation scopes lookups by conversation, not project');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getActiveSessionForConversation is not a function`, and `createSession` only accepts 2 arguments (TypeScript compile error on the 3rd argument).

- [ ] **Step 3: Write minimal implementation**

Add `conversation_id` to the `Session` interface (`src/core/database.ts`, lines 13-25):

```typescript
export interface Session {
  id: string;
  project_path: string;
  user_prompt?: string;
  custom_title?: string;
  conversation_id?: string;
  summary?: string;
  summary_json?: string;
  created_at: number;
  ended_at?: number;
  status: SessionStatus;
  total_observations: number;
  tokens_saved: number;
}
```

Add the migration, alongside the other `migrate*Column` methods:

```typescript
  private migrateConversationIdColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'conversation_id')) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN conversation_id TEXT`);
    }
  }
```

Call it from `ensureSchema()` alongside the other migration calls.

Update `createSession` (lines 106-127) to accept and store the optional third argument:

```typescript
  createSession(projectPath: string, userPrompt?: string, conversationId?: string): Session {
    const normPath = projectPath ? projectPath.replace(/\\/g, '/') : '';
    const session: Session = {
      id: `sess_${randomUUID()}`,
      project_path: normPath,
      user_prompt: userPrompt,
      conversation_id: conversationId,
      summary: undefined,
      created_at: Date.now(),
      ended_at: undefined,
      status: 'active',
      total_observations: 0,
      tokens_saved: 0
    };

    const stmt = this.db.prepare(`
      INSERT INTO sessions (
        id, project_path, user_prompt, conversation_id, summary, created_at, ended_at,
        status, total_observations, tokens_saved
      ) VALUES (@id, @project_path, @user_prompt, @conversation_id, @summary, @created_at,
        @ended_at, @status, @total_observations, @tokens_saved)
    `);
    stmt.run(session);
    return session;
  }
```

Add the new lookup method, near `getActiveSession`:

```typescript
  getActiveSessionForConversation(conversationId: string): Session | undefined {
    return this.db.prepare(
      `SELECT * FROM sessions WHERE conversation_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`
    ).get(conversationId) as Session | undefined;
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ createSession persists conversation_id and getActiveSessionForConversation scopes lookups by conversation, not project`

- [ ] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: persist conversation_id on sessions and add conversation-scoped lookup"
```

---

### Task 2: Fix the hook-driven session collision

**Files:**
- Modify: `src/worker/daemon.ts` (`getOrCreateSessionForConversation`, lines 332-359)
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `MemoryDatabase.getActiveSessionForConversation` and `MemoryDatabase.createSession(projectPath, userPrompt, conversationId)` (both from Task 1).
- Produces: no signature change to `getOrCreateSessionForConversation` itself — same three parameters, same return type. Only its internal logic changes.

**Root cause being fixed:** the current implementation's fallback path — `const activeInDb = this.db.getActiveSession(projectPath); if (activeInDb) { ...adopt it... }` — adopts a project's active session regardless of which conversation created it. This is the actual collision.

- [ ] **Step 1: Write the failing test**

`getOrCreateSessionForConversation` lives on `MemoryDaemon`, which `test/test-memory.ts` doesn't instantiate as an HTTP server (that's `test-all-phases.ts`'s job) — but the method itself is a plain function over `db` with no HTTP dependency, so it's constructible and callable directly. Add to `test/test-memory.ts`:

```typescript
  // Two concurrent conversations on the same project must never be merged
  // into the same session — this was the actual collision bug.
  const { MemoryDaemon: MemoryDaemonForCollisionTest } = require('../src/worker/daemon');
  const collisionDaemon = new MemoryDaemonForCollisionTest({ dbPath: testDbPath });
  const collisionProjectPath = projectPath;
  const sessionForConvC = collisionDaemon.getOrCreateSessionForConversation('conv-ccc', collisionProjectPath, 'conv C prompt');
  const sessionForConvD = collisionDaemon.getOrCreateSessionForConversation('conv-ddd', collisionProjectPath, 'conv D prompt');
  assert.notStrictEqual(sessionForConvC.id, sessionForConvD.id, 'two different live conversations on the same project must never share a session');
  // Calling it again for conv C (same conversation, e.g. a second PreToolUse in
  // the same turn) must return the SAME session, not create a third one.
  const sessionForConvCAgain = collisionDaemon.getOrCreateSessionForConversation('conv-ccc', collisionProjectPath);
  assert.strictEqual(sessionForConvCAgain.id, sessionForConvC.id, 'the same conversation calling again must reuse its own session');
  console.log('✓ getOrCreateSessionForConversation isolates sessions per conversation, never merging two live conversations');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `sessionForConvC.id` and `sessionForConvD.id` are equal (conv D's call finds conv C's still-active session via the project-wide fallback and adopts it).

- [ ] **Step 3: Write minimal implementation**

Replace `getOrCreateSessionForConversation` (`daemon.ts`, lines 332-359):

```typescript
  public getOrCreateSessionForConversation(conversationId: string, projectPath: string, userPrompt?: string): Session {
    const cachedSessionId = this.conversationToSession.get(conversationId);
    if (cachedSessionId) {
      const cached = this.db.getSession(cachedSessionId);
      if (cached && cached.status === 'active') {
        return cached;
      }
    }

    // In-memory map missed (first call for this conversation, or the daemon
    // restarted mid-conversation) — check the DB by conversation_id, never by
    // project alone. Falling back to "any active session for this project"
    // here is the bug this fix removes: it silently merged two concurrent
    // Antigravity conversations on the same project into one session.
    const persisted = this.db.getActiveSessionForConversation(conversationId);
    if (persisted) {
      this.conversationToSession.set(conversationId, persisted.id);
      return persisted;
    }

    const newSession = this.db.createSession(projectPath, userPrompt || `Session for ${path.basename(projectPath)}`, conversationId);
    this.conversationToSession.set(conversationId, newSession.id);
    this.broadcast('session_start', { session: newSession });
    this.broadcastMessage({
      type: 'new_prompt',
      prompt: {
        id: Math.abs(hashCode(newSession.id)) % 1000000,
        content_session_id: newSession.id,
        project: path.basename(projectPath),
        platform_source: 'antigravity',
        prompt_number: 1,
        prompt_text: newSession.user_prompt || '',
        created_at_epoch: newSession.created_at
      }
    });
    return newSession;
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ getOrCreateSessionForConversation isolates sessions per conversation, never merging two live conversations`

- [ ] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: stop merging concurrent Antigravity conversations into one session"
```

---

### Task 3: Best-effort conversation scoping for the MCP session-bootstrap tools

**Files:**
- Modify: `src/mcp/server.ts` (`memory_get_or_start_session`, lines 45-77; `memory_session_start`, lines 133-169)

**Interfaces:** no new exported functions — both tools gain one new optional string parameter each in their existing zod schemas.

**Scope and honest limitation:** `memory_get_or_start_session` and `memory_session_start` are called directly by the model via MCP, not by Antigravity's hook system — there is no guarantee the model knows or supplies its own conversation identifier, because unlike the hook path (Task 2), nothing in this project controls what Antigravity exposes to the model's own tool-calling context. This task adds an optional `conversationId` parameter to both tools: when the model supplies one, the same conversation-scoped lookup from Task 1 is used, closing the bug for that call; when omitted, behavior is unchanged from today (project-scoped, same latent collision risk as before this plan for tool-driven session bootstrap specifically — hook-driven capture, the primary path, is already fixed by Task 2 regardless).

- [ ] **Step 1: Update `memory_get_or_start_session`**

In `src/mcp/server.ts`, replace the tool's parameter schema and handler (lines 48-67):

```typescript
  {
    projectPath: z.string().describe('Absolute path to the project directory'),
    userPrompt: z.string().optional().describe('If creating, initial user prompt'),
    conversationId: z.string().optional().describe('This conversation\'s unique identifier, if known — ensures this session is not shared with a different concurrent conversation on the same project')
  },
  async ({ projectPath, userPrompt, conversationId }) => {
    try {
      const existing = conversationId
        ? db.getActiveSessionForConversation(conversationId)
        : db.getActiveSession(projectPath);
      if (existing) {
        const isStale = Date.now() - existing.created_at > MemoryDatabase.STALE_SESSION_MS;
        if (isStale) {
          db.closeStaleActiveSessions(projectPath);
          const session = db.createSession(projectPath, userPrompt, conversationId);
          return {
            content: [{ type: 'text' as const, text: `Previous session was stale (>24h old) — auto-closed. New session started: ${session.id}` }]
          };
        }
        return {
          content: [{ type: 'text' as const, text: `Active session found: ${existing.id}` }]
        };
      }
      const session = db.createSession(projectPath, userPrompt, conversationId);
      return {
        content: [{ type: 'text' as const, text: `No active session found. Started new session: ${session.id}` }]
      };
    } catch (err: any) {
      console.error('[MCP] memory_get_or_start_session error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
```

- [ ] **Step 2: Update `memory_session_start`**

In `src/mcp/server.ts`, replace the tool's parameter schema and handler (lines 136-163):

```typescript
  {
    projectPath: z.string().describe('Absolute path to the project directory'),
    userPrompt: z.string().optional().describe('The current user prompt — used both to start a new session if needed, and to find relevant past context'),
    conversationId: z.string().optional().describe('This conversation\'s unique identifier, if known — ensures this session is not shared with a different concurrent conversation on the same project')
  },
  async ({ projectPath, userPrompt, conversationId }) => {
    try {
      let sessionLine: string;
      const existing = conversationId
        ? db.getActiveSessionForConversation(conversationId)
        : db.getActiveSession(projectPath);
      if (existing) {
        const isStale = Date.now() - existing.created_at > MemoryDatabase.STALE_SESSION_MS;
        if (isStale) {
          db.closeStaleActiveSessions(projectPath);
          const session = db.createSession(projectPath, userPrompt, conversationId);
          sessionLine = `Previous session was stale (>24h old) — auto-closed. New session started: ${session.id}`;
        } else {
          sessionLine = `Active session found: ${existing.id}`;
        }
      } else {
        const session = db.createSession(projectPath, userPrompt, conversationId);
        sessionLine = `No active session found. Started new session: ${session.id}`;
      }

      const ctx = contextBuilder.buildContext({ projectPath, currentPrompt: userPrompt || '' });
      const stats = db.getStats();
      const statsLine = stats.tokensSaved > 0
        ? `\n📊 Memory stats: ${stats.sessions} sessions, ${stats.observations} observations, ~${stats.tokensSaved} tokens saved (${stats.averageCompressionPct}% avg compression).`
        : '';
      return { content: [{ type: 'text' as const, text: `${sessionLine}${statsLine}\n\n${ctx}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_session_start error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
```

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: clean — this task has no new unit-testable behavior beyond what Task 1's `getActiveSessionForConversation` already covers (these handlers are thin wiring around it); confirm no TypeScript errors from the schema changes.

- [ ] **Step 4: Commit**

```bash
git add src/mcp/server.ts
git commit -m "feat: accept optional conversationId in MCP session-bootstrap tools"
```

---

### Task 4: List all active sessions per project in the legacy status endpoint

**Files:**
- Modify: `src/core/database.ts` (new `getActiveSessions` method — plural)
- Modify: `src/worker/daemon.ts` (`/session/list` handler, lines 917-923)
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces: `MemoryDatabase.getActiveSessions(projectPath?: string): Session[]` — same project-scoping rules as the existing `getActiveSession` (singular), but returns all matching active rows instead of just the newest one.
- Consumes: nothing from other tasks.

**Why:** once Task 2 makes concurrent active sessions per project a normal, correct state instead of a bug, `/session/list`'s `active: getActiveSession(...)` (singular) becomes misleading — it silently drops every concurrent conversation but the newest. This is a read-only display fix, not a behavior change to session creation.

- [ ] **Step 1: Write the failing test**

Add to `test/test-memory.ts`:

```typescript
  // getActiveSessions (plural) must return every active session for a
  // project, not just the newest one — needed once concurrent conversations
  // on one project are a normal, correct state.
  const multiActiveProjectPath = 'E:/AntigravityMem/multi-active-test-project';
  db.createSession(multiActiveProjectPath, 'first concurrent conversation', 'conv-multi-1');
  db.createSession(multiActiveProjectPath, 'second concurrent conversation', 'conv-multi-2');
  const allActive = db.getActiveSessions(multiActiveProjectPath);
  assert.strictEqual(allActive.length, 2, 'getActiveSessions must return both concurrently active sessions for the project');
  console.log('✓ getActiveSessions returns every active session for a project, not just the most recent');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getActiveSessions is not a function`.

- [ ] **Step 3: Write minimal implementation**

In `src/core/database.ts`, add near `getActiveSession`:

```typescript
  getActiveSessions(projectPath?: string): Session[] {
    if (!projectPath || projectPath === 'all') {
      return this.db.prepare(
        `SELECT * FROM sessions WHERE status = 'active' ORDER BY created_at DESC`
      ).all() as Session[];
    }
    const norm = projectPath.replace(/\\/g, '/');
    return this.db.prepare(
      `SELECT * FROM sessions WHERE (REPLACE(project_path, '\\', '/') = ? OR project_path = ?) AND status = 'active' ORDER BY created_at DESC`
    ).all(norm, projectPath) as Session[];
  }
```

In `src/worker/daemon.ts`, update the `/session/list` handler (lines 917-923):

```typescript
    if (req.method === 'GET' && url.pathname === '/session/list') {
      const projectParam = url.searchParams.get('project');
      const limit = Number(url.searchParams.get('limit') || 10);
      const active = this.db.getActiveSessions(projectParam || undefined);
      const recent = this.db.getRecentSessions(projectParam || undefined, limit);
      return this.sendJson(res, 200, { active, recent });
    }
```

(This changes the `active` field from a single object to an array — this is a legacy, undocumented endpoint with no known consumer inside this repo other than manual debugging, so the shape change is not gated behind a compatibility flag.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ getActiveSessions returns every active session for a project, not just the most recent`

- [ ] **Step 5: Full suite + build**

Run: `npm run test:unit` (full file) then `npm run build`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/core/database.ts src/worker/daemon.ts test/test-memory.ts
git commit -m "feat: list all active sessions per project in /session/list, not just one"
```

---

## Manual Verification

After all four tasks are committed and built, restart the daemon (kill the process on port 37788 so `hook-runner.ts` respawns it with the new build):

1. **Core fix (Tasks 1-2):** simulate two concurrent conversations by sending two `PreInvocation` hook POSTs with different `conversationId` values but the same `workspacePaths`, then a `PostToolUse` for each. Confirm (via `sqlite3 data/*.db "SELECT id, conversation_id FROM sessions WHERE status='active'"`) that two distinct sessions exist, each with its own `conversation_id`, and that each conversation's observations landed in its own session — not merged.
2. **Daemon-restart resilience (Task 2's DB fallback path):** with a conversation's session still active, kill and let the daemon respawn, then send another hook for the same `conversationId`. Confirm it reattaches to its own existing session (via the new DB-backed lookup) rather than either creating a duplicate or adopting a different conversation's session.
3. **MCP tools (Task 3):** call `memory_session_start` twice with two different `conversationId` values on the same `projectPath`; confirm two separate sessions, same as the hook path.
4. **Legacy endpoint (Task 4):** with two sessions concurrently active on one project, `curl http://127.0.0.1:37788/session/list?project=<path>` and confirm `active` is an array containing both, not a single object.
