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

export async function sendReviewAction(rs: ReviewStackState, project: string, payload: Record<string, unknown>): Promise<any> {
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
        <div class="skeleton-line" style="width:12.5rem;height:1.75rem;"></div>
      </div>
      <div class="skeleton-card" style="height:16.25rem;"></div>
    `;
  }

  const deck = buildReviewDeck(rs.snapshot, rs.focusFilter);
  const idx = deck.cards.length ? Math.max(0, Math.min(rs.browseIndex, deck.cards.length - 1)) : 0;
  const current = rs.mode === 'work' ? deck.pending[0] : deck.cards[idx];
  const bookmarked = current ? Boolean(rs.snapshot.bookmarks[current.id]) : false;
  const seenCount = rs.snapshot.reviews.filter((r) => r.action === 'seen').length;

  return `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.875rem;">
      <div>
        <h1 style="margin:0;font-size:1.375rem;">Review Stack</h1>
        <p class="muted" style="margin:0.25rem 0 0;">Review recent session summaries, notes, and work requests one card at a time. Shortcuts: <span class="mono">S</span> seen · <span class="mono">K</span> skip · <span class="mono">B</span> bookmark.</p>
      </div>
      <div style="display:flex;gap:0.5rem;align-items:center;">
        <span class="badge green">${seenCount} seen</span>
        <button type="button" class="btn sm" id="rs-toggle-history">${rs.showHistory ? 'Hide history' : `History (${rs.snapshot.followUps.length} follow-ups)`}</button>
      </div>
    </div>

    <div class="stack-toolbar">
      <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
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

    ${rs.notice ? `<div class="badge blue" style="margin-bottom:0.75rem;">${escapeHtml(rs.notice)}</div>` : ''}

    ${!current ? `
      <div class="empty-box">
        <div style="font-size:0.9375rem;font-weight:600;color:var(--text-primary);margin-bottom:0.25rem;">
          ${rs.mode === 'work' ? 'All caught up in this queue!' : 'No review cards yet.'}
        </div>
        <div>${rs.mode === 'work' ? 'Switch to Browse all to revisit older cards, or run new sessions.' : 'Summaries, saved notes, and requests will appear here.'}</div>
      </div>
    ` : `
      <article class="stack-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:0.375rem;flex-wrap:wrap;">
            <span class="badge ${current.kind === 'summary' ? 'amber' : current.kind === 'note' ? 'purple' : 'blue'}">${escapeHtml(current.kind[0].toUpperCase() + current.kind.slice(1))}</span>
            <span class="badge">${escapeHtml(current.focus)}</span>
            <span class="muted mono" style="font-size:0.7188rem;">${escapeHtml(current.projectName)}</span>
          </div>
          <span class="mono muted" style="font-size:0.7188rem;">
            ${rs.mode === 'work' ? `${deck.pending.length} left` : `${idx + 1} / ${deck.cards.length}`} · ${escapeHtml(formatShortDate(current.createdAt))} ${escapeHtml(formatClockTime(current.createdAt))}
          </span>
        </div>

        <h2 style="margin:0.75rem 0 0.375rem;font-size:1.125rem;">${escapeHtml(current.title)}</h2>
        ${current.excerpt ? `<blockquote class="stack-excerpt">${escapeHtml(current.excerpt)}</blockquote>` : ''}

        ${current.bullets?.length ? `
          <ul style="margin:0.75rem 0 0;padding-left:1.125rem;color:var(--text-secondary);font-size:0.8125rem;">
            ${current.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
          </ul>
        ` : ''}

        ${current.files?.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:0.375rem;margin-top:0.75rem;">
            ${current.files.map((f) => `<span class="badge mono">${escapeHtml(f)}</span>`).join('')}
          </div>
        ` : ''}

        ${rs.followUpOpen ? `
          <form id="rs-followup-form" style="margin-top:0.875rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
            <input id="rs-followup-input" class="input" aria-label="Follow-up reminder" style="flex:1;min-width:13.75rem;" placeholder="Add follow-up reminder for this card..." required />
            <button type="submit" class="btn primary sm">Save follow-up</button>
            <button type="button" class="btn ghost sm" id="rs-followup-cancel">Cancel</button>
          </form>
        ` : ''}

        <div class="stack-actions">
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            ${rs.mode === 'work' ? `
              <button type="button" class="btn primary" id="rs-seen-btn" ${rs.saving ? 'disabled' : ''}>✓ Mark seen</button>
              <button type="button" class="btn" id="rs-skip-btn" ${rs.saving ? 'disabled' : ''}>Skip</button>
              <button type="button" class="btn ghost" id="rs-seen-group-btn" ${rs.saving ? 'disabled' : ''}>Mark all in “${escapeHtml(current.focus)}” seen</button>
            ` : `
              <button type="button" class="btn" id="rs-prev-btn" ${idx <= 0 ? 'disabled' : ''}>‹ Previous</button>
              <button type="button" class="btn" id="rs-next-btn" ${idx >= deck.cards.length - 1 ? 'disabled' : ''}>Next ›</button>
            `}
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn sm ${bookmarked ? 'primary' : ''}" id="rs-bookmark-btn">${bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
            <button type="button" class="btn sm" id="rs-followup-toggle">+ Follow-up</button>
            <a class="btn sm ghost" href="/viewer#/sessions/${encodeURIComponent(current.sessionId)}">Open session →</a>
          </div>
        </div>
      </article>
    `}

    ${rs.showHistory ? `
      <section class="card" style="margin-top:1.125rem;">
        <h3 class="sec-head">Follow-ups (${rs.snapshot.followUps.length}) &amp; Bookmarks</h3>
        ${rs.snapshot.followUps.length === 0 ? `<div class="muted" style="font-size:0.8125rem;">No follow-ups recorded yet.</div>` : `
          <div style="display:flex;flex-direction:column;gap:0.5rem;">
            ${rs.snapshot.followUps.map((f) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;padding:0.5rem 0;border-bottom:1px solid var(--border-subtle);">
                <div>
                  <div style="font-weight:600;font-size:0.8125rem;${f.closed ? 'text-decoration:line-through;opacity:0.65;' : ''}">${escapeHtml(f.note)}</div>
                  <div class="muted" style="font-size:0.7188rem;">${escapeHtml(f.cardTitle)} · ${escapeHtml(formatShortDate(f.createdAt))}</div>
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
