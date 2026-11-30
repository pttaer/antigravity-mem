# Web UI v17 Parity Upgrades Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port high-value `claude-mem` v17 Web UI features—Review Stack (`My Work`), Session Detail page (`#/sessions/:id`), in-UI deletion with inline confirmation, prompt folding, and floating-pill / skeleton visual polish—into AntigravityMem's zero-dependency TypeScript Web UI and daemon.

**Architecture:** Keep the existing zero-framework TypeScript + `esbuild` pipeline (`src/web/work-view/*` and `src/web/viewer/*` -> `web/*`) while extracting new features into focused browser modules (`review-stack.ts`, `feed-helpers.ts`, `session-detail.ts`). Back them with SQLite persistence (`review_stack_events` table, `deleteObservation` with session counter reconciliation, and `getSessionDetail`) and HTTP/SSE endpoints in `src/worker/daemon.ts`.

**Tech Stack:** TypeScript, Node `http`, `better-sqlite3`, `esbuild` (`scripts/build-web.mjs`), assert-based `ts-node` test scripts (`test/test-memory.ts`, `test/test-all-phases.ts`).

**Spec:** Derived from `/grill-me` alignment in conversation `1d756878-42e1-400e-8936-f94eaf5f5eac` (2026-11-27).

## Global Constraints

- Do not add any new npm dependencies (zero frontend frameworks; use existing TypeScript + `esbuild` setup).
- Do not modify `src/mcp-app/*` (MCP App side pane is out of scope for this plan).
- Do not add Cloud Sync (`cmem.ai`), billing, multi-user `Team` view, or multi-language i18n scaffolding.
- Respect `prefers-reduced-motion` and existing WCAG contrast tokens in `src/web/shared/theme.css`.
- Always run `npm run build` after modifying `src/web/*` so `web/` bundles are regenerated before verification.
- Never use `window.confirm()` or `window.alert()` for delete flows; use inline two-step confirmation buttons.

---

## File Structure Map

- Modify: `src/core/database.ts` — Add `review_stack_events` table + `getReviewStackSnapshot`, `applyReviewStackAction`, `deleteObservation`, `getSessionDetail` methods.
- Modify: `src/worker/daemon.ts` — Add `GET/POST /api/work-view/review-stack*`, `GET /api/sessions/:id`, `DELETE /api/sessions/:id`, `DELETE /api/observations/:id` + SSE broadcasts (`item_deleted`, `review_stack_updated`).
- Modify: `src/web/shared/theme.css` — Add floating-pill scroll topbar styles, skeleton loading shimmer (motion-safe), inline-confirm button styles, and Review Stack deck layout styles.
- Modify: `src/web/shared/format.ts` — Add `formatTimestamp` helper supporting `clock` vs `relative` mode toggle.
- Create: `src/web/work-view/review-stack.ts` — Review Stack deck state, focus filter, `Work`/`Browse` modes, `Seen`/`Skip`/`Mark Group Seen`/`Bookmark`/`Follow-up`/`Undo` actions, history panel, and keyboard navigation.
- Modify: `src/web/work-view/main.ts` — Register `'review-stack'` view under `Monitor`, mount floating-pill scroll listener, render skeleton loading state before first load.
- Modify: `src/web/work-view/index.html` — Add Review Stack card/deck layout styles.
- Create: `src/web/viewer/feed-helpers.ts` — `foldTimelineEntries` (collapse consecutive identical/empty prompts), `renderInlineDeleteControl` (two-step inline confirmation), and scroll-to-top button helper.
- Create: `src/web/viewer/session-detail.ts` — `SessionDetail` view (`#/sessions/:id`) with pinned `SummaryCard`, category filter, search input, folded prompt timeline, and delete session/observation controls.
- Modify: `src/web/viewer/main.ts` — Parse `#/sessions/:id` route, integrate prompt folding, inline delete controls, time-mode toggle (`relative`/`clock`), clickable session links, and SSE `item_deleted` handling.
- Modify: `src/web/viewer/index.html` — Add styles for folded prompt rows, inline confirm controls, session detail header, and scroll-to-top FAB.
- Modify: `test/test-memory.ts` & `test/test-all-phases.ts` — Unit and HTTP integration coverage for every new method, endpoint, and pure UI helper.

---

### Task 1: Review Stack persistence (`review_stack_events` table & database methods)

**Files:**
- Modify: `src/core/database.ts:1750-1864`
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces on `MemoryDatabase`:
  - `getReviewStackSnapshot(projectPath?: string): ReviewStackSnapshot`
  - `applyReviewStackAction(input: ReviewStackActionInput): { saved: boolean; eventId?: string; snapshot: ReviewStackSnapshot }`
- Exported types in `src/core/database.ts`:
  - `ReviewStackCardKind = 'summary' | 'note' | 'request'`
  - `ReviewStackCard`, `ReviewStackEvent`, `ReviewStackSnapshot`, `ReviewStackActionInput`

- [ ] **Step 1: Write the failing test**

Append to `runTests()` in `test/test-memory.ts` (before cleanup `if (fs.existsSync(testDbPath))`):

```typescript
  // Review Stack snapshot and actions (seen, skip, seen-group, bookmark, follow-up, undo)
  const rsSession = db.createSession(projectPath, 'Review Stack test session');
  db.updateSessionSummary(rsSession.id, '- Built Review Stack persistence', {
    filesChanged: ['src/core/database.ts'],
    investigated: ['Reviewed existing work_requests schema'],
    learned: ['Append-only review events support clean undo'],
    openItems: ['Wire HTTP routes'],
  });
  const rsNote = db.saveNote(rsSession.id, 'Remember keyboard nav', 'Use j/k/s shortcuts', 'UI decision');
  const snap1 = db.getReviewStackSnapshot(projectPath);
  const summaryCard = snap1.cards.find((c) => c.id === `summary:${rsSession.id}`);
  const noteCard = snap1.cards.find((c) => c.id === `note:${rsNote.id}`);
  assert.ok(summaryCard, 'summarized session must appear in Review Stack cards');
  assert.ok(noteCard, 'saved note must appear in Review Stack cards');

  const seenRes = db.applyReviewStackAction({ action: 'seen', cardId: summaryCard!.id });
  assert.strictEqual(seenRes.saved, true);
  assert.ok(!seenRes.snapshot.pendingCardIds.includes(summaryCard!.id), 'seen card must leave pending deck');

  const undoRes = db.applyReviewStackAction({ action: 'undo', eventId: seenRes.eventId! });
  assert.strictEqual(undoRes.saved, true);
  assert.ok(undoRes.snapshot.pendingCardIds.includes(summaryCard!.id), 'undo must return card to pending deck');

  const bmRes = db.applyReviewStackAction({ action: 'bookmark', cardId: noteCard!.id, saved: true });
  assert.strictEqual(bmRes.snapshot.bookmarks[noteCard!.id], true);

  const fuRes = db.applyReviewStackAction({ action: 'follow-up', cardId: noteCard!.id, note: 'Check mobile layout' });
  assert.strictEqual(fuRes.snapshot.followUps.length, 1);
  assert.strictEqual(fuRes.snapshot.followUps[0].closed, false);

  const fuClose = db.applyReviewStackAction({ action: 'set-follow-up', eventId: fuRes.eventId!, closed: true });
  assert.strictEqual(fuClose.snapshot.followUps[0].closed, true);

  const groupRes = db.applyReviewStackAction({ action: 'seen-group', focus: summaryCard!.focus });
  assert.strictEqual(groupRes.saved, true);
  assert.strictEqual(groupRes.snapshot.pendingCardIds.filter((id) => {
    const card = groupRes.snapshot.cards.find((c) => c.id === id);
    return card?.focus === summaryCard!.focus;
  }).length, 0, 'seen-group must clear all pending cards in that focus');

  const undoGroup = db.applyReviewStackAction({ action: 'undo-group', groupId: groupRes.eventId! });
  assert.ok(undoGroup.snapshot.pendingCardIds.includes(summaryCard!.id), 'undo-group must restore group cards');
  console.log('✓ Review Stack snapshot, seen/skip/bookmark/follow-up, and group undo work cleanly');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getReviewStackSnapshot is not a function` (compile or runtime error).

- [ ] **Step 3: Add `review_stack_events` schema and methods to `src/core/database.ts`**

1. Export types near the top of `src/core/database.ts` (after `BuildStoryEntry` interface):

