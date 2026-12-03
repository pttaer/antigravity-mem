import { ICONS, escapeHtml, formatRelativeAge, formatShortDate, formatTimestamp } from '../shared/format';
import { foldTimelineEntries, renderInlineDeleteControl } from './feed-helpers';

export interface SessionDetailState {
  sessionId: string | null;
  loading: boolean;
  error: string | null;
  data: any | null;
  checkpoints: any[];
  checkpointIndex: number | null;
  kindFilter: string;
  query: string;
}

export function createInitialSessionDetailState(): SessionDetailState {
  return {
    sessionId: null,
    loading: false,
    error: null,
    data: null,
    checkpoints: [],
    checkpointIndex: null,
    kindFilter: 'all',
    query: '',
  };
}

export async function loadSessionDetail(sd: SessionDetailState, sessionId: string): Promise<void> {
  sd.sessionId = sessionId;
  sd.loading = true;
  sd.error = null;
  try {
    const [detailRes, chkptRes] = await Promise.all([
      fetch(`/api/sessions/${encodeURIComponent(sessionId)}`),
      fetch(`/api/sessions/${encodeURIComponent(sessionId)}/checkpoints`).catch(() => null),
    ]);
    if (!detailRes.ok) throw new Error(detailRes.status === 404 ? 'Session not found' : `HTTP ${detailRes.status}`);
    sd.data = await detailRes.json();
    const chkptJson = chkptRes && chkptRes.ok ? await chkptRes.json().catch(() => null) : null;
    sd.checkpoints = Array.isArray(chkptJson?.checkpoints) ? chkptJson.checkpoints : (sd.data?.checkpoints || []);
    sd.checkpointIndex = sd.checkpoints.length > 0 ? sd.checkpoints.length - 1 : null;
  } catch (err: any) {
    sd.data = null;
    sd.checkpoints = [];
    sd.checkpointIndex = null;
    sd.error = err?.message || 'Failed to load session';
  } finally {
    sd.loading = false;
  }
}

