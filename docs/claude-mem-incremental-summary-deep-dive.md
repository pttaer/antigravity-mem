# Deep Dive: Upstream Claude-Mem (13.25.1) Incremental Summary & Multi-Turn Merge Architecture

> **Audit Baseline:** Traced directly from `claude-mem` 13.25.1 runtime bundle (`scripts/worker-service.cjs`, `scripts/worker-service.cjs.map`, and `sqlite/SessionStore.js`) in `C:\Users\Dell\.claude\plugins\cache\thedotmack\claude-mem\13.25.1\`.

---

## 1. Executive Architecture: Stateful Observer vs. One-Shot Recomputation

The critical architectural difference between upstream `claude-mem` and stateless memory implementations is that **claude-mem maintains an active, multi-turn conversational LLM thread for the observer**.

`claude-mem` does not re-read all observations and re-derive a session summary from scratch at the end. Instead:
1. `SessionManager` holds an in-memory session object (`e`) with a persistent `e.conversationHistory` array (`[{ role: 'user' | 'assistant', content: string }]`).
2. Every tool observation is appended to this conversation thread as a user message and answered by the model with an `<observation>` XML block.
3. Every turn boundary (`Stop` hook) triggers an incremental progress summary prompt appended to the **same** conversation thread.
4. The observer model answers with a `<summary>` XML block.
5. Because the model already has its own Turn $N-1$ `<summary>` in its context history, **the LLM itself performs the cognitive delta merge** for Turn $N$.

```mermaid
sequenceDiagram
    participant Host as Host (Claude Code)
    participant Worker as Worker Service
    participant LLM as Observer Model
    participant DB as SQLite (SessionStore)

    Host->>Worker: PostToolUse (tool call payload)
    Worker->>Worker: buffer.enqueue('observation')
    Worker->>LLM: conversationHistory.push(user: observed_from_primary_session)
    LLM-->>Worker: Assistant: <observation>...</observation>
    Worker->>Worker: conversationHistory.push(assistant: observation)
    Worker->>DB: INSERT INTO observations

    Host->>Worker: Stop hook (turn complete)
    Worker->>Worker: buffer.enqueue('summarize', last_assistant_message)
    Worker->>LLM: conversationHistory.push(user: MODE SWITCH: PROGRESS SUMMARY)
    Note over Worker,LLM: LLM sees Turn 39 summary + Turn 40 observations in context
    LLM-->>Worker: Assistant: <summary>...</summary>
    Worker->>Worker: conversationHistory.push(assistant: summary)
    Worker->>DB: INSERT INTO session_summaries (Turn 40 snapshot)
```

---

## 2. The Hook Protocol & Turn Triggers

In `scripts/worker-service.cjs` (hooks mapping `om`):
- `PreInvocation`: `"context"` — extracts and injects memory context before prompt execution.
- `PreToolUse` / `PostToolUse`: `"observation"` — captures tool arguments and execution outcomes.
- `Stop`: `"summarize"` — fires on every turn completion, queuing an incremental summary.
- `SessionEnd`: `"session-end"` — finalizes and marks the session completed (`status = 'completed'`).

### Hook Execution Flow at Turn Boundary (`Stop`)
When the user or host finishes a turn, `worker-service.cjs` receives `POST /hook`:
```javascript
// worker-service.cjs
let m = i && Xo(String(i)); // last_assistant_message from request payload
await this.sessionManager.queueSummarize(d, m);
await this.ensureGeneratorRunning(d, "summarize");
this.eventBroadcaster.broadcastSummarizeQueued();
```
`queueSummarize` pushes an item into `SessionMessageBuffer`:
```javascript
async queueSummarize(e, r) {
  let n = this.sessions.get(e);
  if (!n) n = this.initializeSession(e);
  let s = { type: "summarize", last_assistant_message: r };
  let i = this.buffer.enqueue(e, s);
  ...
}
```
This is fully asynchronous and non-blocking — the host turn returns immediately while the background generator processes the summary.

---

## 3. The Incremental Prompt Structure (`dT`)

When the generator encounters `type: "summarize"`, it constructs the summary prompt using function `dT`:

```javascript
function dT(t, e) {
  let r = t.last_assistant_message || "";
  return `--- MODE SWITCH: PROGRESS SUMMARY ---
⚠️ CRITICAL TAG REQUIREMENT — READ CAREFIFY:
• You MUST wrap your ENTIRE response in <summary>...</summary> tags.
• Do NOT use <observation> tags. <observation> output will be DISCARDED and cause a system error.
• The ONLY accepted root tag is <summary>. Any other root tag is a protocol violation.

${e.prompts.header_summary_checkpoint}
${e.prompts.summary_instruction}

${e.prompts.summary_context_label}
${r}

${e.prompts.summary_format_instruction}
<summary>
  <request>${e.prompts.xml_summary_request_placeholder}</request>
  <investigated>${e.prompts.xml_summary_investigated_placeholder}</investigated>
  <learned>${e.prompts.xml_summary_learned_placeholder}</learned>
  <completed>${e.prompts.xml_summary_completed_placeholder}</completed>
  <next_steps>${e.prompts.xml_summary_next_steps_placeholder}</next_steps>
  <notes>${e.prompts.xml_summary_notes_placeholder}</notes>
</summary>

REMINDER: Your response MUST use <summary> as the root tag, NOT <observation>.
${e.prompts.summary_footer}`;
}
```

Notice:
1. It passes `t.last_assistant_message` (the message the primary assistant just rendered to the user).
2. It enforces the `<summary>` root XML tag with schema: `<request>`, `<investigated>`, `<learned>`, `<completed>`, `<next_steps>`, `<notes>`.
3. It pushes this message directly into `e.conversationHistory`:
   ```javascript
   e.conversationHistory.push({ role: "user", content: c });
   let f = await this.query(e.conversationHistory, p);
   e.conversationHistory.push({ role: "assistant", content: f.content });
   ```

---

## 4. How Turn 40 Relates to Turn 39

### A. Conversational In-Context Delta Merge
In a session at Turn 40, `e.conversationHistory` contains:
```
Turn 1:
  User: <observed_from_primary_session> (Tool: read_file 'package.json')
  Assistant: <observation>...</observation>
  User: --- MODE SWITCH: PROGRESS SUMMARY ---
  Assistant: <summary>
    <request>Setup project</request>
    <investigated>package.json</investigated>
    <completed>Read package.json</completed>
    <next_steps>Run test suite</next_steps>
  </summary>