```typescript
export type ReviewStackCardKind = 'summary' | 'note' | 'request';

export interface ReviewStackCard {
  id: string;
  kind: ReviewStackCardKind;
  title: string;
  excerpt: string;
  projectPath: string;
  projectName: string;
  focus: string;
  focusId?: string | null;
  sessionId: string;
  createdAt: number;
  bullets?: string[];
  files?: string[];
}

export interface ReviewStackEvent {
  id: string;
  card_id: string;
  focus: string;
  action: 'seen' | 'skip' | 'bookmark' | 'follow-up';
  group_id?: string | null;
  note?: string | null;
  closed: number;
  undone: number;
  created_at: number;
}

export interface ReviewStackSnapshot {
  cards: ReviewStackCard[];
  pendingCardIds: string[];
  reviews: ReviewStackEvent[];
  bookmarks: Record<string, boolean>;
  followUps: Array<{
    id: string;
    cardId: string;
    cardTitle: string;
    note: string;
    closed: boolean;
    createdAt: number;
  }>;
}

export type ReviewStackActionInput =
  | { action: 'seen' | 'skip'; cardId: string }
  | { action: 'seen-group'; focus: string; projectPath?: string }
  | { action: 'bookmark'; cardId: string; saved: boolean }
  | { action: 'follow-up'; cardId: string; note: string }
  | { action: 'set-follow-up'; eventId: string; closed: boolean }
  | { action: 'undo'; eventId: string }
  | { action: 'undo-group'; groupId: string };
```

2. In `initializeSchema()` inside `src/core/database.ts` (after line 1765):

```sql
      CREATE TABLE IF NOT EXISTS review_stack_events (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL,
        focus TEXT NOT NULL,
        action TEXT NOT NULL,
        group_id TEXT,
        note TEXT,
        closed INTEGER DEFAULT 0,
        undone INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_review_stack_card ON review_stack_events(card_id);
      CREATE INDEX IF NOT EXISTS idx_review_stack_created ON review_stack_events(created_at DESC);
```

3. Add `getReviewStackSnapshot` and `applyReviewStackAction` to `MemoryDatabase` in `src/core/database.ts`:

```typescript
  getReviewStackSnapshot(projectPath?: string): ReviewStackSnapshot {
    const pfSess = this.projectFilter('s.project_path', projectPath);
    const sessWhere = pfSess.clause ? `AND ${pfSess.clause}` : '';

    const sessions = this.db.prepare(
      `SELECT s.*, w.focus_area_id, f.title as focus_area_title
       FROM sessions s
       LEFT JOIN work_requests w ON w.session_id = s.id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE s.summary IS NOT NULL AND s.summary != '' ${sessWhere}
       ORDER BY s.created_at DESC
       LIMIT 80`
    ).all(...pfSess.params) as Array<Session & { focus_area_id?: string | null; focus_area_title?: string | null }>;

    const notes = this.db.prepare(
      `SELECT n.*, s.project_path, w.focus_area_id, f.title as focus_area_title
       FROM notes n
       JOIN sessions s ON s.id = n.session_id
       LEFT JOIN work_requests w ON w.session_id = s.id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE 1=1 ${sessWhere}
       ORDER BY n.timestamp DESC
       LIMIT 80`
    ).all(...pfSess.params) as Array<Note & { project_path: string; focus_area_id?: string | null; focus_area_title?: string | null }>;

    const pfReq = this.projectFilter('w.project_path', projectPath);
    const reqWhere = pfReq.clause ? `AND ${pfReq.clause}` : '';
    const requests = this.db.prepare(
      `SELECT w.*, f.title as focus_area_title
       FROM work_requests w
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE w.status IN ('needs_you', 'shipped') ${reqWhere}
       ORDER BY w.reviewed_at DESC
       LIMIT 60`
    ).all(...pfReq.params) as Array<WorkRequest & { focus_area_title?: string | null }>;

    const cards: ReviewStackCard[] = [];
    for (const s of sessions) {
      let structured: StructuredSummary | null = null;
      if (s.summary_json) {
        try { structured = JSON.parse(s.summary_json); } catch { }
      }
      const projName = path.basename(s.project_path || 'AntigravityMem');
      cards.push({
        id: `summary:${s.id}`,
        kind: 'summary',
        title: s.custom_title || s.user_prompt || `Session ${s.id.slice(0, 12)}`,
        excerpt: s.summary || '',
        projectPath: s.project_path,
        projectName: projName,
        focus: s.focus_area_title || projName,
        focusId: s.focus_area_id || null,
        sessionId: s.id,
        createdAt: s.ended_at || s.created_at,
        bullets: [
          ...(structured?.learned || []),
          ...(structured?.openItems || []).map((o) => `Next: ${o}`),
        ].slice(0, 5),
        files: (structured?.filesChanged || []).slice(0, 6),
      });
    }

    for (const n of notes) {
      const projName = path.basename(n.project_path || 'AntigravityMem');
      cards.push({
        id: `note:${n.id}`,
        kind: 'note',
        title: n.user_prompt || 'Saved Note',
        excerpt: [n.ai_response, n.annotation].filter(Boolean).join('\n\n'),
        projectPath: n.project_path,
        projectName: projName,
        focus: n.focus_area_title || projName,
        focusId: n.focus_area_id || null,
        sessionId: n.session_id,
        createdAt: n.timestamp,
      });
    }

    for (const r of requests) {
      const projName = path.basename(r.project_path || 'AntigravityMem');
      cards.push({
        id: `request:${r.id}`,
        kind: 'request',
        title: r.title,
        excerpt: [r.summary, r.agent_move ? `Next: ${r.agent_move}` : ''].filter(Boolean).join('\n\n'),
        projectPath: r.project_path,
        projectName: projName,
        focus: r.focus_area_title || projName,
        focusId: r.focus_area_id || null,
        sessionId: r.session_id,
        createdAt: r.reviewed_at || r.updated_at,
      });
    }

    cards.sort((a, b) => b.createdAt - a.createdAt);

    const events = this.db.prepare(
      `SELECT * FROM review_stack_events WHERE undone = 0 ORDER BY created_at DESC LIMIT 500`
    ).all() as ReviewStackEvent[];

    const decidedCards = new Set<string>();
    const bookmarks: Record<string, boolean> = {};
    const cardTitleMap = new Map(cards.map((c) => [c.id, c.title]));
    const followUps: ReviewStackSnapshot['followUps'] = [];

    for (const ev of events) {
      if (ev.action === 'seen' || ev.action === 'skip') {
        decidedCards.add(ev.card_id);
      } else if (ev.action === 'bookmark' && !(ev.card_id in bookmarks)) {
        bookmarks[ev.card_id] = ev.closed === 0;
      } else if (ev.action === 'follow-up') {
        followUps.push({
          id: ev.id,
          cardId: ev.card_id,
          cardTitle: cardTitleMap.get(ev.card_id) || ev.card_id,
          note: ev.note || '',
          closed: ev.closed === 1,
          createdAt: ev.created_at,
        });
      }
    }

    const pendingCardIds = cards.filter((c) => !decidedCards.has(c.id)).map((c) => c.id);
    return { cards, pendingCardIds, reviews: events, bookmarks, followUps };
  }

  applyReviewStackAction(input: ReviewStackActionInput): { saved: boolean; eventId?: string; snapshot: ReviewStackSnapshot } {
    const now = Date.now();
    if (input.action === 'seen' || input.action === 'skip') {
      const snap = this.getReviewStackSnapshot();
      const card = snap.cards.find((c) => c.id === input.cardId);
      const id = `rse_${randomUUID()}`;
      this.db.prepare(
        `INSERT INTO review_stack_events (id, card_id, focus, action, created_at) VALUES (?, ?, ?, ?, ?)`
      ).run(id, input.cardId, card?.focus || 'General', input.action, now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot() };
    }

    if (input.action === 'seen-group') {
      const snap = this.getReviewStackSnapshot(input.projectPath);
      const pendingSet = new Set(snap.pendingCardIds);
      const targets = snap.cards.filter((c) => pendingSet.has(c.id) && c.focus === input.focus);
      if (targets.length === 0) {
        return { saved: false, snapshot: snap };
      }
      const groupId = `rsg_${randomUUID()}`;
      const insert = this.db.prepare(
        `INSERT INTO review_stack_events (id, card_id, focus, action, group_id, created_at) VALUES (?, ?, ?, 'seen', ?, ?)`
      );
      const tx = this.db.transaction(() => {
        for (const t of targets) {
          insert.run(`rse_${randomUUID()}`, t.id, t.focus, groupId, now);
        }
      });
      tx();
      return { saved: true, eventId: groupId, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'bookmark') {
      const snap = this.getReviewStackSnapshot();
      const card = snap.cards.find((c) => c.id === input.cardId);
      const id = `rse_${randomUUID()}`;
      this.db.prepare(
        `INSERT INTO review_stack_events (id, card_id, focus, action, closed, created_at) VALUES (?, ?, ?, 'bookmark', ?, ?)`
      ).run(id, input.cardId, card?.focus || 'General', input.saved ? 0 : 1, now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot() };
    }

    if (input.action === 'follow-up') {
      const snap = this.getReviewStackSnapshot();
      const card = snap.cards.find((c) => c.id === input.cardId);
      const id = `rse_${randomUUID()}`;
      this.db.prepare(
        `INSERT INTO review_stack_events (id, card_id, focus, action, note, closed, created_at) VALUES (?, ?, ?, 'follow-up', ?, 0, ?)`
      ).run(id, input.cardId, card?.focus || 'General', input.note.trim(), now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot() };
    }

    if (input.action === 'set-follow-up') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET closed = ? WHERE id = ? AND action = 'follow-up'`
      ).run(input.closed ? 1 : 0, input.eventId);
      return { saved: (res.changes as number) > 0, eventId: input.eventId, snapshot: this.getReviewStackSnapshot() };
    }

    if (input.action === 'undo') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET undone = 1 WHERE id = ?`
      ).run(input.eventId);
      return { saved: (res.changes as number) > 0, eventId: input.eventId, snapshot: this.getReviewStackSnapshot() };
    }

    if (input.action === 'undo-group') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET undone = 1 WHERE group_id = ?`
      ).run(input.groupId);
      return { saved: (res.changes as number) > 0, eventId: input.groupId, snapshot: this.getReviewStackSnapshot() };
    }

    return { saved: false, snapshot: this.getReviewStackSnapshot() };
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ Review Stack snapshot, seen/skip/bookmark/follow-up, and group undo work cleanly`

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add review_stack_events table and Review Stack DB persistence"
```

