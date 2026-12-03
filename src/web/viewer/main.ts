import {
  ICONS,
  LOGO_SVG,
  basename,
  copyToClipboard,
  escapeHtml,
  formatClockTime,
  formatDayHeader,
  formatDayKey,
  formatShortDate,
  formatTimestamp,
  showToast,
} from '../shared/format';
import { ThemeChoice, applyThemeChoice, getThemeChoice, initTheme } from '../shared/theme';
import { connectSse } from '../shared/sse';
import { mountConsoleDrawer } from '../shared/console-drawer';
import { foldTimelineEntries, isRawStepObservation, renderInlineDeleteControl } from './feed-helpers';
import {
  bindSessionDetailEvents,
  createInitialSessionDetailState,
  loadSessionDetail,
  renderSessionDetailPage,
} from './session-detail';

type Mode = 'timeline' | 'sessions' | 'session';

interface TimelineEntry {
  uid: string;
  entryKind: 'observation' | 'summary' | 'prompt';
  filterKind: string;
  title: string;
  project: string;
  createdAt: number;
  numericId?: number;
  rawId?: string;
  // observation
  narrative?: string;
  facts?: string[];
  filesRead?: string[];
  filesModified?: string[];
  concepts?: string[];
  subtitle?: string;
  // summary
  investigated?: string;
  learned?: string;
  completed?: string;
  nextSteps?: string;
  notes?: string;
  sessionId?: string;
  // prompt
  promptText?: string;
}

interface HybridHit {
  id: string;
  type: 'session' | 'note' | 'observation';
  title: string;
  snippet: string;
  date: number;
  score: number;
}

interface SessionItem {
  id: string;
  short_id: string;
  title: string;
  user_prompt: string;
  summary: string;
  project: string;
  status: string;
  memory_count: number;
  total_observations: number;
  notes_count: number;
  tokens_saved: number;
  created_at_epoch: number;
}

const FILTER_CHIPS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'prompt', label: 'Prompt' },
  { key: 'summary', label: 'Summary' },
  { key: 'discovery', label: 'Discovery' },
  { key: 'change', label: 'Change' },
  { key: 'feature', label: 'Feature' },
  { key: 'decision', label: 'Decision' },
  { key: 'bugfix', label: 'Bugfix' },
  { key: 'security_note', label: 'Security Note' },
  { key: 'other', label: 'Other' },
];

const state = {
  mode: 'timeline' as Mode,
  project: 'all',
  projects: [] as string[],
  kindFilter: 'all',
  showRawSteps: false,
  searchQuery: '',
  hybridResults: null as HybridHit[] | null,
  hybridMode: '' as string,
  entries: [] as TimelineEntry[],
  counts: {} as Record<string, number>,
  sessions: [] as SessionItem[],
  sessionsHasMore: false,
  timelineOffset: 0,
  timelineHasMore: false,
  isProcessing: false,
  queueDepth: 0,
  sseConnected: false,
  expandedNarratives: new Set<string>(),
  obsViewMode: new Map<string, 'narrative' | 'facts'>(),
  expandedSummarySections: new Map<string, Set<string>>(),
  expandedSessions: new Set<string>(),
  expandedFolds: new Set<string>(),
  timeMode: 'clock' as 'clock' | 'relative',
  armedDeleteKey: null as string | null,
  busyDeleteKey: null as string | null,
  scrolled: false,
  initialLoading: true,
  sessionDetail: createInitialSessionDetailState(),
  openMenuUid: null as string | null,
  moreMenuOpen: false,
  settingsOpen: false,
  welcomeOpen: false,
  settings: {
    recentLimit: 5,
    summaryBudgetChars: 20000,
    injectApprovedRules: true,
    autoFilterNoise: true,
    model: '',
    port: 37788,
    stopDebounceMs: 300000,
  },
  contextPreview: 'Loading context preview...',
  stats: null as any,
};

const appEl = document.getElementById('app') as HTMLElement;
initTheme();
mountConsoleDrawer(document.body);

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch { }
  }
  return [];
}

function mapObservation(o: any): TimelineEntry {
  const kind = String(o.type || 'other').toLowerCase();
  const known = new Set(['discovery', 'change', 'feature', 'decision', 'bugfix']);
  return {
    uid: `obs-${o.raw_id || o.id}-${o.created_at_epoch}`,
    entryKind: 'observation',
    filterKind: known.has(kind) ? kind : 'other',
    title: o.title || o.subtitle || 'Observation',
    project: o.project || 'AntigravityMem',
    createdAt: Number(o.created_at_epoch || Date.now()),
    numericId: o.id,
    rawId: o.raw_id,
    subtitle: o.subtitle,
    narrative: o.narrative || '',
    facts: parseJsonArray(o.facts),
    filesRead: parseJsonArray(o.files_read),
    filesModified: parseJsonArray(o.files_modified),
    concepts: parseJsonArray(o.concepts),
  };
}

function mapSummary(s: any): TimelineEntry {
  return {
    uid: `sum-${s.session_id || s.id}`,
    entryKind: 'summary',
    filterKind: 'summary',
    title: s.request || 'Session Summary',
    project: s.project || 'AntigravityMem',
    createdAt: Number(s.created_at_epoch || Date.now()),
    numericId: s.id,
    sessionId: s.session_id,
    investigated: s.investigated || '',
    learned: s.learned || '',
    completed: s.completed || '',
    nextSteps: s.next_steps || '',
    notes: s.notes || '',
  };
}

function mapPrompt(p: any): TimelineEntry {
  return {
    uid: `prm-${p.content_session_id || p.id}`,
    entryKind: 'prompt',
    filterKind: 'prompt',
    title: 'User Prompt',
    project: p.project || 'AntigravityMem',
    createdAt: Number(p.created_at_epoch || Date.now()),
    numericId: p.id,
    sessionId: p.content_session_id,
    promptText: p.prompt_text || '',
  };
}