...
Turn 39:
  User: <observed_from_primary_session> (Tool: edit_file 'auth.ts')
  Assistant: <observation>...</observation>
  User: --- MODE SWITCH: PROGRESS SUMMARY ---
  Assistant: <summary>
    <request>Implement JWT auth</request>
    <investigated>auth.ts, session.ts</investigated>
    <learned>Tokens expire after 1 hour</learned>
    <completed>Created JWT validation, updated middleware</completed>
    <next_steps>Write unit tests for invalid tokens</next_steps>
  </summary>

Turn 40:
  User: <observed_from_primary_session> (Tool: run_command 'npm test')
  Assistant: <observation>...</observation>
  User: --- MODE SWITCH: PROGRESS SUMMARY ---
```

When the LLM evaluates the prompt at the end of Turn 40:
- It **already sees** its own assistant message from Turn 39 (`<summary>...</summary>`).
- It sees the new tool execution and observation in Turn 40 (`npm test` succeeded).
- In response, the LLM outputs an updated `<summary>`:
  - `<completed>` rolls forward: `"Created JWT validation, updated middleware; verified all test suites pass"`.
  - `<next_steps>` is updated: the completed test task is removed and remaining tasks surfaced.
  - `<learned>` retains prior learnings and adds new findings.

### B. Deterministic Metadata Accumulation (`kGe`, `CGe`, `OGe`)
In `Md` (the response processor in `worker-service.cjs`), metadata is not left purely to LLM memory:
```javascript
let { observations: g, summary: v } = m;
let y = n.getClaimedMessages(e.sessionDbId);

// CGe extracts files deterministically from tool calls in the claimed batch:
let E = CGe(y); // returns { files_read: [...], files_modified: [...] }

// OGe attaches file arrays to observations:
let S = OGe(g, E);