---

### Task 2: Session detail & observation deletion database methods

**Files:**
- Modify: `src/core/database.ts:905-915`
- Test: `test/test-memory.ts`

**Interfaces:**
- Consumes: `getSession`, `getObservationsForSession`, `getNotesForSession`, `getCheckpointsForSession` (existing in `MemoryDatabase`)
- Produces on `MemoryDatabase`:
  - `deleteObservation(observationId: string): { deleted: boolean; sessionId?: string }`
  - `getSessionDetail(sessionId: string): { session: Session; observations: Observation[]; notes: Note[]; checkpoints: SummaryCheckpoint[] } | null`

- [ ] **Step 1: Write the failing test**

Append to `test/test-memory.ts`:

```typescript
  // getSessionDetail and deleteObservation (with session counter reconciliation)
  const delSess = db.createSession(projectPath, 'Delete observation test');
  const delObs1 = db.saveObservation(delSess.id, 'read_file', { path: 'src/a.ts' }, undefined);
  const delObs2 = db.saveObservation(delSess.id, 'edit_file', { path: 'src/b.ts' }, undefined);
  db.updateObservationCompressed(delObs1.id, 'Read a.ts', 120, 20);
  db.updateObservationCompressed(delObs2.id, 'Edited b.ts', 140, 20);

  const detailBefore = db.getSessionDetail(delSess.id);
  assert.ok(detailBefore, 'getSessionDetail must return existing session');
  assert.strictEqual(detailBefore!.observations.length, 2);

  const delRes = db.deleteObservation(delObs1.id);
  assert.strictEqual(delRes.deleted, true);
  assert.strictEqual(delRes.sessionId, delSess.id);

  const detailAfter = db.getSessionDetail(delSess.id);
  assert.strictEqual(detailAfter!.observations.length, 1);
  assert.strictEqual(detailAfter!.session.total_observations, 1, 'session total_observations must decrement when deleting an observation');
  assert.strictEqual(db.getSessionDetail('nonexistent-session-id'), null);
  console.log('✓ getSessionDetail and deleteObservation reconcile session counters cleanly');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `db.getSessionDetail is not a function`.

- [ ] **Step 3: Implement `deleteObservation` and `getSessionDetail` in `src/core/database.ts`**

Add right after `deleteSession` (around line 910 in `src/core/database.ts`):

```typescript
  deleteObservation(observationId: string): { deleted: boolean; sessionId?: string } {
    const row = this.db.prepare(
      `SELECT id, session_id, COALESCE(tokens_saved, 0) as tokens_saved FROM observations WHERE id = ?`
    ).get(observationId) as { id: string; session_id: string; tokens_saved: number } | undefined;
    if (!row) return { deleted: false };

    const tx = this.db.transaction(() => {
      this.db.prepare(`DELETE FROM observations WHERE id = ?`).run(observationId);
      this.db.prepare(
        `UPDATE sessions
         SET total_observations = MAX(0, total_observations - 1),
             tokens_saved = MAX(0, tokens_saved - ?)
         WHERE id = ?`
      ).run(row.tokens_saved, row.session_id);
    });
    tx();
    return { deleted: true, sessionId: row.session_id };
  }

  getSessionDetail(sessionId: string): {
    session: Session;
    observations: Observation[];
    notes: Note[];
    checkpoints: SummaryCheckpoint[];
  } | null {
    const session = this.getSession(sessionId);
    if (!session) return null;
    return {
      session,
      observations: this.getObservationsForSession(sessionId),
      notes: this.getNotesForSession(sessionId),
      checkpoints: this.getCheckpointsForSession(sessionId),
    };
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ getSessionDetail and deleteObservation reconcile session counters cleanly`

- [ ] **Step 5: Commit**

```bash
git add src/core/database.ts test/test-memory.ts
git commit -m "feat: add getSessionDetail and deleteObservation database methods"
```

---

### Task 3: Daemon HTTP & SSE routes for Review Stack, Session Detail, and Deletion

**Files:**
- Modify: `src/worker/daemon.ts:740-898`
- Test: `test/test-all-phases.ts`

**Interfaces:**
- Consumes from `MemoryDatabase`:
  - `getReviewStackSnapshot(projectPath?: string)`
  - `applyReviewStackAction(input)`
  - `getSessionDetail(sessionId)`
  - `deleteSession(sessionId)`
  - `deleteObservation(observationId)`
- Exposes HTTP endpoints:
  - `GET /api/work-view/review-stack?project=...`
  - `POST /api/work-view/review-stack/action`
  - `GET /api/sessions/:id`
  - `DELETE /api/sessions/:id` (returns `409` if `session.status === 'active'` unless `?force=true`, `404` if missing, `200 { ok: true }` + broadcasts SSE `{ type: 'item_deleted', itemType: 'session', id }`)
  - `DELETE /api/observations/:id` (returns `404` if missing, `200 { ok: true, sessionId }` + broadcasts SSE `{ type: 'item_deleted', itemType: 'observation', id }`)

- [ ] **Step 1: Write the failing HTTP tests in `test/test-all-phases.ts`**

Add to `test/test-all-phases.ts` (before `daemon.stop()` in the `try` block):

```typescript
    // -------------------------------------------------------------
    // Review Stack, Session Detail, and Delete API checks
    // -------------------------------------------------------------
    const seededSessions = await sendRequest('GET', '/api/sessions?limit=5');
    assert.ok(Array.isArray(seededSessions.items) && seededSessions.items.length > 0, 'Expected at least one session for detail/delete test');
    const targetSessionId = seededSessions.items[0].id;

    const sessionDetail = await sendRequest('GET', `/api/sessions/${encodeURIComponent(targetSessionId)}`);
    assert.strictEqual(sessionDetail.session.id, targetSessionId);
    assert.ok(Array.isArray(sessionDetail.observations));

    const stackBefore = await sendRequest('GET', '/api/work-view/review-stack');
    assert.ok(Array.isArray(stackBefore.cards), 'Review stack must return cards array');
    if (stackBefore.cards.length > 0) {
      const firstCardId = stackBefore.cards[0].id;
      const seenResp = await sendRequest('POST', '/api/work-view/review-stack/action', {
        action: 'seen',
        cardId: firstCardId,
      });
      assert.strictEqual(seenResp.saved, true);
      const undoResp = await sendRequest('POST', '/api/work-view/review-stack/action', {
        action: 'undo',
        eventId: seenResp.eventId,
      });
      assert.strictEqual(undoResp.saved, true);
    }

    if (sessionDetail.observations.length > 0) {
      const obsToDelete = sessionDetail.observations[0].raw_id;
      const delObsResp = await sendRequest('DELETE', `/api/observations/${encodeURIComponent(obsToDelete)}`);
      assert.strictEqual(delObsResp.ok, true);
    }

    const delSessResp = await sendRequest('DELETE', `/api/sessions/${encodeURIComponent(targetSessionId)}?force=true`);
    assert.strictEqual(delSessResp.ok, true);
    const missingDetail = await sendRequest('GET', `/api/sessions/${encodeURIComponent(targetSessionId)}`);
    assert.strictEqual(missingDetail.error, 'Session not found');
    console.log('✓ Review Stack, Session Detail, and Delete endpoints verified');
```

- [ ] **Step 2: Run `npm test` to verify it fails**

Run: `npm test`
Expected: FAIL — `404` or missing fields from `/api/sessions/:id` and `/api/work-view/review-stack`.

- [ ] **Step 3: Add routes in `src/worker/daemon.ts`**

1. Right after `/api/sessions` (after line 772 in `src/worker/daemon.ts`), add `GET /api/sessions/:id`, `DELETE /api/sessions/:id`, and `DELETE /api/observations/:id`:

```typescript
    // 4b-2. Single Session Detail & Delete
    const sessionIdMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (sessionIdMatch) {
      const sessionId = decodeURIComponent(sessionIdMatch[1]);
      if (req.method === 'GET') {
        const detail = this.db.getSessionDetail(sessionId);
        if (!detail) return this.sendJson(res, 404, { error: 'Session not found' });
        const obsWithProject = detail.observations.map((o) =>
          formatObservationForViewer({ ...o, project_path: detail.session.project_path })
        );
        return this.sendJson(res, 200, {
          session: {
            ...detail.session,
            title: detail.session.custom_title || deriveSessionTitle(detail.session, detail.observations),
            project: detail.session.project_path ? path.basename(detail.session.project_path) : 'AntigravityMem',
          },
          summary: formatSummaryForViewer(detail.session, detail.observations),
          observations: obsWithProject,
          notes: detail.notes,
          checkpoints: detail.checkpoints,
        });
      }
      if (req.method === 'DELETE') {
        const session = this.db.getSession(sessionId);
        if (!session) return this.sendJson(res, 404, { error: 'Session not found' });
        const force = url.searchParams.get('force') === 'true';
        if (session.status === 'active' && !force) {
          return this.sendJson(res, 409, { error: 'Active session cannot be deleted without force=true' });
        }
        const ok = this.db.deleteSession(sessionId);
        if (!ok) return this.sendJson(res, 404, { error: 'Session not found' });
        if (session.conversation_id) {
          this.conversationToSession.delete(session.conversation_id);
          this.pendingFinalize.delete(session.conversation_id);
        }
        this.broadcastMessage({ type: 'item_deleted', itemType: 'session', id: sessionId, timestamp: Date.now() });
        this.broadcastMessage({ type: 'work_updated', timestamp: Date.now() });
        return this.sendJson(res, 200, { ok: true, id: sessionId });
      }
    }

    const obsIdMatch = url.pathname.match(/^\/api\/observations\/([^/]+)$/);
    if (req.method === 'DELETE' && obsIdMatch) {
      const obsId = decodeURIComponent(obsIdMatch[1]);
      const result = this.db.deleteObservation(obsId);
      if (!result.deleted) return this.sendJson(res, 404, { error: 'Observation not found' });
      this.broadcastMessage({
        type: 'item_deleted',
        itemType: 'observation',
        id: obsId,
        sessionId: result.sessionId,
        timestamp: Date.now(),
      });
      return this.sendJson(res, 200, { ok: true, id: obsId, sessionId: result.sessionId });
    }
```

2. Right after `/api/work-view/refresh` (around line 897 in `src/worker/daemon.ts`), add Review Stack endpoints:

```typescript
    if (req.method === 'GET' && url.pathname === '/api/work-view/review-stack') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      return this.sendJson(res, 200, this.db.getReviewStackSnapshot(resolved));
    }

    if (req.method === 'POST' && url.pathname === '/api/work-view/review-stack/action') {
      const body = await this.parseBody(req);
      const validActions = new Set(['seen', 'skip', 'seen-group', 'bookmark', 'follow-up', 'set-follow-up', 'undo', 'undo-group']);
      if (!validActions.has(body.action)) {
        return this.sendJson(res, 400, { error: 'Invalid review-stack action' });
      }
      const project = typeof body.project === 'string' && body.project !== 'all'
        ? this.resolveFullProjectPath(body.project)
        : undefined;
      const result = this.db.applyReviewStackAction({ ...body, projectPath: project });
      this.broadcastMessage({ type: 'review_stack_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, result);
    }
```

- [ ] **Step 4: Run `npm test` to verify it passes**

Run: `npm test`
Expected: PASS — all phases + `✓ Review Stack, Session Detail, and Delete endpoints verified`.

- [ ] **Step 5: Commit**

```bash
git add src/worker/daemon.ts test/test-all-phases.ts
git commit -m "feat: expose Review Stack, Session Detail, and delete HTTP endpoints"
```

---

### Task 4: Shared UI visual polish (floating-pill scroll header, skeleton loading, InlineConfirm & Review Stack CSS)

**Files:**
- Modify: `src/web/shared/theme.css`
- Modify: `src/web/shared/format.ts`

**Interfaces:**
- Produces in `src/web/shared/format.ts`:
  - `formatTimestamp(epoch?: number | null, mode?: 'clock' | 'relative'): string`
- Produces CSS classes in `src/web/shared/theme.css`:
  - `.topbar.scrolled` (floating pill header on scroll)
  - `.skeleton`, `.skeleton-line`, `.skeleton-card` (calm static skeleton placeholders with optional reduced-motion-safe pulse)
  - `.inline-confirm`, `.btn.danger` (two-step inline delete confirmation)
  - `.stack-deck`, `.stack-card`, `.stack-toolbar`, `.stack-actions` (Review Stack deck styles)

- [ ] **Step 1: Add `formatTimestamp` to `src/web/shared/format.ts`**

Append after `formatRelativeAge` (around line 58 in `src/web/shared/format.ts`):

```typescript
export function formatTimestamp(epoch?: number | null, mode: 'clock' | 'relative' = 'clock'): string {
  if (!epoch) return '';
  return mode === 'relative' ? `${formatRelativeAge(epoch)} ago` : formatClockTime(epoch);
}
```

- [ ] **Step 2: Add floating-pill header, skeleton, inline-confirm, and Review Stack CSS to `src/web/shared/theme.css`**

Append before the `@media (prefers-reduced-motion: reduce)` block (or at end of `src/web/shared/theme.css`, keeping `prefers-reduced-motion` override intact):

```css
.topbar {
  transition: margin 0.2s ease, border-radius 0.2s ease, box-shadow 0.2s ease, max-width 0.2s ease;
}
.topbar.scrolled {
  max-width: 1320px;
  margin: 8px auto 0;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-lg);
  padding: 8px 18px;
}

.skeleton {
  background: var(--bg-elevated);
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
}
.skeleton-line {
  height: 14px;
  border-radius: 6px;
  background: var(--bg-elevated);
}
.skeleton-card {
  height: 132px;
  border-radius: 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  padding: 16px;
}

.btn.danger {
  background: var(--accent-red);
  border-color: var(--accent-red);
  color: #ffffff;
}
.btn.danger:hover { opacity: 0.9; }
.inline-confirm {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 6px;
  border-radius: 8px;
  background: var(--accent-red-soft);
  border: 1px solid color-mix(in srgb, var(--accent-red) 45%, transparent);
}
.inline-confirm-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-red);
  padding: 0 3px;
}