export function renderSessionDetailPage(
  sd: SessionDetailState,
  opts: {
    timeMode: 'clock' | 'relative';
    armedDeleteKey: string | null;
    busyDeleteKey: string | null;
    renderSummary: (s: any) => string;
    renderObservation: (o: any) => string;
  }
): string {
  if (sd.loading) {
    return `
      <div style="margin-bottom:0.875rem;"><button type="button" class="btn sm ghost" id="sd-back-btn">← Sessions</button></div>
      <div class="skeleton-card" style="height:11.25rem;margin-bottom:0.875rem;"></div>
      <div class="skeleton-card" style="height:7.5rem;"></div>
    `;
  }
  if (sd.error || !sd.data) {
    return `
      <div style="margin-bottom:0.875rem;"><button type="button" class="btn sm ghost" id="sd-back-btn">← Sessions</button></div>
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

  const timelineItems = filteredObs.map((o) => ({
    ...o,
    entryKind: 'observation',
    uid: `sd-obs-${o.raw_id || o.id}`,
    filterKind: String(o.type || 'other').toLowerCase(),
    createdAt: Number(o.created_at_epoch || Date.now()),
    numericId: o.id,
    rawId: o.raw_id,
    filesRead: parseArr(o.files_read),
    filesModified: parseArr(o.files_modified),
    facts: parseArr(o.facts),
    concepts: parseArr(o.concepts),
  }));
  const folded = foldTimelineEntries(timelineItems);
  const kinds = ['all', 'discovery', 'change', 'feature', 'decision', 'bugfix'];

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.875rem;">
      <button type="button" class="btn sm ghost" id="sd-back-btn">← All Sessions</button>
      <div style="display:flex;align-items:center;gap:0.5rem;">
        <span class="badge ${sess.status === 'active' ? 'blue' : 'green'}">${escapeHtml(String(sess.status || '').toUpperCase())}</span>
        ${renderInlineDeleteControl(sess.id, 'session', opts.armedDeleteKey, opts.busyDeleteKey)}
      </div>
    </div>

    <div style="margin-bottom:1rem;">
      <h1 style="margin:0;font-size:1.375rem;">${escapeHtml(sess.title || 'Session Detail')}</h1>
      <div class="muted mono" style="font-size:0.75rem;margin-top:0.25rem;">
        ${escapeHtml(sess.project || '')} · Started ${escapeHtml(formatShortDate(sess.created_at))} ${escapeHtml(formatTimestamp(sess.created_at, opts.timeMode))} (${escapeHtml(formatRelativeAge(sess.created_at))} ago) · ${obs.length} observations
      </div>
    </div>

    ${(sess.summary || summary?.completed) ? `<div class="inset-group" style="margin-bottom:1.125rem;">${opts.renderSummary({
      uid: `sum-${sess.id}`,
      entryKind: 'summary',
      filterKind: 'summary',
      title: summary?.request || sess.title || 'Session Summary',
      project: sess.project || 'AntigravityMem',
      createdAt: Number(summary?.created_at_epoch || sess.created_at),
      numericId: summary?.id,
      sessionId: sess.id,
      investigated: summary?.investigated || '',
      learned: summary?.learned || '',
      completed: summary?.completed || '',
      nextSteps: summary?.next_steps || '',
      notes: summary?.notes || '',
    })}</div>` : ''}

    ${sd.checkpoints.length > 0 ? (() => {
      const idx = Math.max(0, Math.min(sd.checkpointIndex ?? sd.checkpoints.length - 1, sd.checkpoints.length - 1));
      const active = sd.checkpoints[idx];
      let structured: any = null;
      if (active?.summary_json) {
        try { structured = JSON.parse(active.summary_json); } catch { }
      }
      return `
        <section class="card" style="margin-bottom:1.125rem;" aria-label="Turn progression">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;flex-wrap:wrap;margin-bottom:0.625rem;">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <strong style="font-size:0.8438rem;">Turn Progression</strong>
              <span class="badge blue">Turn ${Number(active.prompt_number || idx + 1)} / ${sd.checkpoints.length}</span>
              <span class="badge">${escapeHtml(active.reason || 'turn')}</span>
            </div>
            <div style="display:flex;align-items:center;gap:0.375rem;">
              <button type="button" class="btn sm" id="sd-chk-prev" ${idx <= 0 ? 'disabled' : ''}>‹ Prev</button>
              <button type="button" class="btn sm" id="sd-chk-next" ${idx >= sd.checkpoints.length - 1 ? 'disabled' : ''}>Next ›</button>
            </div>
          </div>
          ${sd.checkpoints.length > 1 ? `
            <input id="sd-chk-range" type="range" min="0" max="${sd.checkpoints.length - 1}" value="${idx}" style="width:100%;margin-bottom:0.625rem;accent-color:var(--accent-primary);" aria-label="Scrub summary checkpoints" />
          ` : ''}
          <div class="mono muted" style="font-size:0.7188rem;margin-bottom:0.375rem;">
            ${escapeHtml(formatShortDate(active.created_at))} ${escapeHtml(formatTimestamp(active.created_at, opts.timeMode))}
            ${active.prompt_chars ? ` · ${Number(active.prompt_chars).toLocaleString()} chars` : ''}
          </div>
          <div class="mem-body">${escapeHtml(active.summary || '')}</div>
          ${structured?.filesChanged?.length ? `
            <div class="file-chips" style="margin-top:0.5rem;">
              ${structured.filesChanged.slice(0, 8).map((f: string) => `<span class="file-chip">${escapeHtml(f)}</span>`).join('')}
            </div>
          ` : ''}
        </section>
      `;
    })() : ''}

    <div class="chip-row">
      ${kinds.map((k) => `
        <button type="button" class="pill-btn ${sd.kindFilter === k ? 'active' : ''}" data-sd-kind="${k}">
          ${sd.kindFilter === k ? '✓ ' : ''}${k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)}
        </button>
      `).join('')}
    </div>

    <div class="search-row">
      <div class="search-wrap">
        <span class="search-icon">${ICONS.search}</span>
        <input id="sd-search-input" class="input" type="search" aria-label="Filter observations in this session" value="${escapeHtml(sd.query)}" placeholder="Filter observations in this session..." />
      </div>
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${filteredObs.length} of ${obs.length}</span>
    </div>

    ${folded.length === 0 ? `<div class="empty-box">No observations match this filter in this session.</div>` : `
      <div class="inset-group">
        ${folded.map((item) => item.entryKind === 'folded-prompt' ? '' : opts.renderObservation(item)).join('')}
      </div>
    `}
  `;
}

function parseArr(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch { }
  }
  return [];
}

export function bindSessionDetailEvents(
  sd: SessionDetailState,
  rerender: () => void,
  onBack: () => void
): void {
  const backBtn = document.getElementById('sd-back-btn');
  if (backBtn) backBtn.onclick = onBack;

  const chkPrev = document.getElementById('sd-chk-prev');
  if (chkPrev) chkPrev.onclick = () => { sd.checkpointIndex = Math.max(0, (sd.checkpointIndex ?? 0) - 1); rerender(); };
  const chkNext = document.getElementById('sd-chk-next');
  if (chkNext) chkNext.onclick = () => { sd.checkpointIndex = Math.min(sd.checkpoints.length - 1, (sd.checkpointIndex ?? 0) + 1); rerender(); };
  const chkRange = document.getElementById('sd-chk-range') as HTMLInputElement | null;
  if (chkRange) chkRange.oninput = () => { sd.checkpointIndex = Number(chkRange.value); rerender(); };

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
