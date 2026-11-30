# Branding Compliance, Real Settings, and Agy Resilience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix three independently-verified, unresolved defects in `antigravity-memory`: (1) the copied viewer dashboard still carries claude-mem's branding/links with no Apache-2.0 attribution, (2) `/api/settings` is a disconnected UI prop that doesn't affect context injection, (3) an `agy` CLI flake permanently strands a session as `active`, never summarized.

**Architecture:** Three independent, bounded fixes — no shared files between them except Task 2 and Task 3 both touch `src/worker/daemon.ts` and `src/gemini/summarizer.ts` respectively in disjoint sections. Task 1 touches only `web/*` and adds root-level attribution files. Task 2 adds one small persisted-settings module and wires its one real value into the two existing `buildContext` call sites. Task 3 adds a retry inside the existing agy-delegation path and a deterministic no-AI fallback inside the existing summarizer so a session can never get stuck.

**Tech Stack:** TypeScript, Node `fs`, no new dependencies.

**Spec:** This plan's design rationale is the conversation preceding it — a harsh live-verification pass (real grep counts, real file reads, a real end-to-end test run that reproduced the agy-flake bug) plus one explicit user decision (branding: fix in place, not drop the viewer). There is no separate spec document.

## Global Constraints

- **Branding fix is "in place," not "drop the viewer"** — explicit user decision. Do not delete `web/viewer.html`/`web/viewer-bundle.js`/`web/tv.html`.
- **No new capabilities invented to satisfy the copied UI's settings form** — the bundle's settings modal references 21 `CLAUDE_MEM_*` keys (verified: `CLAUDE_MEM_CONTEXT_OBSERVATIONS`, `_SESSION_COUNT`, `_FULL_COUNT`, `_FULL_FIELD`, four `_SHOW_*` display toggles, `_GEMINI_API_KEY`, `_GEMINI_MODEL`, `_GEMINI_RATE_LIMITING_ENABLED`, `_MODEL`, `_OPENROUTER_API_KEY`, `_OPENROUTER_APP_NAME`, `_OPENROUTER_MODEL`, `_OPENROUTER_SITE_URL`, `_PROVIDER`, `_WORKER_HOST`, `_WORKER_PORT`). This project has no OpenRouter support and one fixed provider (Gemini, with an agy fallback). Only `CLAUDE_MEM_CONTEXT_SESSION_COUNT` maps to something this project actually has (`ContextManager.buildContext`'s `recentLimit` parameter) — that is the only field this plan makes real. Do not build fake OpenRouter/multi-provider config to make the other fields "work."
- **Verified remaining branding strings** (exact, from live grep, not estimated): the literal substring `claude-mem` appears in `web/viewer-bundle.js` in exactly these contexts — a `"claude-mem-welcome-dismissed-v3"` localStorage key, an `OPENROUTER_APP_NAME||"claude-mem"` default value, a `CLAUDE_MEM_GEMINI_` key prefix, a `"claude-mem-theme"` localStorage key, an `e.indexOf("claude-mem/")` path check, and a `placeholder:"claude-mem"` input default. One CSS comment in `web/viewer.html` also says "claude-mem". A `cmem.ai/pro` promo URL and adjacent promo text also exist in the bundle. Three logo files (`claude-mem-logo-for-dark-mode.webp`, `claude-mem-logo-stylized.png`, `claude-mem-logomark.webp`) exist in `web/` with **zero references** anywhere in `viewer.html` or `viewer-bundle.js` (verified via grep) — the bundle already uses `antigravity-logomark.svg` everywhere a logo is rendered.
- **Apache-2.0 attribution source of truth**: `C:\Users\Dell\.claude\plugins\marketplaces\thedotmack\LICENSE` (full Apache License 2.0 text, already verified present and readable) and `C:\Users\Dell\.claude\plugins\marketplaces\thedotmack\NOTICE` (`Claude-Mem`, `Copyright 2026 Alex Newman`, Apache-2.0).
- **Follow existing test convention** — `test/test-memory.ts`, `assert`-based, no new framework.

---

### Task 1: Branding fix in place + Apache-2.0 attribution

**Files:**
- Delete: `web/claude-mem-logo-for-dark-mode.webp`, `web/claude-mem-logo-stylized.png`, `web/claude-mem-logomark.webp`
- Modify: `web/viewer-bundle.js`, `web/viewer.html`
- Create: `NOTICE`, `THIRD_PARTY_LICENSES/claude-mem-APACHE-2.0.LICENSE`

**Interfaces:** none (no code contracts — text/asset changes only)

- [ ] **Step 1: Confirm the logo files are truly unreferenced before deleting**

Run:
```bash
grep -o "claude-mem-logo[a-zA-Z-]*\.\(webp\|png\)" web/viewer.html web/viewer-bundle.js
```
Expected: no output (already verified empty during planning — this step re-confirms nothing changed since).

- [ ] **Step 2: Delete the orphaned logo assets**

```bash
rm web/claude-mem-logo-for-dark-mode.webp web/claude-mem-logo-stylized.png web/claude-mem-logomark.webp
```

- [ ] **Step 3: Rebrand remaining strings in the bundle**

Run this Node script once (`node -e "..."`, or save as a throwaway script and run it — either way, run it, don't hand-edit the minified file):

```javascript
const fs = require('fs');
const path = 'web/viewer-bundle.js';
let s = fs.readFileSync(path, 'utf8');

// Verified occurrences only — see Global Constraints for exact contexts.
s = s.replace(/claude-mem/g, 'antigravity-mem');
s = s.replace(/https:\/\/cmem\.ai\/pro\?from=viewer&trial=30/g, '');
s = s.replace(/Get up to 100% more usage from your plan[^"]*/g, '');

fs.writeFileSync(path, s, 'utf8');
console.log('viewer-bundle.js rebranded');
```

- [ ] **Step 4: Rebrand the CSS comment in `viewer.html`**

In `web/viewer.html`, find the comment (currently near line 10):
```
/* Hide claude-mem commercial promotion & external links */
```
Replace with:
```
/* Hide antigravity-mem commercial promotion & external links */
```

- [ ] **Step 5: Verify no branding strings remain**

```bash
grep -oi "claude-mem\|cmem\.ai\|thedotmack" web/viewer.html web/viewer-bundle.js
```
Expected: no output.

- [ ] **Step 6: Add Apache-2.0 attribution**

Copy the full license text (already verified present at this exact path) into the repo:
```bash
mkdir -p THIRD_PARTY_LICENSES
cp "C:/Users/Dell/.claude/plugins/marketplaces/thedotmack/LICENSE" THIRD_PARTY_LICENSES/claude-mem-APACHE-2.0.LICENSE
```

Create `NOTICE` at the repo root:

```
Antigravity Memory
Copyright 2026 the antigravity-memory contributors

This product includes software adapted from the Claude-Mem project
(https://github.com/thedotmack/claude-mem), Copyright 2026 Alex Newman,
licensed under the Apache License, Version 2.0. A copy of that license is
included at THIRD_PARTY_LICENSES/claude-mem-APACHE-2.0.LICENSE.

Adapted files: web/viewer.html, web/viewer-bundle.js, web/tv.html
(dashboard UI shell — rebranded, with claude-mem's own logo assets and
commercial promotion links removed).

The rest of this project is original work, licensed under the terms in
LICENSE.
```

- [ ] **Step 7: Build and manually verify the dashboard still renders**

```bash
npm run build
```
Then start the daemon (or use the one already running) and open `http://127.0.0.1:37788/` in a browser, or `curl -s http://127.0.0.1:37788/ | grep -i antigravity` to confirm the page loads and shows the antigravity logomark, not a blank/broken page (rebranding a minified bundle via blind string replacement carries real risk of corrupting a string literal used elsewhere — this step is the actual proof it didn't).

- [ ] **Step 8: Commit**

```bash
git add web/ NOTICE THIRD_PARTY_LICENSES/
git commit -m "fix: remove claude-mem branding/links, add Apache-2.0 attribution"
```

---

### Task 2: Make `/api/settings` real (session-count only, no invented capabilities)

**Files:**
- Create: `src/core/settings-store.ts`
- Modify: `src/worker/daemon.ts`

**Interfaces:**
- Produces: `interface PersistedSettings { recentLimit: number }`, `loadSettings(dataDir: string): PersistedSettings`, `saveSettings(dataDir: string, settings: PersistedSettings): void` — all from `src/core/settings-store.ts`
- Consumes (existing): `ContextManager.buildContext({ projectPath, currentPrompt, recentLimit?, searchLimit? })` (`src/core/context-manager.ts`) — already accepts `recentLimit` as an optional parameter, no changes needed there

- [ ] **Step 1: Implement the settings store**

Create `src/core/settings-store.ts`:

```typescript
import fs from 'fs';
import path from 'path';

export interface PersistedSettings {
  recentLimit: number;
}

const DEFAULT_SETTINGS: PersistedSettings = { recentLimit: 5 };

function settingsPath(dataDir: string): string {
  return path.join(dataDir, 'settings.json');
}

export function loadSettings(dataDir: string): PersistedSettings {
  try {
    const raw = fs.readFileSync(settingsPath(dataDir), 'utf-8');
    const parsed = JSON.parse(raw);
    const recentLimit = Number(parsed.recentLimit);
    if (!Number.isFinite(recentLimit) || recentLimit < 1) return { ...DEFAULT_SETTINGS };
    return { recentLimit };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(dataDir: string, settings: PersistedSettings): void {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settingsPath(dataDir), JSON.stringify(settings, null, 2) + '\n');
}
```

- [ ] **Step 2: Load settings at daemon startup, expose a live-updatable field**

In `src/worker/daemon.ts`, add the import near the top (with the other `../core/*` imports):

```typescript
import { loadSettings, saveSettings, PersistedSettings } from '../core/settings-store';
```

In the `MemoryDaemon` class, add a field next to `resolvedDbPath` (current line 177):

```typescript
  public settings: PersistedSettings;
```

In the constructor, immediately after `this.resolvedDbPath = ...` is assigned (current line 196), add:

```typescript
    this.settings = loadSettings(path.dirname(this.resolvedDbPath));
```

- [ ] **Step 3: Replace the fake `/api/settings` handler**

Find the current handler (`if (url.pathname === '/api/settings') { ... }`, currently around line 686). Replace the entire block:

```typescript
    if (url.pathname === '/api/settings') {
      if (req.method === 'GET') {
        return this.sendJson(res, 200, { recentLimit: this.settings.recentLimit });
      }
      if (req.method === 'POST') {
        const body = await this.parseBody(req);
        const recentLimit = Number(body.recentLimit);
        if (!Number.isFinite(recentLimit) || recentLimit < 1) {
          return this.sendJson(res, 400, { error: 'recentLimit must be a positive number' });
        }
        this.settings = { recentLimit };
        saveSettings(path.dirname(this.resolvedDbPath), this.settings);
        this.log('Settings', 'Updated settings', this.settings);
        return this.sendJson(res, 200, { success: true, settings: this.settings });
      }
```

(Leave whatever closing brace/fallthrough already exists immediately after this block untouched.)

- [ ] **Step 4: Wire the real value into both `buildContext` call sites**

At current line 680 (`GET /context` endpoint):
```typescript
      const context = this.ctx.buildContext({ projectPath: project, currentPrompt: prompt });
```
becomes:
```typescript
      const context = this.ctx.buildContext({ projectPath: project, currentPrompt: prompt, recentLimit: this.settings.recentLimit });
```

At current line 747 (`PreInvocation` hook handler):
```typescript
      const context = this.ctx.buildContext({
```
— the object literal that follows should get `recentLimit: this.settings.recentLimit,` added as a property (matching the existing `projectPath`/`currentPrompt` properties already there).

- [ ] **Step 5: Build**

Run: `npm run build`
Expected: no TypeScript errors.

- [ ] **Step 6: Manual verification — the setting actually changes behavior**

```bash
# restart the daemon so it picks up the new build, then:
curl -s -X POST http://127.0.0.1:37788/api/settings -H "Content-Type: application/json" -d "{\"recentLimit\": 1}"
curl -s http://127.0.0.1:37788/api/settings
```
Expected: POST returns `{"success":true,"settings":{"recentLimit":1}}`, GET returns `{"recentLimit":1}`. Then confirm `~/.antigravity-mem/settings.json` now contains `{"recentLimit": 1}`, and restart the daemon again to confirm it loads `1` (not the default `5`) on the next `GET /api/settings` — proving persistence, not just an in-memory change.

- [ ] **Step 7: Commit**

```bash
git add src/core/settings-store.ts src/worker/daemon.ts
git commit -m "fix: wire /api/settings recentLimit to real context injection, drop fake fields"
```

---

### Task 3: agy retry + guaranteed-never-stuck session summarization

**Files:**
- Modify: `src/gemini/client.ts`
- Modify: `src/gemini/summarizer.ts`

**Interfaces:**
- Consumes (existing): `SessionSummarizer.enrichShortSummary` (private, already exists at `src/gemini/summarizer.ts` current lines 111-131) — reused, not reimplemented
- No new exported interfaces — internal resilience only

- [ ] **Step 1: Retry once inside `viaAgyOrThrow` before giving up**

In `src/gemini/client.ts`, replace the `viaAgyOrThrow` method:

```typescript
  private async viaAgyOrThrow(prompt: string, label: string, priorErr?: unknown): Promise<string> {
    if (agyAvailable()) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          console.error(`[Gemini] ${label} agy attempt ${attempt} — waiting 3s before retry...`);
          await new Promise((r) => setTimeout(r, 3000));
        }
        console.error(`[Gemini] ${label} → delegating to agy CLI (attempt ${attempt + 1}/2)`);
        try {
          return await callAgy(prompt);
        } catch (agyErr: any) {
          if (attempt === 1) {
            const priorMsg = priorErr ? ` (Gemini API: ${(priorErr as any)?.message || priorErr})` : '';
            throw new Error(`${label} failed: agy CLI errored twice: ${agyErr.message}${priorMsg}`);
          }
          console.error(`[Gemini] ${label} agy attempt ${attempt + 1} failed:`, agyErr.message);
        }
      }
    }
    const priorMsg = priorErr ? ` Gemini API also failed: ${(priorErr as any)?.message || priorErr}.` : '';
    throw new Error(`${label} failed: no GEMINI_API_KEY configured and agy CLI is not available on this machine.${priorMsg}`);
  }
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: no TypeScript errors.

- [ ] **Step 3: Write the failing assertion for guaranteed-never-stuck summarization**

Append to `test/test-memory.ts`, after the Task 3 (`getTimeline`) additions from the layered-retrieval plan:

```typescript
  // 16. summarize() never leaves a session stuck 'active' even when the
  // summary generator fails completely (matches a real agy-flake bug found
  // in production: a thrown summarizeSession left a session active forever).
  class AlwaysFailsSummaryGenerator {
    async summarizeSession(): Promise<string> {
      throw new Error('simulated total failure');
    }
    async summarizeSessionStructured(): Promise<null> {
      throw new Error('simulated total failure');
    }
  }
  const failSession = db.createSession(projectPath, 'Session that will fail to summarize via AI');
  const failObs = db.saveObservation(failSession.id, 'create_file', { path: 'src/risky.ts' });
  db.updateObservationResult(failObs.id, 'File created');
  const failingSummarizer = new SessionSummarizer(db, new AlwaysFailsSummaryGenerator() as any);
  const fallbackSummary = await failingSummarizer.summarize(failSession.id);
  assert(fallbackSummary.length > 0, 'Fallback summary must not be empty even when the generator always throws');
  const failedSessionRow = db.getSession(failSession.id);
  assert.strictEqual(failedSessionRow!.status, 'summarized', 'Session must never stay stuck active when AI summarization totally fails');
  console.log('✓ summarize() falls back to a deterministic summary and closes the session when AI totally fails');
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — the test throws `simulated total failure` uncaught, because `summarize()` doesn't yet catch a total `summarizeSession` failure.

- [ ] **Step 5: Make `summarize()` never propagate a summary-generation failure**

In `src/gemini/summarizer.ts`, replace the block from `const userPrompt = session.user_prompt || 'Coding session';` (current line 61) through the retry loop (ending at current line 85, just before `if (summary.length < MIN_SUMMARY_LENGTH) {`):

```typescript
    const userPrompt = session.user_prompt || 'Coding session';
    let summary = '';
    try {
      summary = await this.gemini.summarizeSession(userPrompt, compressedTexts);
    } catch (err: any) {
      console.error('[Summarizer] summarizeSession failed, will fall back to a deterministic summary:', err?.message || err);
    }
    console.error('[Summarizer] Initial summary', {
      sessionId,
      summaryLength: summary.length
    });

    // Quality guardrail: retry if summary is too short (including empty, from a failure above)
    let retries = 0;
    while (summary.length < MIN_SUMMARY_LENGTH && retries < MAX_RETRIES) {
      retries++;
      console.warn('[Summarizer] Summary too short, retrying', {
        attempt: retries,
        currentLength: summary.length,
        minRequired: MIN_SUMMARY_LENGTH
      });
      try {
        summary = await this.gemini.summarizeSession(
          `${userPrompt} (IMPORTANT: provide a detailed, comprehensive summary — the previous attempt was too brief)`,
          compressedTexts
        );
      } catch (err: any) {
        console.error('[Summarizer] Retry attempt failed:', err?.message || err);
      }
      console.error('[Summarizer] Retry result', {
        attempt: retries,
        summaryLength: summary.length
      });
    }
```

This keeps every line after it (the existing `if (summary.length < MIN_SUMMARY_LENGTH) { ... this.enrichShortSummary(...) ... }` block and everything below) completely unchanged — `enrichShortSummary('', userPrompt, compressedTexts)` already produces real, non-empty, deterministic content (session goal + file list + action count) from a `''` input, so the existing fallback path now doubles as the "AI totally failed" fallback with zero new logic needed there.

- [ ] **Step 6: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS, including `✓ summarize() falls back to a deterministic summary and closes the session when AI totally fails`, and every prior assertion still passes (confirms the refactor didn't change behavior for the success path).

- [ ] **Step 7: Manual verification against the real bug that was found**

Restart the daemon, then re-run the exact sequence that reproduced the original bug (a `Stop` hook on a session with observations, using the real `agy`-backed path):

```bash
npx ts-node test/test-all-phases.ts
```
Expected: Phase 5 passes (session reaches `summarized` status within the 60s poll window from the earlier fix) — if `agy` flakes again during this run, the session must still end up `summarized` (via the deterministic fallback) rather than the test timing out at `active`, proving the fix holds even under a real flake, not just the simulated one in the unit test.

- [ ] **Step 8: Commit**

```bash
git add src/gemini/client.ts src/gemini/summarizer.ts test/test-memory.ts
git commit -m "fix: retry agy once, guarantee sessions never stay stuck active on total AI failure"
```

---

## Self-Review

**Spec coverage:** Branding (verified exact strings, decision: fix in place) → Task 1. `/api/settings` disconnected prop (verified exact hardcoded GET, no-op POST, no read-back into `buildContext`) → Task 2, scoped to the one field (`recentLimit`) that maps to real existing behavior — explicitly not inventing OpenRouter/multi-provider support the copied UI's form implies. Agy flake stranding a session (reproduced live, exact error message captured) → Task 3, both a retry (reduces how often the fallback is needed) and a guaranteed-non-stuck fallback (handles it even when retry doesn't help).

**Placeholder scan:** none — every step has literal code/commands, verified file paths and line numbers, and concrete expected output.

**Type consistency:** `PersistedSettings` (Task 2) is used identically in `settings-store.ts`'s two functions and in `daemon.ts`'s `this.settings` field and both call sites. `AlwaysFailsSummaryGenerator` (Task 3's test) satisfies the same `SummaryGenerator` interface shape (`summarizeSession`/`summarizeSessionStructured`) already established for `FakeSummaryGenerator` in the layered-retrieval plan's Task 4 work — consistent test-double pattern, not a new one invented per test.

**Scope check:** three independent, bounded fixes, each touching disjoint files (Task 2 and Task 3 both touch code near each other conceptually but in entirely separate files with zero shared lines) — each is independently committable and independently revertable if one needs to be undone.