.stack-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.stack-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  padding: 22px;
  box-shadow: var(--shadow-sm);
}
.stack-excerpt {
  margin: 12px 0 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--bg-code);
  border-left: 3px solid var(--accent-primary);
  font-size: 13.5px;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
}
.stack-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--border-subtle);
}
```

- [ ] **Step 3: Build web bundles and verify zero build errors**

Run: `npm run build:web`
Expected: `[build-web] Built viewer and work-view bundles into web/`

- [ ] **Step 4: Commit**

```bash
git add src/web/shared/theme.css src/web/shared/format.ts web/theme.css web/viewer-bundle.js web/work-view-bundle.js
git commit -m "feat(ui): add floating-pill header, skeleton, inline-confirm, and Review Stack styles"
```

---

### Task 5: Review Stack module and `My Work` integration

**Files:**
- Create: `src/web/work-view/review-stack.ts`
- Modify: `src/web/work-view/main.ts`
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces in `src/web/work-view/review-stack.ts`:
  - `ReviewStackState`, `createInitialReviewStackState(): ReviewStackState`
  - `loadReviewStack(state: ReviewStackState, project: string): Promise<void>`
  - `renderReviewStackView(state: ReviewStackState): string`
  - `bindReviewStackEvents(state: ReviewStackState, project: string, rerender: () => void): void`
  - `buildReviewDeck(snapshot: ReviewStackSnapshotDto, focusFilter: string)` (pure helper, unit-tested)

- [ ] **Step 1: Write the failing unit test for `buildReviewDeck`**

Create `src/web/work-view/review-stack.ts` stub or import after step 3; first add test to `test/test-memory.ts`:

```typescript
  // Review Stack deck filtering helper (pending vs browse by focus)
  const { buildReviewDeck } = require('../src/web/work-view/review-stack');
  const deckSnap = {
    cards: [
      { id: 'c1', kind: 'summary', title: 'S1', excerpt: 'E1', projectPath: '/p', projectName: 'p', focus: 'Auth', sessionId: 's1', createdAt: 2 },
      { id: 'c2', kind: 'note', title: 'N1', excerpt: 'E2', projectPath: '/p', projectName: 'p', focus: 'UI', sessionId: 's2', createdAt: 1 },
    ],
    pendingCardIds: ['c2'],
    reviews: [],
    bookmarks: { c1: true },
    followUps: [],
  };
  const allDeck = buildReviewDeck(deckSnap, '');
  assert.strictEqual(allDeck.cards.length, 2);
  assert.strictEqual(allDeck.pending.length, 1);
  assert.strictEqual(allDeck.pending[0].id, 'c2');
  const authDeck = buildReviewDeck(deckSnap, 'Auth');
  assert.strictEqual(authDeck.cards.length, 1);
  assert.strictEqual(authDeck.pending.length, 0);
  console.log('✓ buildReviewDeck filters pending and browse cards by focus');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `Cannot find module '../src/web/work-view/review-stack'`.