async function loadInitial(): Promise<void> {
  const projParam = state.project !== 'all' ? `&project=${encodeURIComponent(state.project)}` : '';
  try {
    const [projRes, countsRes, obsRes, sumRes, prmRes, statsRes] = await Promise.all([
      fetch('/api/projects').then((r) => r.json()).catch(() => ({ projects: [] })),
      fetch(`/api/timeline/counts?${projParam.replace(/^&/, '')}`).then((r) => r.json()).catch(() => ({ counts: {} })),
      fetch(`/api/observations?offset=${state.timelineOffset}&limit=50${projParam}`).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch(`/api/summaries?offset=${state.timelineOffset}&limit=50${projParam}`).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch(`/api/prompts?offset=${state.timelineOffset}&limit=50${projParam}`).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch('/api/stats').then((r) => r.json()).catch(() => null),
    ]);

    if (Array.isArray(projRes.projects)) state.projects = projRes.projects;
    if (countsRes.counts) state.counts = countsRes.counts;
    if (statsRes) state.stats = statsRes;

    const merged = [
      ...(obsRes.items || []).map(mapObservation),
      ...(sumRes.items || []).map(mapSummary),
      ...(prmRes.items || []).map(mapPrompt),
    ];
    if (state.timelineOffset === 0) {
      state.entries = merged;
    } else {
      const existing = new Set(state.entries.map((e) => e.uid));
      for (const item of merged) {
        if (!existing.has(item.uid)) state.entries.push(item);
      }
    }
    state.entries.sort((a, b) => b.createdAt - a.createdAt);
    state.timelineHasMore = Boolean(obsRes.hasMore || sumRes.hasMore || prmRes.hasMore);
  } finally {
    state.initialLoading = false;
  }
  render();
}

async function loadSessions(): Promise<void> {
  const projParam = state.project !== 'all' ? `&project=${encodeURIComponent(state.project)}` : '';
  const qParam = state.searchQuery ? `&q=${encodeURIComponent(state.searchQuery)}` : '';
  const data = await fetch(`/api/sessions?offset=0&limit=100${projParam}${qParam}`).then((r) => r.json()).catch(() => ({ items: [] }));
  state.sessions = data.items || [];
  state.sessionsHasMore = Boolean(data.hasMore);
  render();
}

async function runHybridSearch(): Promise<void> {
  const q = state.searchQuery.trim();
  if (!q) {
    state.hybridResults = null;
    render();
    return;
  }
  const projParam = state.project !== 'all' ? `&project=${encodeURIComponent(state.project)}` : '';
  const data = await fetch(`/api/search/hybrid?q=${encodeURIComponent(q)}&limit=30${projParam}`)
    .then((r) => r.json())
    .catch(() => ({ items: [], mode: 'error' }));
  state.hybridResults = data.items || [];
  state.hybridMode = data.mode || 'fts5';
  render();
}

async function openSettingsModal(): Promise<void> {
  state.settingsOpen = true;
  render();
  const proj = state.project !== 'all' ? state.project : (state.projects[0] || '');
  const [settingsData, previewText] = await Promise.all([
    fetch('/api/settings').then((r) => r.json()).catch(() => state.settings),
    fetch(`/api/context/preview?project=${encodeURIComponent(proj)}`).then((r) => r.text()).catch(() => 'Unavailable'),
  ]);
  state.settings = { ...state.settings, ...settingsData };
  state.contextPreview = previewText;
  render();
}

