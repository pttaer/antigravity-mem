# Session-Summary Schema Realignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the session-summary viewer card showing duplicated/fabricated content — `investigated` and `learned` currently both reslice the same `keyDecisions` array (`daemon.ts:159-160`) instead of being independently requested from the model.

**Architecture:** Rename the `StructuredSummary` field `keyDecisions` into two distinct fields, `investigated` and `learned`, threaded end-to-end: the Gemini/agy prompt asks for both explicitly, the parser reads both, the DB interface carries both, and the viewer renders each from its own field instead of reusing one array twice. `filesChanged` and `openItems` are untouched — they have real, distinct consumers (search-index snippets, "next steps") and are not part of the bug.

**Tech Stack:** TypeScript, existing project conventions (assert-based script tests via ts-node, no test framework).

**Spec:** N/A — derived directly from a code-level bug found in conversation: `daemon.ts:159-160` maps both `investigated` and `learned` from the same `keyDecisions` array, so the two viewer fields are always identical or near-identical, and neither is genuinely "what was investigated" vs "what was learned" as requested by the model.

## Global Constraints

- Do not touch `filesChanged` or `openItems` — both have real, independent consumers (see Task 1) and are not part of this bug.
- Do not add new npm dependencies.
- Follow existing test convention: extend `test/test-memory.ts` (assert-based sequential script, no jest/mocha), run via `npm run test:unit`.
- This is one task, not several — the field rename spans 4 files that must land together (a partial rename leaves broken JSON parsing between the prompt and the parser). Do not split it.

---

### Task 1: Rename `keyDecisions` → `investigated` + `learned` end-to-end

**Files:**
- Modify: `src/core/database.ts` (`StructuredSummary` interface, `searchIndex` snippet builder)
- Modify: `src/gemini/client.ts` (`buildStructuredSummaryPrompt`, `parseStructured` in `summarizeSessionStructured`)
- Modify: `src/worker/daemon.ts` (`formatSummaryForViewer`)
- Modify: `test/test-memory.ts` (`FakeSummaryGenerator.summarizeSessionStructured`, plus new assertions)

**Interfaces:**
- Produces: `export interface StructuredSummary { filesChanged: string[]; investigated: string[]; learned: string[]; openItems: string[]; }` (`src/core/database.ts:22-26`, replaces `keyDecisions: string[]`)
- Consumes: nothing from other tasks — this is the only task in this plan.

- [ ] **Step 1: Write the failing test**

First, read the current end of `test/test-memory.ts` to find the `FakeSummaryGenerator.summarizeSessionStructured` method (currently returns `{ filesChanged: ['auth/jwt.ts'], keyDecisions: ['Used RS256 over HS256 (test fixture)'], openItems: ['Add rate limiting (test fixture)'] }`, around line 21-27) and replace it with:

```typescript
  async summarizeSessionStructured(): Promise<StructuredSummary | null> {
    return {
      filesChanged: ['auth/jwt.ts'],
      investigated: ['Whether RS256 or HS256 fits the auth flow (test fixture)'],
      learned: ['RS256 avoids shared-secret distribution across services (test fixture)'],
      openItems: ['Add rate limiting (test fixture)']
    };
  }
```

Then add this assertion block to `test/test-memory.ts`, appended right before the final `console.log('--- All tests passed ---')` line:

```typescript
  // StructuredSummary: investigated and learned must be independently
  // populated, not both derived from the same array.
  const summarizer = new SessionSummarizer(db, new FakeSummaryGenerator());
  const schemaSession = db.createSession(projectPath, 'Schema realignment test session');
  db.saveNote(schemaSession.id, undefined, 'Explored RS256 vs HS256 trade-offs', undefined);
  await summarizer.summarize(schemaSession.id);
  const reloadedSession = db.getSession(schemaSession.id);
  assert.ok(reloadedSession?.summary_json, 'summary_json must be saved');
  const parsedStructured = JSON.parse(reloadedSession!.summary_json!);
  assert.deepStrictEqual(parsedStructured.investigated, ['Whether RS256 or HS256 fits the auth flow (test fixture)']);
  assert.deepStrictEqual(parsedStructured.learned, ['RS256 avoids shared-secret distribution across services (test fixture)']);
  assert.notDeepStrictEqual(parsedStructured.investigated, parsedStructured.learned, 'investigated and learned must be independently populated, not the same array reused');
  console.log('✓ StructuredSummary carries independent investigated/learned fields, not a reused array');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — TypeScript compile error, `Object literal may only specify known properties, and 'keyDecisions' does not exist in type 'StructuredSummary'` is the wrong direction; since the interface still has `keyDecisions` at this point and the fake now returns `investigated`/`learned` instead, the actual failure is `Property 'keyDecisions' is missing in type ... but required in type 'StructuredSummary'` (or, if ts-node is lenient enough to still run, `parsedStructured.investigated` is `undefined` and the `assert.deepStrictEqual` fails).

- [ ] **Step 3: Write minimal implementation**

In `src/core/database.ts`, replace the `StructuredSummary` interface (currently lines 22-26):

```typescript
export interface StructuredSummary {
  filesChanged: string[];
  investigated: string[];
  learned: string[];
  openItems: string[];
}
```

In the same file, update the `searchIndex` session-snippet builder (currently around lines 414-421, inside the `sessionEntries` map — the block reading `s.summary_json` and building `parts`):

```typescript
      if (s.summary_json) {
        try {
          const parsed = JSON.parse(s.summary_json) as { filesChanged?: string[]; investigated?: string[]; learned?: string[]; openItems?: string[] };
          const parts: string[] = [];
          if (parsed.filesChanged?.length) parts.push(`Files: ${parsed.filesChanged.join(', ')}`);
          if (parsed.investigated?.length) parts.push(`Investigated: ${parsed.investigated.join('; ')}`);
          if (parsed.learned?.length) parts.push(`Learned: ${parsed.learned.join('; ')}`);
          if (parsed.openItems?.length) parts.push(`Open: ${parsed.openItems.join('; ')}`);
          snippet = truncate(parts.join(' | '));
        } catch { /* fall through to prose */ }
      }