- [ ] **Step 3: Create `src/web/work-view/review-stack.ts`**

```typescript
import { escapeHtml, formatClockTime, formatShortDate, showToast } from '../shared/format';

export interface ReviewStackCardDto {
  id: string;
  kind: 'summary' | 'note' | 'request';
  title: string;
  excerpt: string;
  projectPath: string;
  projectName: string;
  focus: string;
  focusId?: string | null;
  sessionId: string;
  createdAt: number;
  bullets?: string[];
  files?: string[];
}

export interface ReviewStackSnapshotDto {
  cards: ReviewStackCardDto[];
  pendingCardIds: string[];
  reviews: Array<{ id: string; card_id: string; focus: string; action: string; group_id?: string | null; created_at: number }>;
  bookmarks: Record<string, boolean>;
  followUps: Array<{ id: string; cardId: string; cardTitle: string; note: string; closed: boolean; createdAt: number }>;
}

export interface ReviewStackState {
  mode: 'work' | 'browse';
  focusFilter: string;
  browseIndex: number;
  loading: boolean;
  saving: boolean;
  snapshot: ReviewStackSnapshotDto | null;
  notice: string;
  lastUndo: { type: 'single'; eventId: string } | { type: 'group'; groupId: string } | null;
  showHistory: boolean;
  followUpOpen: boolean;
}

export function createInitialReviewStackState(): ReviewStackState {
  return {
    mode: 'work',
    focusFilter: '',
    browseIndex: 0,
    loading: false,
    saving: false,
    snapshot: null,
    notice: '',
    lastUndo: null,
    showHistory: false,
    followUpOpen: false,
  };
}

export function buildReviewDeck(snapshot: ReviewStackSnapshotDto, focusFilter: string): {
  areas: string[];
  cards: ReviewStackCardDto[];
  pending: ReviewStackCardDto[];
} {
  const areas = Array.from(new Set(snapshot.cards.map((c) => c.focus))).sort();
  const pendingSet = new Set(snapshot.pendingCardIds);
  const cards = focusFilter ? snapshot.cards.filter((c) => c.focus === focusFilter) : snapshot.cards;
  const pending = cards.filter((c) => pendingSet.has(c.id));
  return { areas, cards, pending };
}

export async function loadReviewStack(rs: ReviewStackState, project: string): Promise<void> {
  rs.loading = true;
  try {
    const q = project !== 'all' ? `?project=${encodeURIComponent(project)}` : '';
    rs.snapshot = await fetch(`/api/work-view/review-stack${q}`).then((r) => r.json());
  } catch {
    rs.snapshot = { cards: [], pendingCardIds: [], reviews: [], bookmarks: {}, followUps: [] };
  } finally {
    rs.loading = false;
  }
}

async function sendReviewAction(rs: ReviewStackState, project: string, payload: Record<string, unknown>): Promise<any> {
  rs.saving = true;
  try {
    const res = await fetch('/api/work-view/review-stack/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, project }),
    });
    const data = await res.json();
    if (data.snapshot) rs.snapshot = data.snapshot;
    return data;
  } finally {
    rs.saving = false;
  }
}

export function renderReviewStackView(rs: ReviewStackState): string {
  if (!rs.snapshot) {
    return `
      <div class="stack-toolbar">
        <div class="skeleton-line" style="width:200px;height:28px;"></div>
      </div>
      <div class="skeleton-card" style="height:260px;"></div>
    `;
  }

  const deck = buildReviewDeck(rs.snapshot, rs.focusFilter);
  const idx = deck.cards.length ? Math.max(0, Math.min(rs.browseIndex, deck.cards.length - 1)) : 0;
  const current = rs.mode === 'work' ? deck.pending[0] : deck.cards[idx];
  const bookmarked = current ? Boolean(rs.snapshot.bookmarks[current.id]) : false;
  const seenCount = rs.snapshot.reviews.filter((r) => r.action === 'seen').length;

  return `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <div>
        <h1 style="margin:0;font-size:22px;">Review Stack</h1>
        <p class="muted" style="margin:4px 0 0;">Review recent session summaries, notes, and work requests one card at a time. Shortcuts: <span class="mono">S</span> seen · <span class="mono">K</span> skip · <span class="mono">B</span> bookmark.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span class="badge green">${seenCount} seen</span>
        <button type="button" class="btn sm" id="rs-toggle-history">${rs.showHistory ? 'Hide history' : `History (${rs.snapshot.followUps.length} follow-ups)`}</button>
      </div>
    </div>

    <div class="stack-toolbar">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <div class="segmented" role="group" aria-label="Review mode">
          <button type="button" class="${rs.mode === 'work' ? 'active' : ''}" data-rs-mode="work">Review queue (${deck.pending.length})</button>
          <button type="button" class="${rs.mode === 'browse' ? 'active' : ''}" data-rs-mode="browse">Browse all (${deck.cards.length})</button>
        </div>
        <select id="rs-focus-select" class="select" aria-label="Filter by focus">
          <option value="" ${rs.focusFilter === '' ? 'selected' : ''}>All focus areas</option>
          ${deck.areas.map((a) => `<option value="${escapeHtml(a)}" ${rs.focusFilter === a ? 'selected' : ''}>${escapeHtml(a)}</option>`).join('')}
        </select>
      </div>
      ${rs.lastUndo ? `<button type="button" class="btn sm" id="rs-undo-btn">↶ Undo last</button>` : ''}
    </div>

    ${rs.notice ? `<div class="badge blue" style="margin-bottom:12px;">${escapeHtml(rs.notice)}</div>` : ''}

    ${!current ? `
      <div class="empty-box">
        <div style="font-size:15px;font-weight:600;color:var(--text-primary);margin-bottom:4px;">
          ${rs.mode === 'work' ? 'All caught up in this queue!' : 'No review cards yet.'}
        </div>
        <div>${rs.mode === 'work' ? 'Switch to Browse all to revisit older cards, or run new sessions.' : 'Summaries, saved notes, and requests will appear here.'}</div>
      </div>
    ` : `
      <article class="stack-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="badge ${current.kind === 'summary' ? 'amber' : current.kind === 'note' ? 'purple' : 'blue'}">${escapeHtml(current.kind.toUpperCase())}</span>
            <span class="badge">${escapeHtml(current.focus)}</span>
            <span class="muted mono" style="font-size:11.5px;">${escapeHtml(current.projectName)}</span>
          </div>
          <span class="mono muted" style="font-size:11.5px;">
            ${rs.mode === 'work' ? `${deck.pending.length} left` : `${idx + 1} / ${deck.cards.length}`} · ${escapeHtml(formatShortDate(current.createdAt))} ${escapeHtml(formatClockTime(current.createdAt))}
          </span>
        </div>

        <h2 style="margin:12px 0 6px;font-size:19px;">${escapeHtml(current.title)}</h2>
        ${current.excerpt ? `<blockquote class="stack-excerpt">${escapeHtml(current.excerpt)}</blockquote>` : ''}

        ${current.bullets?.length ? `
          <ul style="margin:12px 0 0;padding-left:18px;color:var(--text-secondary);font-size:13px;">
            ${current.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
          </ul>
        ` : ''}

        ${current.files?.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">
            ${current.files.map((f) => `<span class="badge mono">${escapeHtml(f)}</span>`).join('')}
          </div>
        ` : ''}

        ${rs.followUpOpen ? `
          <form id="rs-followup-form" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
            <input id="rs-followup-input" class="input" style="flex:1;min-width:220px;" placeholder="Add follow-up reminder for this card..." required />
            <button type="submit" class="btn primary sm">Save follow-up</button>
            <button type="button" class="btn ghost sm" id="rs-followup-cancel">Cancel</button>
          </form>
        ` : ''}

        <div class="stack-actions">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${rs.mode === 'work' ? `
              <button type="button" class="btn primary" id="rs-seen-btn" ${rs.saving ? 'disabled' : ''}>✓ Mark seen</button>
              <button type="button" class="btn" id="rs-skip-btn" ${rs.saving ? 'disabled' : ''}>Skip</button>
              <button type="button" class="btn ghost" id="rs-seen-group-btn" ${rs.saving ? 'disabled' : ''}>Mark all in “${escapeHtml(current.focus)}” seen</button>
            ` : `
              <button type="button" class="btn" id="rs-prev-btn" ${idx <= 0 ? 'disabled' : ''}>‹ Previous</button>
              <button type="button" class="btn" id="rs-next-btn" ${idx >= deck.cards.length - 1 ? 'disabled' : ''}>Next ›</button>
            `}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn sm ${bookmarked ? 'primary' : ''}" id="rs-bookmark-btn">${bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
            <button type="button" class="btn sm" id="rs-followup-toggle">+ Follow-up</button>
            <a class="btn sm ghost" href="/viewer#/sessions/${encodeURIComponent(current.sessionId)}">Open session →</a>
          </div>
        </div>
      </article>
    `}

    ${rs.showHistory ? `
      <section class="card" style="margin-top:18px;">
        <h3 class="sec-head">Follow-ups (${rs.snapshot.followUps.length}) & Bookmarks</h3>
        ${rs.snapshot.followUps.length === 0 ? `<div class="muted" style="font-size:13px;">No follow-ups recorded yet.</div>` : `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${rs.snapshot.followUps.map((f) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-subtle);">
                <div>
                  <div style="font-weight:600;font-size:13px;${f.closed ? 'text-decoration:line-through;opacity:0.65;' : ''}">${escapeHtml(f.note)}</div>
                  <div class="muted" style="font-size:11.5px;">${escapeHtml(f.cardTitle)} · ${escapeHtml(formatShortDate(f.createdAt))}</div>
                </div>
                <button type="button" class="btn sm" data-rs-fu-id="${escapeHtml(f.id)}" data-rs-fu-closed="${f.closed ? '0' : '1'}">${f.closed ? 'Reopen' : 'Done'}</button>
              </div>
            `).join('')}
          </div>
        `}
      </section>
    ` : ''}
  `;
}

export function bindReviewStackEvents(rs: ReviewStackState, project: string, rerender: () => void): void {
  document.querySelectorAll<HTMLButtonElement>('[data-rs-mode]').forEach((btn) => {
    btn.onclick = () => {
      rs.mode = (btn.dataset.rsMode as 'work' | 'browse') || 'work';
      rs.followUpOpen = false;
      rerender();
    };
  });

  const focusSel = document.getElementById('rs-focus-select') as HTMLSelectElement | null;
  if (focusSel) {
    focusSel.onchange = () => {
      rs.focusFilter = focusSel.value;
      rs.browseIndex = 0;
      rerender();
    };
  }

  const toggleHist = document.getElementById('rs-toggle-history');
  if (toggleHist) toggleHist.onclick = () => { rs.showHistory = !rs.showHistory; rerender(); };

  const deck = rs.snapshot ? buildReviewDeck(rs.snapshot, rs.focusFilter) : null;
  const idx = deck && deck.cards.length ? Math.max(0, Math.min(rs.browseIndex, deck.cards.length - 1)) : 0;
  const current = deck ? (rs.mode === 'work' ? deck.pending[0] : deck.cards[idx]) : undefined;

  const seenBtn = document.getElementById('rs-seen-btn');
  if (seenBtn && current) {
    seenBtn.onclick = async () => {
      const res = await sendReviewAction(rs, project, { action: 'seen', cardId: current.id });
      rs.lastUndo = res.eventId ? { type: 'single', eventId: res.eventId } : null;
      rs.notice = 'Marked as seen.';
      rs.followUpOpen = false;
      rerender();
    };
  }

  const skipBtn = document.getElementById('rs-skip-btn');
  if (skipBtn && current) {
    skipBtn.onclick = async () => {
      const res = await sendReviewAction(rs, project, { action: 'skip', cardId: current.id });
      rs.lastUndo = res.eventId ? { type: 'single', eventId: res.eventId } : null;
      rs.notice = 'Skipped for now.';
      rs.followUpOpen = false;
      rerender();
    };
  }

  const groupBtn = document.getElementById('rs-seen-group-btn');
  if (groupBtn && current) {
    groupBtn.onclick = async () => {
      const res = await sendReviewAction(rs, project, { action: 'seen-group', focus: current.focus });
      rs.lastUndo = res.eventId ? { type: 'group', groupId: res.eventId } : null;
      rs.notice = `Marked all pending cards in ${current.focus} seen.`;
      rerender();
    };
  }

  const undoBtn = document.getElementById('rs-undo-btn');
  if (undoBtn && rs.lastUndo) {
    undoBtn.onclick = async () => {
      const undo = rs.lastUndo!;
      if (undo.type === 'single') {
        await sendReviewAction(rs, project, { action: 'undo', eventId: undo.eventId });
      } else {
        await sendReviewAction(rs, project, { action: 'undo-group', groupId: undo.groupId });
      }
      rs.lastUndo = null;
      rs.notice = 'Returned to queue.';
      rerender();
    };
  }

  const bmBtn = document.getElementById('rs-bookmark-btn');
  if (bmBtn && current && rs.snapshot) {
    bmBtn.onclick = async () => {
      const next = !rs.snapshot!.bookmarks[current.id];
      await sendReviewAction(rs, project, { action: 'bookmark', cardId: current.id, saved: next });
      showToast(next ? 'Bookmarked card' : 'Bookmark removed');
      rerender();
    };
  }

  const fuToggle = document.getElementById('rs-followup-toggle');
  if (fuToggle) fuToggle.onclick = () => { rs.followUpOpen = !rs.followUpOpen; rerender(); };
  const fuCancel = document.getElementById('rs-followup-cancel');
  if (fuCancel) fuCancel.onclick = () => { rs.followUpOpen = false; rerender(); };
  const fuForm = document.getElementById('rs-followup-form') as HTMLFormElement | null;
  if (fuForm && current) {
    fuForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const input = document.getElementById('rs-followup-input') as HTMLInputElement | null;
      const note = input?.value.trim() || '';
      if (!note) return;
      await sendReviewAction(rs, project, { action: 'follow-up', cardId: current.id, note });
      rs.followUpOpen = false;
      rs.showHistory = true;
      showToast('Follow-up saved');
      rerender();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-rs-fu-id]').forEach((btn) => {
    btn.onclick = async () => {
      await sendReviewAction(rs, project, {
        action: 'set-follow-up',
        eventId: btn.dataset.rsFuId,
        closed: btn.dataset.rsFuClosed === '1',
      });
      rerender();
    };
  });

  const prevBtn = document.getElementById('rs-prev-btn');
  if (prevBtn) prevBtn.onclick = () => { rs.browseIndex = Math.max(0, rs.browseIndex - 1); rerender(); };
  const nextBtn = document.getElementById('rs-next-btn');
  if (nextBtn && deck) nextBtn.onclick = () => { rs.browseIndex = Math.min(deck.cards.length - 1, rs.browseIndex + 1); rerender(); };
}
```

