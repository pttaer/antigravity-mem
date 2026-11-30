# Packaging Manifest + Test-Suite Shutdown Hang Fixes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or do it directly (both tasks are single-file, mechanical fixes — see Global Constraints). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix two confirmed-live defects surfaced by a pasted audit report, after verifying against current source that the other two claimed defects in that report are already fixed or were never real:

- Claimed gap "Summary Schema Alignment (S366)" — **false positive**. `src/gemini/client.ts:154-188` and `src/worker/daemon.ts:159-160` already use `investigated`/`learned`, not `keyDecisions` (fixed earlier this session, commits `12d1918`/`5ca306d`/`9586cdd`). No action.
- Claimed gap "Process Lifecycle & Auto-Start" — **false positive**. `src/cli/hook-runner.ts` (`spawnDaemonDetached`, `isDaemonRunning`/liveness check) already self-heals: every hook invocation checks whether the daemon is up and respawns it detached (via Windows Task Scheduler `schtasks`, which escapes the terminal/job-object lifetime) if not. No action.

Two real ones:
1. `package.json`'s `"files"` array omits `web/**/*` — an installed npm package can't serve the viewer at all.
2. The Stop-hook idle-debounce `setTimeout` (added this session, `src/worker/daemon.ts` Stop handler) is not `.unref()`'d and is never cleared in `daemon.stop()` — this, not the intervals (which are already correctly `.unref()`'d), is why `npm test` (`test/test-all-phases.ts`) hangs for up to 5 minutes after it calls `/hook/Stop`.

## Global Constraints

- Both tasks are single-file, mechanical, fully-specified below — no subagent ceremony needed, execute directly.
- Do not touch the compression/heartbeat interval `.unref()` calls (`src/worker/daemon.ts:206-223`) — those are already correct; do not "improve" what isn't broken.
- Do not add a build step or bundler for `web/` — it's already static files, just needs including in the manifest.

---

### Task 1: Include `web/` in the npm package manifest

**Files:**
- Modify: `package.json` (line 19-22, `"files"` array)

- [x] **Step 1: Edit**

```json
  "files": [
    "dist/**/*",
    "skills/**/*",
    "web/**/*"
  ],
```

- [x] **Step 2: Verify**

Run: `npm pack --dry-run` and confirm the file listing includes `web/viewer.html`, `web/viewer-bundle.js`, and the SVG icons under `web/`.

- [x] **Step 3: Commit**

```bash
git add package.json
git commit -m "fix: include web/ viewer assets in the npm package manifest"
```

---

### Task 2: Clear the Stop-debounce timer on daemon shutdown

**Files:**
- Modify: `src/worker/daemon.ts` (`stop()` method, ~line 372-390; the Stop-hook handler, ~line 862-896)

**Root cause:** `stop()` clears `compressionInterval` and `heartbeatInterval` but has no knowledge of `pendingFinalize` — the per-conversation `Map<string, NodeJS.Timeout>` holding the 5-minute Stop-debounce timers added earlier this session. A live timer keeps the Node event loop open regardless of `server.close()`, so any test or CLI invocation that calls `/hook/Stop` and then `daemon.stop()` hangs until that timer's `STOP_DEBOUNCE_MS` (5 min) elapses.

- [x] **Step 1: Add unref as defense-in-depth**

In the Stop-hook handler (inside the `if (currentSession && currentSession.status === 'active')` block, where `const timer = setTimeout(...)` is created), add immediately after the `pendingFinalize.set(...)` call:

```typescript
        this.pendingFinalize.set(conversationId, timer);
        if (typeof timer.unref === 'function') timer.unref();
```

This alone does not fix the test hang caused by a deliberate `daemon.stop()` call unrefing only stops it from blocking process exit when Node has nothing else to do — it does not cancel the timer, so a still-running process would still fire the stale summarization 5 minutes later. Step 2 is the actual fix; this step matches the existing pattern used for the two intervals and is cheap insurance for any other caller that never explicitly calls `stop()`.

- [x] **Step 2: Clear all pending timers in `stop()`**

In `stop()` (~line 372), add before the existing interval-clearing lines:

```typescript
  public stop(): Promise<void> {
    for (const timer of this.pendingFinalize.values()) {
      clearTimeout(timer);
    }
    this.pendingFinalize.clear();
    if (this.compressionInterval) {
```

- [x] **Step 3: Verify — the actual hang**

Run: `npm test` (i.e. `ts-node test/test-all-phases.ts`)
Expected: completes and exits on its own, no longer hangs for 5 minutes after the Phase 5 (`/hook/Stop`) check. Confirm total wall-clock time is seconds, not minutes.

- [x] **Step 4: Regression check**

Run: `npm run test:unit` and `npm run build`
Expected: both clean — this task touches shutdown/timer code only, no interface changes.

- [x] **Step 5: Commit**

```bash
git add src/worker/daemon.ts
git commit -m "fix: clear pending Stop-debounce timers on daemon shutdown to stop test hang"
```

---

## Manual Verification

1. `npm pack --dry-run` output lists `web/` files (Task 1).
2. `npm test` finishes promptly instead of hanging ~5 minutes (Task 2) — this is the direct fix for the "Hanging Test Suite" complaint; the actual cause was the Stop-debounce timer, not the already-`.unref()`'d compression/heartbeat intervals the original report pointed at.