function getFilteredEntries(): TimelineEntry[] {
  const q = state.searchQuery.trim().toLowerCase();
  return state.entries.filter((e) => {
    if (state.kindFilter !== 'all' && e.filterKind !== state.kindFilter) return false;
    if (!state.showRawSteps && !q && state.kindFilter === 'all' && isRawStepObservation(e)) return false;
    if (!q) return true;
    const hay = `${e.title} ${e.narrative || ''} ${e.completed || ''} ${e.investigated || ''} ${e.learned || ''} ${e.nextSteps || ''} ${e.notes || ''} ${e.promptText || ''} ${e.project} ${(e.filesModified || []).join(' ')} ${(e.filesRead || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
}

function badgeToneForKind(kind: string): string {
  if (kind === 'summary') return 'amber';
  if (kind === 'prompt') return 'purple';
  if (kind === 'bugfix') return 'red';
  if (kind === 'feature') return 'green';
  if (kind === 'decision') return 'orange';
  return 'blue';
}

function renderTopbar(): string {
  const theme = getThemeChoice();
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const queuePill = `<span id="viewer-proc-pill" class="badge blue" style="${state.queueDepth > 0 || state.isProcessing ? '' : 'display:none;'}">${state.queueDepth} queued</span>`;
  return `
    <header class="topbar ${state.scrolled ? 'scrolled' : ''}">
      <div class="topbar-left">
        <a class="pill-btn" href="/">← My Work</a>
        <div class="brand">
          <span id="viewer-brand-logo" class="${state.isProcessing ? 'spin' : ''}" style="display:inline-flex;">${LOGO_SVG}</span>
          <span>antigravity-mem</span>
          ${queuePill}
        </div>
      </div>
      <div class="topbar-right">
        <span id="viewer-sse-pill" class="badge ${state.sseConnected ? 'green' : ''}">
          <span class="dot ${state.sseConnected ? 'green' : 'amber'}"></span>
          ${state.sseConnected ? 'Live' : 'Connecting'}
        </span>
        <button type="button" class="pill-btn" id="time-mode-btn" title="Toggle clock vs relative timestamps">
          ${ICONS.clock}
          <span>${state.timeMode === 'clock' ? 'Clock' : 'Relative'}</span>
        </button>
        <select id="project-select" class="select" aria-label="Project">
          <option value="all" ${state.project === 'all' ? 'selected' : ''}>All Projects</option>
          ${state.projects.map((p) => `<option value="${escapeHtml(p)}" ${state.project === p ? 'selected' : ''}>${escapeHtml(basename(p))}</option>`).join('')}
        </select>
        <button type="button" class="pill-btn" id="settings-btn" title="Settings & Context Preview">
          ${ICONS.settings}
          <span>Settings</span>
        </button>
        <button type="button" class="pill-btn icon-only" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${isDark ? ICONS.sun : ICONS.moon}
        </button>
        <button type="button" class="pill-btn" id="welcome-btn" title="How it works" aria-label="Help">?</button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn" aria-label="More options">•••</button>
          ${state.moreMenuOpen ? `
            <div class="popover" id="more-menu">
              <div class="popover-label">Appearance</div>
              ${(['system', 'light', 'dark'] as ThemeChoice[]).map((t) => `
                <button type="button" class="popover-item" data-theme-choice="${t}">
                  <span>${t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}</span>
                  <span>${theme === t ? '✓' : ''}</span>
                </button>
              `).join('')}
              <div class="popover-sep"></div>
              <a class="popover-item" href="/">Open My Work →</a>
            </div>
          ` : ''}
        </div>
      </div>
    </header>
  `;
}

function formatKindLabel(kind: string): string {
  return kind ? kind[0].toUpperCase() + kind.slice(1).replace('_', ' ') : 'Note';
}

function renderSummaryCard(e: TimelineEntry): string {
  const expanded = state.expandedSummarySections.get(e.uid) || new Set<string>();
  const allOpen = expanded.has('__all__');
  const preNextSections: Array<{ key: string; label: string; value?: string }> = [
    { key: 'investigated', label: 'Investigated', value: e.investigated },
    { key: 'learned', label: 'Learned', value: e.learned },
    { key: 'completed', label: 'Completed', value: e.completed },
  ].filter((s) => !!s.value);
  const postNextSections: Array<{ key: string; label: string; value?: string }> = [
    { key: 'notes', label: 'Notes', value: e.notes },
  ].filter((s) => !!s.value);
  const sections = [...preNextSections, ...postNextSections];
  const totalSectionCount = sections.length + (e.nextSteps ? 1 : 0);

  return `
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge amber">Session summary</span>
          <span>${escapeHtml(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${escapeHtml(formatTimestamp(e.createdAt, state.timeMode))}</span>
      </div>
      <div class="mem-title">${escapeHtml(e.title)}</div>
      ${preNextSections.filter((s) => allOpen || expanded.has(s.key)).map((s) => `
        <div class="section-box"><strong>${escapeHtml(s.label)}:</strong> ${escapeHtml(s.value)}</div>
      `).join('')}
      ${e.nextSteps ? `
        <div class="next-steps-box">
          <div class="next-steps-label">Next steps</div>
          <div>${escapeHtml(e.nextSteps)}</div>
        </div>
      ` : ''}
      ${postNextSections.filter((s) => allOpen || expanded.has(s.key)).map((s) => `
        <div class="section-box"><strong>${escapeHtml(s.label)}:</strong> ${escapeHtml(s.value)}</div>
      `).join('')}
      ${sections.length > 0 ? `
        <div class="section-pills">
          ${sections.map((s) => `
            <button type="button" class="pill-btn btn sm ${allOpen || expanded.has(s.key) ? 'active' : ''}" data-sum-uid="${escapeHtml(e.uid)}" data-sum-sec="${s.key}">
              ${escapeHtml(s.label)}
            </button>
          `).join('')}
          <button type="button" class="pill-btn btn sm ${allOpen ? 'active' : ''}" data-sum-uid="${escapeHtml(e.uid)}" data-sum-sec="__all__">
            ${allOpen ? 'Hide sections' : `All sections (${totalSectionCount})`}
          </button>
        </div>
      ` : ''}
      <div class="mem-foot">
        ${e.sessionId ? `<a class="mono session-link" style="font-size:0.7188rem;" href="#/sessions/${encodeURIComponent(e.sessionId)}">Session ${escapeHtml(e.sessionId.replace(/^sess_/, '#').slice(0, 10))} →</a>` : `<span class="mono muted" style="font-size:0.7188rem;">Session</span>`}
        <button type="button" class="btn sm ghost" data-copy-uid="${escapeHtml(e.uid)}">Copy summary</button>
      </div>
    </article>
  `;
}

function renderObservationCard(e: TimelineEntry): string {
  const mode = state.obsViewMode.get(e.uid) || 'narrative';
  const rawBody = mode === 'facts' && e.facts?.length
    ? e.facts.map((f) => `• ${f}`).join('\n')
    : (e.narrative || '');
  const isLong = rawBody.length > 220;
  const expanded = state.expandedNarratives.has(e.uid);
  const displayBody = isLong && !expanded ? `${rawBody.slice(0, 220)}…` : rawBody;
  const files = [...new Set([...(e.filesModified || []), ...(e.filesRead || [])])].slice(0, 6);
  const deleteTarget = e.rawId || String(e.numericId || '');

  return `
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge ${badgeToneForKind(e.filterKind)}">${escapeHtml(formatKindLabel(e.filterKind))}</span>
          <span>${escapeHtml(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${escapeHtml(formatTimestamp(e.createdAt, state.timeMode))}</span>
      </div>
      <div class="mem-title">${escapeHtml(e.title)}</div>
      ${displayBody && rawBody !== e.title ? `<div class="mem-body">${escapeHtml(displayBody)} ${isLong ? `<button type="button" class="btn sm ghost" style="padding:0 0.25rem;color:var(--accent-primary);" data-expand-uid="${escapeHtml(e.uid)}">${expanded ? 'Show less' : 'Show more'}</button>` : ''}</div>` : ''}
      ${files.length ? `<div class="file-chips">${files.map((f) => `<span class="file-chip">${escapeHtml(f)}</span>`).join('')}</div>` : ''}
      <div class="mem-foot">
        <span class="mono muted" style="font-size:0.7188rem;">#${escapeHtml(e.numericId ?? '')}${e.concepts?.length ? ` · ${escapeHtml(e.concepts.join(', '))}` : ''}</span>
        <div style="display:flex;gap:0.375rem;align-items:center;flex-wrap:wrap;">
          ${e.facts?.length ? `
            <div class="segmented">
              <button type="button" class="${mode === 'facts' ? 'active' : ''}" data-obs-mode="facts" data-obs-uid="${escapeHtml(e.uid)}">Facts ${e.facts.length}</button>
              <button type="button" class="${mode === 'narrative' ? 'active' : ''}" data-obs-mode="narrative" data-obs-uid="${escapeHtml(e.uid)}">Narrative</button>
            </div>
          ` : ''}
          <button type="button" class="btn sm ghost" data-copy-uid="${escapeHtml(e.uid)}">Copy</button>
          ${deleteTarget ? renderInlineDeleteControl(deleteTarget, 'observation', state.armedDeleteKey, state.busyDeleteKey) : ''}
        </div>
      </div>
    </article>
  `;
}

function renderPromptCard(e: TimelineEntry): string {
  return `
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge purple">Prompt</span>
          <span>${escapeHtml(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${escapeHtml(formatTimestamp(e.createdAt, state.timeMode))} · #${escapeHtml(e.numericId ?? '')}</span>
      </div>
      <div class="mem-body" style="color:var(--text-primary);">${escapeHtml(e.promptText || '(empty prompt)')}</div>
    </article>
  `;
}

function renderTimelineBody(): string {
  const entries = getFilteredEntries();
  const dayBuckets = new Map<string, { label: string; short: string; items: TimelineEntry[] }>();
  for (const e of entries) {
    const key = formatDayKey(e.createdAt);
    const bucket = dayBuckets.get(key) || {
      label: formatDayHeader(e.createdAt),
      short: formatShortDate(e.createdAt),
      items: [],
    };
    bucket.items.push(e);
    dayBuckets.set(key, bucket);
  }

  const chipsHtml = FILTER_CHIPS.map((c) => {
    const count = state.counts[c.key] ?? (c.key === 'all' ? state.entries.length : 0);
    return `
      <button type="button" class="pill-btn ${state.kindFilter === c.key ? 'active' : ''}" data-kind="${c.key}">
        ${state.kindFilter === c.key ? '✓ ' : ''}${escapeHtml(c.label)}
        <span class="chip-count">${count}</span>
      </button>
    `;
  }).join('');

  const hybridSection = state.hybridResults !== null ? `
    <div style="margin-bottom:1.25rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
        <div class="day-header" style="margin:0;">Hybrid search (${escapeHtml(state.hybridMode)}) · ${state.hybridResults.length}</div>
        <button type="button" class="btn sm" id="clear-hybrid-btn">Clear results</button>
      </div>
      ${state.hybridResults.length === 0 ? `<div class="empty-box">No deep hybrid matches found for "${escapeHtml(state.searchQuery)}".</div>` : `
        <div class="inset-group">
          ${state.hybridResults.map((h) => `
            <article class="inset-row mem-card">
              <div class="mem-top">
                <div class="mem-meta">
                  <span class="badge blue">${escapeHtml(formatKindLabel(h.type))}</span>
                  <span class="mono muted">score ${h.score.toFixed(2)}</span>
                </div>
                <span class="mono muted" style="font-size:0.7188rem;">${escapeHtml(formatShortDate(h.date))}</span>
              </div>
              <div class="mem-title">${escapeHtml(h.title)}</div>
              <div class="mem-body">${escapeHtml(h.snippet)}</div>
            </article>
          `).join('')}
        </div>
      `}
    </div>
  ` : '';

  const daysHtml = dayBuckets.size === 0
    ? `<div class="empty-box">No memory items match this filter.</div>`
    : Array.from(dayBuckets.entries()).map(([key, bucket]) => {
        const folded = foldTimelineEntries(bucket.items);
        return `
        <section class="day-group" id="day-${key}">
          <h2 class="day-header">${escapeHtml(bucket.label)}</h2>
          <div class="inset-group">
            ${folded.map((e) => {
              if (e.entryKind === 'folded-prompt') {
                const open = state.expandedFolds.has(e.uid);
                const preview = e.promptText.length > 72 ? `${e.promptText.slice(0, 72)}…` : e.promptText;
                return `
                  <div class="fold-row">
                    <span><strong class="mono">${e.items.length}×</strong> repeated prompt: ${escapeHtml(preview)}</span>
                    <button type="button" class="btn sm" data-fold-toggle="${escapeHtml(e.uid)}">${open ? 'Collapse' : 'Show all'}</button>
                  </div>
                  ${open ? e.items.map((p) => renderPromptCard(p)).join('') : ''}
                `;
              }
              return e.entryKind === 'summary' ? renderSummaryCard(e) : e.entryKind === 'prompt' ? renderPromptCard(e) : renderObservationCard(e);
            }).join('')}
          </div>
        </section>
      `;
      }).join('');

  const railHtml = dayBuckets.size > 0 ? `
    <aside class="date-rail" aria-label="Jump to date">
      ${Array.from(dayBuckets.entries()).slice(0, 12).map(([key, bucket]) => `
        <button type="button" data-jump-day="day-${key}">${escapeHtml(bucket.short)}</button>
      `).join('')}
    </aside>
  ` : '';

  const hiddenRawCount = state.entries.filter((e) => isRawStepObservation(e)).length;

  return `
    <div class="chip-row">${chipsHtml}</div>
    <form class="search-row" id="search-form">
      <div class="search-wrap">
        <span class="search-icon">${ICONS.search}</span>
        <input id="search-input" class="input" type="search" aria-label="Search memories" value="${escapeHtml(state.searchQuery)}" placeholder="Filter loaded memories, or press Enter for hybrid search…" />
      </div>
      <button type="submit" class="btn">Hybrid Search</button>
      ${hiddenRawCount > 0 ? `<button type="button" class="pill-btn btn sm ${state.showRawSteps ? 'active' : ''}" id="toggle-raw-steps-btn" title="Show or hide legacy per-tool raw steps">${state.showRawSteps ? '✓ ' : ''}Raw steps <span class="chip-count">${hiddenRawCount}</span></button>` : ''}
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${entries.length} of ${state.counts.all || state.entries.length}</span>
    </form>
    ${hybridSection}
    ${daysHtml}
    ${state.timelineHasMore ? `<div style="text-align:center;margin-top:1rem;"><button type="button" class="btn" id="load-more-btn">Load older memories</button></div>` : ''}
    ${railHtml}
  `;
}

function renderSessionsBody(): string {
  const groups = new Map<string, { label: string; items: SessionItem[] }>();
  for (const s of state.sessions) {
    const key = formatDayKey(s.created_at_epoch);
    const g = groups.get(key) || { label: formatDayHeader(s.created_at_epoch), items: [] };
    g.items.push(s);
    groups.set(key, g);
  }
  return `
    <form class="search-row" id="session-search-form">
      <div class="search-wrap">
        <span class="search-icon">${ICONS.search}</span>
        <input id="session-search-input" class="input" type="search" aria-label="Find a session" value="${escapeHtml(state.searchQuery)}" placeholder="Find a session by prompt, title, or summary…" />
      </div>
      <button type="submit" class="btn">Filter</button>
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${state.sessions.length} sessions</span>
    </form>
    ${groups.size === 0 ? `<div class="empty-box">No sessions found.</div>` : Array.from(groups.entries()).map(([_, g]) => `
      <section class="day-group">
        <h2 class="day-header">${escapeHtml(g.label)}</h2>
        <div class="inset-group">
          ${g.items.map((s) => {
            const open = state.expandedSessions.has(s.id);
            return `
              <article class="inset-row mem-card">
                <div class="mem-top">
                  <div class="mem-meta">
                    <span class="badge ${s.status === 'active' ? 'blue' : 'green'}">${escapeHtml(s.status[0].toUpperCase() + s.status.slice(1))}</span>
                    <span>${escapeHtml(s.project)}</span>
                    <span class="mono muted">${escapeHtml(s.short_id)}</span>
                    <span class="mono muted">· ${s.memory_count} memories</span>
                  </div>
                  <span class="mono muted" style="font-size:0.7188rem;">${escapeHtml(formatTimestamp(s.created_at_epoch, state.timeMode))}</span>
                </div>
                <div class="mem-title">
                  <a class="session-link" href="#/sessions/${encodeURIComponent(s.id)}">${escapeHtml(s.title)}</a>
                </div>
                ${s.summary ? `<div class="mem-body">${escapeHtml(open || s.summary.length <= 220 ? s.summary : `${s.summary.slice(0, 220)}…`)}</div>` : `<div class="muted" style="font-size:0.7812rem;">No summary yet</div>`}
                <div class="mem-foot">
                  <div style="display:flex;gap:0.5rem;align-items:center;">
                    ${s.summary && s.summary.length > 220 ? `<button type="button" class="btn sm ghost" data-sess-expand="${escapeHtml(s.id)}">${open ? 'Show less' : 'Show full summary'}</button>` : ''}
                    <a class="btn sm" href="#/sessions/${encodeURIComponent(s.id)}">Open detail →</a>
                  </div>
                  ${renderInlineDeleteControl(s.id, 'session', state.armedDeleteKey, state.busyDeleteKey)}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `).join('')}
  `;
}

function renderSettingsModal(): string {
  if (!state.settingsOpen) return '';
  return `
    <div class="modal-backdrop" id="settings-backdrop">
      <div class="modal" role="dialog" aria-label="Settings">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:0.875rem 1.125rem;border-bottom:1px solid var(--border-subtle);">
          <strong>Memory Settings & Live Context Preview</strong>
          <button type="button" class="btn sm ghost" id="close-settings" aria-label="Close settings">✕</button>
        </div>
        <div class="settings-grid">
          <div class="preview-pane">
            <div style="font-size:0.6875rem;text-transform:uppercase;letter-spacing:0.08em;opacity:0.7;margin-bottom:0.625rem;">Live Context Injection Preview (/api/context/preview)</div>
            <pre style="margin:0;white-space:pre-wrap;word-break:break-word;">${escapeHtml(state.contextPreview)}</pre>
          </div>
          <div class="settings-pane">
            <div class="field-row">
              <label for="cfg-recent">Recent Sessions in Startup Context</label>
              <input id="cfg-recent" class="input" type="number" min="1" max="50" value="${state.settings.recentLimit}" />
            </div>
            <div class="field-row">
              <label for="cfg-budget">Mid-Session Checkpoint Budget (chars)</label>
              <input id="cfg-budget" class="input" type="number" min="1000" step="1000" value="${state.settings.summaryBudgetChars}" />
            </div>
            <div class="toggle-line">
              <div>
                <div style="font-weight:600;font-size:0.7812rem;">Auto-filter noise & fast-path tiny tools</div>
                <div class="muted" style="font-size:0.7188rem;">Skip LLM calls for bookkeeping and &lt;600-char payloads</div>
              </div>
              <input type="checkbox" id="cfg-filter" ${state.settings.autoFilterNoise ? 'checked' : ''} />
            </div>
            <div class="toggle-line">
              <div>
                <div style="font-weight:600;font-size:0.7812rem;">Inject approved My Rules into context</div>
                <div class="muted" style="font-size:0.7188rem;">Include active rules alongside MY-RULES.md</div>
              </div>
              <input type="checkbox" id="cfg-rules" ${state.settings.injectApprovedRules ? 'checked' : ''} />
            </div>
            <div class="card" style="padding:0.75rem;font-size:0.75rem;">
              <div><strong>Model:</strong> <span class="mono">${escapeHtml(state.settings.model || 'auto')}</span></div>
              <div><strong>Port:</strong> <span class="mono">${state.settings.port}</span> · <strong>Stop Debounce:</strong> <span class="mono">${Math.round(state.settings.stopDebounceMs / 1000)}s</span></div>
              ${state.stats ? `<div><strong>Token Economics:</strong> ${Number(state.stats.tokensSaved || 0).toLocaleString()} saved (${state.stats.averageCompressionPct || 0}% avg)</div>` : ''}
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:auto;">
              <button type="button" class="btn" id="cancel-settings">Cancel</button>
              <button type="button" class="btn primary" id="save-settings">Save Settings</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderWelcomeModal(): string {
  if (!state.welcomeOpen) return '';
  return `
    <div class="modal-backdrop" id="welcome-backdrop">
      <div class="modal" style="max-width:35rem;padding:1.375rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.625rem;">
          <strong style="font-size:1rem;">Antigravity Memory — Classic Viewer</strong>
          <button type="button" class="btn sm ghost" id="close-welcome" aria-label="Close help">✕</button>
        </div>
        <p style="color:var(--text-secondary);margin-top:0;">
          Browse every captured observation, user prompt, and session summary across your projects with zero-subprocess FTS5 + Gemini semantic hybrid search.
        </p>
        <ul style="color:var(--text-secondary);padding-left:1.125rem;font-size:0.8125rem;">
          <li><strong>Timeline | Sessions:</strong> Switch between chronological events and per-session summaries.</li>
          <li><strong>Hybrid Search:</strong> Type to filter instantly, or press <strong>Enter</strong> to run FTS5 + embedding cosine search.</li>
          <li><strong>My Work:</strong> Use the top-left <strong>← My Work</strong> button to manage active Focus Areas, Work Requests, Build Story, and My Rules.</li>
        </ul>
      </div>
    </div>
  `;
}

function renderViewerSkeleton(): string {
  return `
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:0.75rem;">
      <div class="skeleton-line" style="width:16.25rem;height:1.25rem;"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
    </div>
  `;
}

function render(): void {
  const focusSearch = document.activeElement?.id === 'search-input' || document.activeElement?.id === 'session-search-input' || document.activeElement?.id === 'sd-search-input';
  const bodyHtml = state.mode === 'session'
    ? renderSessionDetailPage(state.sessionDetail, {
        timeMode: state.timeMode,
        armedDeleteKey: state.armedDeleteKey,
        busyDeleteKey: state.busyDeleteKey,
        renderSummary: renderSummaryCard,
        renderObservation: renderObservationCard,
      })
    : state.initialLoading && state.mode === 'timeline'
      ? renderViewerSkeleton()
      : state.mode === 'timeline'
        ? renderTimelineBody()
        : renderSessionsBody();

  appEl.innerHTML = `
    ${renderTopbar()}
    <main class="viewer-shell">
      ${state.mode !== 'session' ? `
        <div class="viewer-header">
          <h1>${state.mode === 'timeline' ? 'Memory timeline' : 'Sessions'}</h1>
          <div class="segmented" role="tablist" aria-label="View mode">
            <button type="button" class="${state.mode === 'timeline' ? 'active' : ''}" data-mode="timeline">Timeline</button>
            <button type="button" class="${state.mode === 'sessions' ? 'active' : ''}" data-mode="sessions">Sessions</button>
          </div>
        </div>
      ` : ''}
      ${bodyHtml}
    </main>
    <button type="button" class="btn scroll-top-btn ${state.scrolled ? 'visible' : ''}" id="scroll-top-btn" aria-label="Scroll to top">↑ Top</button>
    ${renderSettingsModal()}
    ${renderWelcomeModal()}
  `;

  if (focusSearch) {
    const id = state.mode === 'session' ? 'sd-search-input' : (state.mode === 'timeline' ? 'search-input' : 'session-search-input');
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }
  bindEvents();
}

function bindEvents(): void {
  const projEl = document.getElementById('project-select') as HTMLSelectElement | null;
  if (projEl) {
    projEl.onchange = () => {
      state.project = projEl.value;
      state.timelineOffset = 0;
      state.hybridResults = null;
      if (state.mode === 'sessions') void loadSessions();
      else void loadInitial();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.mode as Mode;
      const targetHash = next === 'sessions' ? '#/sessions' : '#/timeline';
      if (location.hash !== targetHash) {
        location.hash = targetHash;
      } else {
        state.mode = next;
        if (next === 'sessions') void loadSessions();
        else render();
      }
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((btn) => {
    btn.onclick = () => {
      state.kindFilter = btn.dataset.kind || 'all';
      render();
    };
  });

  const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
  if (searchInput) {
    searchInput.oninput = () => {
      state.searchQuery = searchInput.value;
      if (!state.searchQuery) state.hybridResults = null;
      render();
    };
  }
  const searchForm = document.getElementById('search-form') as HTMLFormElement | null;
  if (searchForm) {
    searchForm.onsubmit = (ev) => {
      ev.preventDefault();
      void runHybridSearch();
    };
  }
  const clearHybrid = document.getElementById('clear-hybrid-btn');
  if (clearHybrid) {
    clearHybrid.onclick = () => {
      state.hybridResults = null;
      render();
    };
  }

  const sessForm = document.getElementById('session-search-form') as HTMLFormElement | null;
  if (sessForm) {
    sessForm.onsubmit = (ev) => {
      ev.preventDefault();
      const el = document.getElementById('session-search-input') as HTMLInputElement | null;
      state.searchQuery = el?.value || '';
      void loadSessions();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-jump-day]').forEach((btn) => {
    btn.onclick = () => {
      const target = document.getElementById(btn.dataset.jumpDay || '');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-sum-uid]').forEach((btn) => {
    btn.onclick = () => {
      const uid = btn.dataset.sumUid || '';
      const sec = btn.dataset.sumSec || '';
      const cur = state.expandedSummarySections.get(uid) || new Set<string>();
      let next: Set<string>;
      if (sec === '__all__') {
        next = cur.has('__all__') ? new Set<string>() : new Set<string>(['__all__']);
      } else if (cur.has('__all__')) {
        next = new Set<string>([sec]);
      } else if (cur.has(sec) && cur.size === 1) {
        next = new Set<string>();
      } else {
        next = new Set<string>([sec]);
      }
      state.expandedSummarySections.set(uid, next);
      render();
    };
  });

  const rawStepsBtn = document.getElementById('toggle-raw-steps-btn');
  if (rawStepsBtn) {
    rawStepsBtn.onclick = () => {
      state.showRawSteps = !state.showRawSteps;
      render();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-obs-uid]').forEach((btn) => {
    btn.onclick = () => {
      const uid = btn.dataset.obsUid || '';
      const mode = (btn.dataset.obsMode as 'facts' | 'narrative') || 'narrative';
      state.obsViewMode.set(uid, mode);
      render();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-expand-uid]').forEach((btn) => {
    btn.onclick = () => {
      const uid = btn.dataset.expandUid || '';
      if (state.expandedNarratives.has(uid)) state.expandedNarratives.delete(uid);
      else state.expandedNarratives.add(uid);
      render();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-copy-uid]').forEach((btn) => {
    btn.onclick = () => {
      const item = state.entries.find((e) => e.uid === btn.dataset.copyUid);
      if (!item) return;
      const text = item.entryKind === 'summary'
        ? [
            item.title,
            item.investigated ? `Investigated: ${item.investigated}` : '',
            item.learned ? `Learned: ${item.learned}` : '',
            item.completed ? `Completed: ${item.completed}` : '',
            item.nextSteps ? `Next Steps: ${item.nextSteps}` : '',
            item.notes ? `Notes: ${item.notes}` : '',
          ].filter(Boolean).join('\n')
        : `${item.title}\n${item.narrative || item.promptText || ''}`;
      void copyToClipboard(text, 'Copied memory card');
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-sess-expand]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.sessExpand || '';
      if (state.expandedSessions.has(id)) state.expandedSessions.delete(id);
      else state.expandedSessions.add(id);
      render();
    };
  });

  const loadMoreBtn = document.getElementById('load-more-btn');
  if (loadMoreBtn) {
    loadMoreBtn.onclick = () => {
      state.timelineOffset += 50;
      void loadInitial();
    };
  }

  const moreBtn = document.getElementById('more-btn');
  if (moreBtn) {
    moreBtn.onclick = (e) => {
      e.stopPropagation();
      state.moreMenuOpen = !state.moreMenuOpen;
      render();
    };
  }
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
    btn.onclick = () => {
      applyThemeChoice((btn.dataset.themeChoice as ThemeChoice) || 'system');
      state.moreMenuOpen = false;
      render();
    };
  });
  const quickThemeBtn = document.getElementById('quick-theme-btn');
  if (quickThemeBtn) {
    quickThemeBtn.onclick = () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      applyThemeChoice(current === 'dark' ? 'light' : 'dark');
      render();
    };
  }

  const settingsBtn = document.getElementById('settings-btn');
  if (settingsBtn) settingsBtn.onclick = () => void openSettingsModal();
  const closeSettings = document.getElementById('close-settings');
  if (closeSettings) closeSettings.onclick = () => { state.settingsOpen = false; render(); };
  const cancelSettings = document.getElementById('cancel-settings');
  if (cancelSettings) cancelSettings.onclick = () => { state.settingsOpen = false; render(); };
  const saveSettingsBtn = document.getElementById('save-settings');
  if (saveSettingsBtn) {
    saveSettingsBtn.onclick = async () => {
      const recentLimit = Number((document.getElementById('cfg-recent') as HTMLInputElement).value);
      const summaryBudgetChars = Number((document.getElementById('cfg-budget') as HTMLInputElement).value);
      const autoFilterNoise = (document.getElementById('cfg-filter') as HTMLInputElement).checked;
      const injectApprovedRules = (document.getElementById('cfg-rules') as HTMLInputElement).checked;
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recentLimit, summaryBudgetChars, autoFilterNoise, injectApprovedRules }),
      });
      state.settingsOpen = false;
      showToast('Settings saved');
      render();
    };
  }

  const welcomeBtn = document.getElementById('welcome-btn');
  if (welcomeBtn) welcomeBtn.onclick = () => { state.welcomeOpen = true; render(); };
  const closeWelcome = document.getElementById('close-welcome');
  if (closeWelcome) closeWelcome.onclick = () => { state.welcomeOpen = false; render(); };

  const timeBtn = document.getElementById('time-mode-btn');
  if (timeBtn) {
    timeBtn.onclick = () => {
      state.timeMode = state.timeMode === 'clock' ? 'relative' : 'clock';
      render();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-fold-toggle]').forEach((btn) => {
    btn.onclick = () => {
      const uid = btn.dataset.foldToggle || '';
      if (state.expandedFolds.has(uid)) state.expandedFolds.delete(uid);
      else state.expandedFolds.add(uid);
      render();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-del-arm]').forEach((btn) => {
    btn.onclick = () => {
      state.armedDeleteKey = `${btn.dataset.delKind}:${btn.dataset.delArm}`;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-del-cancel]').forEach((btn) => {
    btn.onclick = () => { state.armedDeleteKey = null; render(); };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-del-confirm]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.delConfirm || '';
      const kind = btn.dataset.delKind as 'observation' | 'session';
      const key = `${kind}:${id}`;
      state.busyDeleteKey = key;
      state.armedDeleteKey = null;
      render();
      try {
        const endpoint = kind === 'observation'
          ? `/api/observations/${encodeURIComponent(id)}`
          : `/api/sessions/${encodeURIComponent(id)}?force=true`;
        const res = await fetch(endpoint, { method: 'DELETE' });
        if (!res.ok) throw new Error('Delete failed');
        if (kind === 'observation') {
          state.entries = state.entries.filter((e) => e.rawId !== id && String(e.numericId) !== id);
          if (state.sessionDetail.data?.observations) {
            state.sessionDetail.data.observations = state.sessionDetail.data.observations.filter((o: any) => o.raw_id !== id);
          }
          showToast('Observation deleted');
        } else {
          state.sessions = state.sessions.filter((s) => s.id !== id);
          state.entries = state.entries.filter((e) => e.sessionId !== id);
          showToast('Session deleted');
          if (state.mode === 'session' && state.sessionDetail.sessionId === id) {
            location.hash = '#/sessions';
          }
        }
      } catch {
        showToast('Could not delete item');
      } finally {
        state.busyDeleteKey = null;
        render();
      }
    };
  });

  const scrollTopBtn = document.getElementById('scroll-top-btn');
  if (scrollTopBtn) {
    scrollTopBtn.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (state.mode === 'session') {
    bindSessionDetailEvents(state.sessionDetail, render, () => {
      location.hash = '#/sessions';
    });
  }
}

document.addEventListener('click', (ev) => {
  const target = ev.target as HTMLElement | null;
  if (state.moreMenuOpen && !target?.closest('.popover-wrap')) {
    state.moreMenuOpen = false;
    render();
  }
});

function patchProcessingStatusDom(): void {
  const procEl = document.getElementById('viewer-proc-pill');
  if (procEl) {
    procEl.textContent = `${state.queueDepth} queued`;
    procEl.style.display = state.queueDepth > 0 || state.isProcessing ? '' : 'none';
  }
  const logoEl = document.getElementById('viewer-brand-logo');
  if (logoEl) {
    logoEl.classList.toggle('spin', state.isProcessing);
  }
  const sseEl = document.getElementById('viewer-sse-pill');
  if (sseEl) {
    sseEl.className = `badge ${state.sseConnected ? 'green' : ''}`;
    sseEl.innerHTML = `<span class="dot ${state.sseConnected ? 'green' : 'amber'}"></span> ${state.sseConnected ? 'Live' : 'Connecting'}`;
  }
}

connectSse(
  '/stream',
  (msg) => {
    if (msg.type === 'processing_status') {
      state.isProcessing = Boolean(msg.isProcessing);
      state.queueDepth = Number(msg.queueDepth || 0);
      patchProcessingStatusDom();
    } else if (msg.type === 'new_observation' && msg.observation) {
      const mapped = mapObservation(msg.observation);
      const idx = state.entries.findIndex((e) => e.uid === mapped.uid);
      if (idx >= 0) state.entries[idx] = mapped;
      else state.entries.unshift(mapped);
      state.entries.sort((a, b) => b.createdAt - a.createdAt);
      render();
    } else if (msg.type === 'new_summary' && msg.summary) {
      const mapped = mapSummary(msg.summary);
      const idx = state.entries.findIndex((e) => e.uid === mapped.uid);
      if (idx >= 0) state.entries[idx] = mapped;
      else state.entries.unshift(mapped);
      state.entries.sort((a, b) => b.createdAt - a.createdAt);
      render();
    } else if (msg.type === 'new_prompt' && msg.prompt) {
      const mapped = mapPrompt(msg.prompt);
      if (!state.entries.some((e) => e.uid === mapped.uid)) {
        state.entries.unshift(mapped);
        state.entries.sort((a, b) => b.createdAt - a.createdAt);
        render();
      }
    } else if (msg.type === 'item_deleted') {
      if (msg.itemType === 'observation') {
        state.entries = state.entries.filter((e) => e.rawId !== msg.id);
        if (state.sessionDetail.data?.observations) {
          state.sessionDetail.data.observations = state.sessionDetail.data.observations.filter((o: any) => o.raw_id !== msg.id);
        }
      } else if (msg.itemType === 'session') {
        state.sessions = state.sessions.filter((s) => s.id !== msg.id);
        state.entries = state.entries.filter((e) => e.sessionId !== msg.id);
      }
      render();
    }
  },
  (connected) => {
    state.sseConnected = connected;
    patchProcessingStatusDom();
  }
);

function syncRouteFromHash(): void {
  const hash = location.hash || '';
  if (hash.startsWith('#/sessions/')) {
    const id = decodeURIComponent(hash.slice('#/sessions/'.length));
    state.mode = 'session';
    render();
    void loadSessionDetail(state.sessionDetail, id).then(() => render());
  } else if (hash === '#/sessions') {
    state.mode = 'sessions';
    void loadSessions();
  } else {
    state.mode = 'timeline';
    render();
  }
}

window.addEventListener('hashchange', syncRouteFromHash);
window.addEventListener('scroll', () => {
  const nextScrolled = window.scrollY > 24;
  if (nextScrolled !== state.scrolled) {
    state.scrolled = nextScrolled;
    document.querySelector('.topbar')?.classList.toggle('scrolled', nextScrolled);
  }
  const showTop = window.scrollY > 420;
  document.getElementById('scroll-top-btn')?.classList.toggle('visible', showTop);
}, { passive: true });

syncRouteFromHash();
void loadInitial();