- [ ] **Step 4: Wire Review Stack into `src/web/work-view/main.ts`**

In `src/web/work-view/main.ts`:
1. Import from `./review-stack`:
```typescript
import {
  bindReviewStackEvents,
  createInitialReviewStackState,
  loadReviewStack,
  renderReviewStackView,
} from './review-stack';
```
2. Extend `ViewName`:
```typescript
type ViewName = 'my-work' | 'review-stack' | 'suggested' | 'focus-overview' | 'focus-detail' | 'other' | 'rules' | 'past-focus';
```
3. Add `reviewStack: createInitialReviewStackState()` to `state`, add `'review-stack'` branch to `syncFromUrl()`, `setUrlView()`, `pageTitleForView()` (`case 'review-stack': return 'Review Stack';`), and `loadAll()` (calling `loadReviewStack(state.reviewStack, state.project)` in `Promise.all`).
4. In `renderSidebar()` under `Monitor`:
```typescript
      <div>
        <div class="nav-group-label">Monitor</div>
        ${navBtn('my-work', 'My Work', o.movingNow.length ? String(o.movingNow.length) : undefined)}
        ${navBtn('review-stack', 'Review Stack', state.reviewStack.snapshot?.pendingCardIds.length ? String(state.reviewStack.snapshot.pendingCardIds.length) : undefined)}
      </div>
```
5. In `renderMainContent()`:
```typescript
  if (state.view === 'review-stack') return renderReviewStackView(state.reviewStack);
```
6. In `bindEvents()`:
```typescript
  if (state.view === 'review-stack') {
    bindReviewStackEvents(state.reviewStack, state.project, render);
  }
```
7. In the SSE listener (`connectSse('/api/work-view/events', ...)`), include `'review_stack_updated'` alongside `'work_updated'`.
8. Add keyboard shortcuts (`S` seen, `K` skip, `B` bookmark) when `state.view === 'review-stack'` and focus is not inside `INPUT`/`TEXTAREA`/`SELECT`.