// kGe merges and deduplicates files between the model summary and all tool events:
let x = kGe(RGe(v), [
  { files_read: E.files_read, files_modified: E.files_modified },
  ...S
]);
```
- `CGe` checks tool names against sets `wGe` (`Read`), `xGe` (`Edit`, `MultiEdit`, `Write`), and `TGe` (`apply_patch`).
- `kGe` accumulates and deduplicates `files_read` and `files_edited` across all turns.

### C. Append-Only Database Snapshotting (`session_summaries`)
In `sqlite/SessionStore.js`, `storeObservations` writes the summary:
```javascript
if (n) {
  let E = ve(t),
      y = n.files_read ?? E.files_read,
      g = n.files_edited ?? E.files_edited;
  let m = this.db.prepare(`
    INSERT INTO session_summaries
    (memory_session_id, project, request, investigated, learned, completed,
     next_steps, files_read, files_edited, notes, prompt_number, discovery_tokens, created_at, created_at_epoch)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    e, s, n.request, n.investigated, n.learned, n.completed,
    n.next_steps, JSON.stringify(y), JSON.stringify(g), n.notes,
    o || null, r, l, u
  );
  S = Number(m.lastInsertRowid);
}
```
Key database characteristics:
- **Append-Only**: Every turn's summary is stored as a new row in `session_summaries`. `memory_session_id` is **not unique**.
- **Historical Audit Trail**: Turns 1, 2, ..., 39, 40 all retain their historical summary snapshot with their exact `prompt_number` and `created_at_epoch`.
- **Latest State Query**: All consumers (the viewer, context generator, MCP tools) query:
  ```sql
  SELECT *
  FROM session_summaries
  WHERE memory_session_id = ?
  ORDER BY created_at_epoch DESC
  LIMIT 1
  ```
  This immediately fetches the latest Turn 40 checkpoint.

---

## 5. Observer Context Overflow & Generator Recycling (`gm`)

A major risk of maintaining an in-memory conversation thread across 40+ turns is context window exhaustion. `claude-mem` handles this with an explicit **observer recycling mechanism**:

```javascript
// worker-service.cjs
conversationMaxChars() {
  return DA(ve.loadFromFile(Ke).CLAUDE_MEM_OBSERVER_MAX_CONVERSATION_CHARS); // default 400,000 chars
}

function PA(t, e = 4e5) {
  return Wb(t) >= e; // Total chars in conversationHistory >= 400,000
}
```

Before processing an observation or summary:
```javascript
if (PA(e.conversationHistory, this.conversationMaxChars())) {
  await gm(e, this.sessionManager, n, "budget", `conversation reached ${Wb(e.conversationHistory)} chars`);
  return;
}
```

### The `gm` Recycle Protocol:
When `e.conversationHistory` reaches 400,000 characters:
1. `gm` logs: `"Retiring the observer conversation and starting a fresh generation"`.
2. It resets the conversation history:
   ```javascript
   t.conversationHistory = [];
   t.forceInit = true;
   t.abortReason = "overflow:recycle";
   rie(t); // abort current in-flight controller
   ```
3. When the next turn arrives, `forceInit` triggers `createMessageGenerator`:
   - It sends `pT(...)` (continuation prompt) rather than `cT(...)` (init prompt).
   - The session continues under a new generation, preventing OOMs and provider token overflow.
4. Up to 3 (`tie`) consecutive recycles are permitted; if exceeded, the session's observer pauses safely with `overflow:exhausted`.

---

## 6. Comparison: Claude-Mem vs. Antigravity Memory

| Capability | Claude-Mem (`13.25.1`) | Antigravity Memory (`v0.1.0`) | Architectural Impact |
| :--- | :--- | :--- | :--- |
| **Summarization Cadence** | Continuous per-turn incremental summary on `Stop` | Single batch summary at end after 30s idle debounce | Antigravity risks stale summaries if session interrupted; Claude-Mem is always current. |
| **Turn-to-Turn Relationship** | Conversational continuity; model sees Turn $N-1$ summary in its prompt history | Independent re-generation from scratch over all session observations | Claude-Mem merges narrative progressively; Antigravity re-reads whole array of strings. |
| **Summary Storage** | Append-only ledger in `session_summaries` (every turn is a snapshot) | Overwrites single row in `sessions` (`summary`, `summary_json`) | Claude-Mem preserves time-series progression; Antigravity only retains final state. |
| **Session Finalization** | Real `SessionEnd` host hook (`session-end`) | Simulated via 30s idle debounce timer | Claude-Mem knows exact host close; Antigravity must guess based on inactivity. |
| **Context Window Recovery** | Listens to `SessionStart` matcher `compact` to re-inject context | Relies on manual `/mem-search` or initial session bootstrap | Claude-Mem automatically repairs context loss when host auto-compacts. |
| **Observer Context Budget** | 400k char cap with graceful `gm` generator recycling | Fixed token truncation during prompt construction | Both avoid token overflow, but Claude-Mem retains full conversational state until cap. |

---

## 7. Actionable Architectural Takeaways for Antigravity

1. **Adopt Turn-Level Summaries**:
   - Stop waiting exclusively for the 30-second idle debounce to generate a summary.
   - When the `Stop` lifecycle hook fires, execute an async background summary turn. Even a lightweight prompt updating `{ request, investigated, learned, completed, next_steps }` ensures the database is never empty if the user abruptly exits.
2. **Track Append-Only Snapshots**:
   - In `schema.sql`, support multiple summary snapshots per session (`session_summaries` table keyed by `session_id` + `created_at_epoch`), returning `ORDER BY created_at_epoch DESC LIMIT 1`.
3. **Exploit Compaction Hooks**:
   - When Antigravity or the host CLI supports context compaction events, wire a hook listener to re-inject memory context immediately post-compaction.