```

In `src/gemini/client.ts`, replace the `parseStructured` function inside `summarizeSessionStructured` (currently lines 149-157):

```typescript
    const parseStructured = (raw: string): StructuredSummary | null => {
      const jsonText = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
      const parsed = JSON.parse(jsonText);
      return {
        filesChanged: Array.isArray(parsed.filesChanged) ? parsed.filesChanged.map(String) : [],
        investigated: Array.isArray(parsed.investigated) ? parsed.investigated.map(String) : [],
        learned: Array.isArray(parsed.learned) ? parsed.learned.map(String) : [],
        openItems: Array.isArray(parsed.openItems) ? parsed.openItems.map(String) : []
      };
    };
```

In the same file, replace `buildStructuredSummaryPrompt` (currently lines 173-188):

```typescript
  private buildStructuredSummaryPrompt(userPrompt: string, observations: string[]): string {
    const lines = observations.map((obs, i) => `${i + 1}. ${obs}`).join('\n');
    return [
      'Extract structured metadata from this coding session as JSON only — no prose, no markdown fences.',
      `User goal: ${userPrompt}`,
      'Actions taken:',
      lines,
      '',
      'Respond with exactly this JSON shape:',
      '{"filesChanged": string[], "investigated": string[], "learned": string[], "openItems": string[]}',
      '- filesChanged: file paths touched, deduplicated',
      '- investigated: short phrases for what was explored, examined, or diagnosed (questions asked, code read, root causes traced) — the process, not the outcome',
      '- learned: short phrases for what was concluded, decided, or discovered as a result of that investigation — the outcome, distinct from investigated',
      '- openItems: short phrases for anything left incomplete or flagged as follow-up',
      'investigated and learned must be genuinely different — investigated is what was looked into, learned is what came out of looking. Use empty arrays for anything not present. Output JSON only.'
    ].join('\n');
  }
```

In `src/worker/daemon.ts`, replace the `formatSummaryForViewer` function body's structured-field mapping (currently lines 159-160, inside the returned object at lines 154-166):

```typescript
    investigated: structured?.investigated?.join('; ') || 'Session exploration and codebase inspection',
    learned: structured?.learned?.join('; ') || 'Codebase state and persistent memory context',
```

(Leave `completed: session.summary || 'Completed session tasks and verified changes'` and `next_steps: structured?.openItems?.join('; ') || 'Continue development in next session'` unchanged — neither is part of this bug.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ StructuredSummary carries independent investigated/learned fields, not a reused array`

- [ ] **Step 5: Run the full existing suite to confirm no regression**

Run: `npm run test:unit` (full file, not just the new assertion — confirms Tasks from the earlier `close-claude-mem-gaps` plan, if already merged, and all pre-existing assertions still pass with the renamed field)
Expected: PASS — `--- All tests passed ---` printed with no errors

- [ ] **Step 6: Build**

Run: `npm run build`
Expected: compiles with no TypeScript errors (confirms no other file references the removed `keyDecisions` field)

- [ ] **Step 7: Commit**

```bash
git add src/core/database.ts src/gemini/client.ts src/worker/daemon.ts test/test-memory.ts
git commit -m "fix: split keyDecisions into distinct investigated/learned summary fields"
```

---

## Manual Verification

After the task is committed and built, restart the daemon (kill the running process on port 37788 so `hook-runner.ts`'s auto-spawn respawns it with the new build) and confirm by hand:

1. Let a real session accumulate a few observations, then let it idle past the 5-minute Stop-debounce (or manually trigger `memory_end_session` via MCP) so a real structured summary gets generated.
2. Open the session-summary viewer card for that session — confirm "Investigated" and "Learned" show genuinely different text, not the same phrase twice.
3. Confirm "Next Steps" and the prose summary card body are unchanged from before this fix (they were not part of the bug).