- [ ] **Step 5: Run tests and build**

Run: `npm run test:unit && npm run build:web`
Expected: PASS and clean bundle build.

- [ ] **Step 6: Commit**

```bash
git add src/web/work-view/review-stack.ts src/web/work-view/main.ts test/test-memory.ts web/work-view-bundle.js
git commit -m "feat(work-view): add v17 Review Stack deck page with keyboard navigation and undo"
```

---

### Task 6: `My Work` floating-pill scroll header & skeleton loading states

**Files:**
- Modify: `src/web/work-view/main.ts`

**Interfaces:**
- Uses `.topbar.scrolled` and `.skeleton` / `.skeleton-card` / `.skeleton-line` from `src/web/shared/theme.css` (added in Task 4).

- [ ] **Step 1: Add `loading` flag and scroll listener in `src/web/work-view/main.ts`**

1. Add `initialLoading: true` and `scrolled: false` to `state` in `src/web/work-view/main.ts`.
2. In `loadAll()`, set `state.initialLoading = false` in a `finally` block after the first fetch finishes.
3. In `renderTopbar()`, add `${state.scrolled ? 'scrolled' : ''}` to `<header class="topbar ...">`.
4. Add `renderWorkSkeleton(): string`:
```typescript
function renderWorkSkeleton(): string {
  return `
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:16px;">
      <div class="skeleton-line" style="width:220px;height:22px;"></div>
      <div class="grid-2">
        <div class="skeleton-card"></div>
        <div class="skeleton-card"></div>
      </div>
      <div class="skeleton-line" style="width:160px;height:16px;margin-top:8px;"></div>
      <div class="skeleton" style="height:54px;"></div>
      <div class="skeleton" style="height:54px;"></div>
    </div>
  `;
}
```
5. In `renderMainContent()`, return `renderWorkSkeleton()` when `state.initialLoading` is true.
6. Attach one passive `window.addEventListener('scroll', ...)` toggling `state.scrolled = window.scrollY > 24` and calling `document.querySelector('.topbar')?.classList.toggle('scrolled', state.scrolled)` directly (no full DOM re-render on scroll).

- [ ] **Step 2: Build and smoke-check bundle**

Run: `npm run build:web`
Expected: Clean build into `web/work-view-bundle.js`.

- [ ] **Step 3: Commit**

```bash
git add src/web/work-view/main.ts web/work-view-bundle.js
git commit -m "feat(work-view): add skeleton initial state and floating-pill scroll header"
```

---

### Task 7: Classic Viewer feed helpers (Prompt Folding, InlineConfirm delete, scroll-to-top)

**Files:**
- Create: `src/web/viewer/feed-helpers.ts`
- Test: `test/test-memory.ts`

**Interfaces:**
- Produces in `src/web/viewer/feed-helpers.ts`:
  - `foldTimelineEntries<T extends { entryKind: string; promptText?: string; sessionId?: string; uid: string }>(entries: T[]): Array<T | { entryKind: 'folded-prompt'; uid: string; promptText: string; items: T[] }>`
  - `renderInlineDeleteControl(targetId: string, kind: 'observation' | 'session', armedId: string | null, busyId: string | null): string`

- [ ] **Step 1: Write the failing test for `foldTimelineEntries`**

Append to `test/test-memory.ts`:

```typescript
  // foldTimelineEntries collapses 2+ consecutive identical prompts
  const { foldTimelineEntries } = require('../src/web/viewer/feed-helpers');
  const folded = foldTimelineEntries([
    { uid: 'p1', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'p2', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'p3', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'o1', entryKind: 'observation', promptText: undefined },
    { uid: 'p4', entryKind: 'prompt', promptText: 'continue' },
  ]);
  assert.strictEqual(folded.length, 3);
  assert.strictEqual(folded[0].entryKind, 'folded-prompt');
  assert.strictEqual(folded[0].items.length, 3);
  assert.strictEqual(folded[1].uid, 'o1');
  assert.strictEqual(folded[2].uid, 'p4');
  console.log('✓ foldTimelineEntries collapses consecutive duplicate prompts');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit`
Expected: FAIL — `Cannot find module '../src/web/viewer/feed-helpers'`.

- [ ] **Step 3: Create `src/web/viewer/feed-helpers.ts`**

```typescript
import { escapeHtml } from '../shared/format';

export interface FoldableEntry {
  uid: string;
  entryKind: string;
  promptText?: string;
}

export interface FoldedPromptGroup<T extends FoldableEntry> {
  entryKind: 'folded-prompt';
  uid: string;
  promptText: string;
  items: T[];
}

export function foldTimelineEntries<T extends FoldableEntry>(entries: T[]): Array<T | FoldedPromptGroup<T>> {
  const out: Array<T | FoldedPromptGroup<T>> = [];
  let i = 0;
  while (i < entries.length) {
    const cur = entries[i];
    if (cur.entryKind !== 'prompt') {
      out.push(cur);
      i++;
      continue;
    }
    const norm = (cur.promptText || '').trim();
    const run: T[] = [cur];
    let j = i + 1;
    while (j < entries.length && entries[j].entryKind === 'prompt' && (entries[j].promptText || '').trim() === norm) {
      run.push(entries[j]);
      j++;
    }
    if (run.length >= 2) {
      out.push({
        entryKind: 'folded-prompt',
        uid: `fold-${cur.uid}`,
        promptText: cur.promptText || '(empty prompt)',
        items: run,
      });
    } else {
      out.push(cur);
    }
    i = j;
  }
  return out;
}

export function renderInlineDeleteControl(
  targetId: string,
  kind: 'observation' | 'session',
  armedId: string | null,
  busyId: string | null
): string {
  const key = `${kind}:${targetId}`;
  if (busyId === key) {
    return `<span class="muted mono" style="font-size:11px;">Deleting…</span>`;
  }
  if (armedId === key) {
    return `
      <span class="inline-confirm" role="group" aria-label="Confirm delete">
        <span class="inline-confirm-label">Delete?</span>
        <button type="button" class="btn sm danger" data-del-confirm="${escapeHtml(targetId)}" data-del-kind="${kind}">Confirm</button>
        <button type="button" class="btn sm ghost" data-del-cancel>Cancel</button>
      </span>
    `;
  }
  return `<button type="button" class="btn sm ghost" data-del-arm="${escapeHtml(targetId)}" data-del-kind="${kind}" title="Delete ${kind}">🗑 Delete</button>`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:unit`
Expected: PASS — `✓ foldTimelineEntries collapses consecutive duplicate prompts`

- [ ] **Step 5: Commit**

```bash
git add src/web/viewer/feed-helpers.ts test/test-memory.ts
git commit -m "feat(viewer): add prompt folding and two-step inline delete helpers"
```

---

### Task 8: Classic Viewer `SessionDetailPage` (`#/sessions/:id`) and feed upgrades

**Files:**
- Create: `src/web/viewer/session-detail.ts`
- Modify: `src/web/viewer/main.ts`
- Modify: `src/web/viewer/index.html`

**Interfaces:**
- Consumes from `src/web/viewer/feed-helpers.ts`: `foldTimelineEntries`, `renderInlineDeleteControl`
- Produces in `src/web/viewer/session-detail.ts`:
  - `SessionDetailState`, `createInitialSessionDetailState(): SessionDetailState`
  - `loadSessionDetail(sd: SessionDetailState, sessionId: string): Promise<void>`
  - `renderSessionDetailPage(sd: SessionDetailState, opts: { timeMode: 'clock' | 'relative'; armedDeleteKey: string | null; busyDeleteKey: string | null; renderSummary: (s: any) => string; renderObservation: (o: any) => string }): string`
  - `bindSessionDetailEvents(sd: SessionDetailState, rerender: () => void, onBack: () => void): void`

- [ ] **Step 1: Create `src/web/viewer/session-detail.ts`**

```typescript
import { escapeHtml, formatClockTime, formatRelativeAge, formatShortDate } from '../shared/format';
import { foldTimelineEntries, renderInlineDeleteControl } from './feed-helpers';

export interface SessionDetailState {
  sessionId: string | null;
  loading: boolean;
  error: string | null;
  data: any | null;
  kindFilter: string;
  query: string;
  expandedFolds: Set<string>;
}

export function createInitialSessionDetailState(): SessionDetailState {
  return {
    sessionId: null,
    loading: false,
    error: null,
    data: null,
    kindFilter: 'all',
    query: '',
    expandedFolds: new Set<string>(),
  };
}

export async function loadSessionDetail(sd: SessionDetailState, sessionId: string): Promise<void> {
  sd.sessionId = sessionId;
  sd.loading = true;
  sd.error = null;
  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
    if (!res.ok) throw new Error(res.status === 404 ? 'Session not found' : `HTTP ${res.status}`);
    sd.data = await res.json();
  } catch (err: any) {
    sd.data = null;
    sd.error = err?.message || 'Failed to load session';
  } finally {
    sd.loading = false;
  }
}

export function renderSessionDetailPage(
  sd: SessionDetailState,
  opts: {
    armedDeleteKey: string | null;
    busyDeleteKey: string | null;
    renderSummary: (s: any) => string;
    renderObservation: (o: any) => string;
  }
): string {
  if (sd.loading) {
    return `
      <div style="margin-bottom:14px;"><button type="button" class="btn sm ghost" id="sd-back-btn">← Sessions</button></div>
      <div class="skeleton-card" style="height:180px;margin-bottom:14px;"></div>
      <div class="skeleton-card" style="height:120px;"></div>
    `;
  }
  if (sd.error || !sd.data) {
    return `
      <div style="margin-bottom:14px;"><button type="button" class="btn sm ghost" id="sd-back-btn">← Sessions</button></div>
      <div class="empty-box">${escapeHtml(sd.error || 'Session not found.')}</div>
    `;
  }

  const sess = sd.data.session;
  const summary = sd.data.summary;
  const obs: any[] = sd.data.observations || [];
  const q = sd.query.trim().toLowerCase();
  const filteredObs = obs.filter((o) => {
    if (sd.kindFilter !== 'all' && String(o.type || 'other').toLowerCase() !== sd.kindFilter) return false;
    if (!q) return true;
    const hay = `${o.title || ''} ${o.narrative || ''} ${o.subtitle || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const timelineItems = filteredObs.map((o) => ({ ...o, entryKind: 'observation', uid: `sd-obs-${o.raw_id || o.id}` }));
  const folded = foldTimelineEntries(timelineItems);
  const kinds = ['all', 'discovery', 'change', 'feature', 'decision', 'bugfix'];

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <button type="button" class="btn sm ghost" id="sd-back-btn">← All Sessions</button>
      <div style="display:flex;align-items:center;gap:8px;">
        <span class="badge ${sess.status === 'active' ? 'blue' : 'green'}">${escapeHtml(String(sess.status || '').toUpperCase())}</span>
        ${renderInlineDeleteControl(sess.id, 'session', opts.armedDeleteKey, opts.busyDeleteKey)}
      </div>
    </div>

    <div style="margin-bottom:16px;">
      <h1 style="margin:0;font-size:22px;">${escapeHtml(sess.title || 'Session Detail')}</h1>
      <div class="muted mono" style="font-size:12px;margin-top:4px;">
        ${escapeHtml(sess.project || '')} · Started ${escapeHtml(formatShortDate(sess.created_at))} ${escapeHtml(formatClockTime(sess.created_at))} (${escapeHtml(formatRelativeAge(sess.created_at))} ago) · ${obs.length} observations
      </div>
    </div>

    ${sess.summary ? `<div style="margin-bottom:18px;">${opts.renderSummary(summary)}</div>` : ''}

    <div class="chip-row">
      ${kinds.map((k) => `
        <button type="button" class="pill-btn ${sd.kindFilter === k ? 'active' : ''}" data-sd-kind="${k}">
          ${sd.kindFilter === k ? '✓ ' : ''}${k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)}
        </button>
      `).join('')}
    </div>

    <div class="search-row">
      <div class="search-wrap">
        <span class="search-icon">🔍</span>
        <input id="sd-search-input" class="input" type="search" value="${escapeHtml(sd.query)}" placeholder="Filter observations in this session..." />
      </div>
      <span class="mono muted" style="font-size:12px;margin-left:auto;">${filteredObs.length} of ${obs.length}</span>
    </div>

    ${folded.length === 0 ? `<div class="empty-box">No observations match this filter in this session.</div>` : `
      <div class="timeline-list">
        ${folded.map((item) => item.entryKind === 'folded-prompt' ? '' : opts.renderObservation(item)).join('')}
      </div>
    `}
  `;
}

export function bindSessionDetailEvents(
  sd: SessionDetailState,
  rerender: () => void,
  onBack: () => void
): void {
  const backBtn = document.getElementById('sd-back-btn');
  if (backBtn) backBtn.onclick = onBack;

  document.querySelectorAll<HTMLButtonElement>('[data-sd-kind]').forEach((btn) => {
    btn.onclick = () => {
      sd.kindFilter = btn.dataset.sdKind || 'all';
      rerender();
    };
  });

  const search = document.getElementById('sd-search-input') as HTMLInputElement | null;
  if (search) {
    search.oninput = () => {
      sd.query = search.value;
      rerender();
      const el = document.getElementById('sd-search-input') as HTMLInputElement | null;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    };
  }
}
```

- [ ] **Step 2: Integrate `SessionDetailPage`, Prompt Folding, Inline Delete, Time Toggle, and Scroll-to-Top in `src/web/viewer/main.ts` and `src/web/viewer/index.html`**

In `src/web/viewer/index.html`, add styles before `</style>`:
```css
    .fold-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 9px 14px; border-radius: 10px; background: var(--bg-elevated);
      border: 1px dashed var(--border-strong); font-size: 12.5px; color: var(--text-secondary);
    }
    .scroll-top-btn {
      position: fixed; right: 20px; bottom: 20px; z-index: 45; display: none;
    }
    .scroll-top-btn.visible { display: inline-flex; }
```

In `src/web/viewer/main.ts`:
1. Import `formatTimestamp` from `../shared/format`, `foldTimelineEntries, renderInlineDeleteControl` from `./feed-helpers`, and `createInitialSessionDetailState, loadSessionDetail, renderSessionDetailPage, bindSessionDetailEvents` from `./session-detail`.
2. Extend `Mode = 'timeline' | 'sessions' | 'session'`, parse `location.hash` (`#/sessions/:id` -> `mode = 'session'`, load detail via `loadSessionDetail`), listen to `hashchange`.
3. Add `timeMode: 'clock' | 'relative'`, `armedDeleteKey: null as string | null`, `busyDeleteKey: null as string | null`, `expandedFolds: new Set<string>()`, `sessionDetail: createInitialSessionDetailState()`, `initialLoading: true`.
4. Add a `Clock | Relative` toggle pill in `renderTopbar()` (`id="time-mode-btn"`), and replace `formatClockTime(e.createdAt)` in card headers with `formatTimestamp(e.createdAt, state.timeMode)`.
5. In `renderObservationCard` and `renderSessionsBody`:
   - Add `renderInlineDeleteControl(e.rawId || String(e.numericId), 'observation', ...)` in observation footer.
   - Make session card title & summary `Session #...` badge clickable links to `#/sessions/${encodeURIComponent(s.id)}`, and add `renderInlineDeleteControl(s.id, 'session', ...)` to session cards.
6. In `renderTimelineBody()`:
   - Pass `bucket.items` through `foldTimelineEntries(bucket.items)` and render `'folded-prompt'` entries with an expandable `.fold-row` (`"${group.items.length}× in a row: ${preview}"`).
7. Render a floating `↑ Top` button (`class="btn scroll-top-btn"`) that appears when `window.scrollY > 420`.
8. Bind `[data-del-arm]`, `[data-del-cancel]`, `[data-del-confirm]` clicks to call `DELETE /api/observations/:id` or `DELETE /api/sessions/:id?force=true`, remove deleted rows from `state.entries` / `state.sessions`, and handle SSE `{ type: 'item_deleted' }`.

- [ ] **Step 3: Build web bundles and verify compilation**

Run: `npm run build:web`
Expected: `[build-web] Built viewer and work-view bundles into web/`

- [ ] **Step 4: Commit**

```bash
git add src/web/viewer/session-detail.ts src/web/viewer/main.ts src/web/viewer/index.html web/viewer.html web/viewer-bundle.js
git commit -m "feat(viewer): add Session Detail page, prompt folding, inline delete, and time toggle"
```

---

### Task 9: Full build, automated verification, and live daemon smoke check

**Files:**
- No code changes (verification gate only)

- [ ] **Step 1: Run full TypeScript + Web + MCP-App build**

Run: `npm run build`
Expected: Clean `tsc`, `build-mcp-app`, and `build-web` with exit code 0.

- [ ] **Step 2: Run all automated test suites**

Run: `npm run test:unit && npm run test:architecture && npm test`
Expected: All three suites pass with exit code 0.

- [ ] **Step 3: Restart daemon or verify live endpoints**

If the local daemon is running on `127.0.0.1:37788`, verify `GET http://127.0.0.1:37788/api/work-view/review-stack` and `GET http://127.0.0.1:37788/viewer` serve the updated bundles cleanly (restart `node E:/AntigravityMem/dist/worker/daemon.js` if an older PID is still serving pre-build code).
