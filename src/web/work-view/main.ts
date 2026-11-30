import {
  LOGO_SVG,
  basename,
  copyToClipboard,
  escapeHtml,
  formatBytes,
  formatClockTime,
  formatRelativeAge,
  formatShortDate,
  showToast,
} from '../shared/format';
import { ThemeChoice, applyThemeChoice, getThemeChoice, initTheme } from '../shared/theme';
import { connectSse } from '../shared/sse';
import { mountConsoleDrawer } from '../shared/console-drawer';
import {
  bindReviewStackEvents,
  buildReviewDeck,
  createInitialReviewStackState,
  loadReviewStack,
  renderReviewStackView,
  sendReviewAction,
} from './review-stack';

type ViewName = 'my-work' | 'review-stack' | 'suggested' | 'focus-overview' | 'focus-detail' | 'other' | 'rules' | 'past-focus';
type ReqFilter = 'all' | 'needs_you' | 'working' | 'shipped';
type ReqLayout = 'cards' | 'list' | 'by-project';
type RuleStrengthFilter = 'all' | 'strong' | 'steady' | 'light';
type ArtworkMode = 'full' | 'compact' | 'off';

interface WorkRequestItem {
  id: string;
  session_id: string;
  focus_area_id?: string | null;
  focus_area_title?: string | null;
  project_path: string;
  title: string;
  summary?: string | null;
  agent_move?: string | null;
  status: 'needs_you' | 'working' | 'idle' | 'shipped';
  stage: string;
  progress_pct: number;
  started_at: number;
  reviewed_at: number;
  total_observations?: number;
  conversation_id?: string | null;
}

interface FocusAreaItem {
  id: string;
  title: string;
  description: string;
  status: 'suggested' | 'kept' | 'dismissed' | 'done';
  artwork_key: string;
  ask_count: number;
  quotes: string[];
  requestCount: number;
  workingCount: number;
  shippedCount: number;
}

interface BehavioralRuleItem {
  id: string;
  when_condition: string;
  then_behavior: string;
  scope: string;
  strength: 'strong' | 'steady' | 'light';
  repeat_count: number;
  status: 'pending' | 'approved' | 'rejected';
  source?: 'manual' | 'auto';
  quotes_json: string;
  updated_at: number;
}

interface BuildStoryEntry {
  id: string;
  session_id: string;
  request_id?: string | null;
  project_path: string;
  title: string;
  narrative: string;
  milestone?: string | null;
  files_count?: number;
  focus_area_title?: string | null;
  entry_date: number;
}

function getSavedArtworkMode(): ArtworkMode {
  try {
    const v = localStorage.getItem('antigravity-mem:artwork');
    if (v === 'full' || v === 'compact' || v === 'off') return v;
  } catch { }
  return 'compact';
}

function renderFocusArtwork(key: string, mode: ArtworkMode): string {
  if (mode === 'off') return '';
  const cls = mode === 'full' ? 'focus-thumb-full' : 'focus-thumb-compact';
  const scenes: Record<string, string> = {
    workspace: `<rect width="120" height="80" fill="#e8effa"/><rect x="14" y="42" width="92" height="30" rx="3" fill="#cddbf3"/><rect x="26" y="18" width="46" height="28" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/><rect x="32" y="24" width="34" height="14" rx="1.5" fill="#38bdf8" opacity="0.28"/><rect x="78" y="26" width="18" height="20" rx="2" fill="#b7c8eb"/><circle cx="87" cy="20" r="6" fill="#a855f7" opacity="0.75"/>`,
    momentum: `<rect width="120" height="80" fill="#e9f0fb"/><path d="M12 66 L36 46 L56 54 L84 26 L108 16 L108 72 L12 72 Z" fill="#cfe0f7"/><path d="M14 62 L36 44 L56 52 L84 24 L104 16" fill="none" stroke="#3b66e0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="84" cy="24" r="4.5" fill="#a855f7"/><rect x="22" y="18" width="28" height="16" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>`,
    storytelling: `<rect width="120" height="80" fill="#eaeffc"/><rect x="16" y="14" width="52" height="54" rx="4" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><rect x="24" y="24" width="34" height="4" rx="2" fill="#3b66e0" opacity="0.8"/><rect x="24" y="33" width="28" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="24" y="41" width="32" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="24" y="49" width="20" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="74" y="24" width="30" height="42" rx="4" fill="#c7d6f2"/><circle cx="89" cy="38" r="7" fill="#38bdf8" opacity="0.45"/>`,
    knowledge: `<rect width="120" height="80" fill="#e8effa"/><rect x="16" y="50" width="88" height="16" rx="2" fill="#c4d3ee"/><rect x="22" y="20" width="22" height="30" rx="2" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/><rect x="48" y="16" width="24" height="34" rx="2" fill="#dbe6f9" stroke="#94a3b8" stroke-width="1.5"/><rect x="76" y="24" width="22" height="26" rx="2" fill="#a855f7" opacity="0.28"/><circle cx="60" cy="30" r="5" fill="#38bdf8" opacity="0.85"/>`,
    sync: `<rect width="120" height="80" fill="#eaf0fb"/><rect x="14" y="18" width="38" height="44" rx="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><rect x="68" y="18" width="38" height="44" rx="5" fill="#dbe6f9" stroke="#94a3b8" stroke-width="1.8"/><path d="M48 34 L72 34 M66 29 L72 34 L66 39" fill="none" stroke="#3b66e0" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M72 47 L48 47 M54 42 L48 47 L54 52" fill="none" stroke="#a855f7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`,
    wellbeing: `<rect width="120" height="80" fill="#e8effa"/><circle cx="60" cy="40" r="24" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><circle cx="60" cy="40" r="14" fill="#38bdf8" opacity="0.26"/><circle cx="60" cy="40" r="6" fill="#a855f7" opacity="0.85"/><rect x="16" y="58" width="20" height="8" rx="4" fill="#c4d3ee"/><rect x="84" y="16" width="20" height="8" rx="4" fill="#c4d3ee"/>`,
  };
  const svg = scenes[key] || scenes.workspace;
  return `<div class="${cls}" aria-hidden="true"><svg viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice">${svg}</svg></div>`;
}

const state = {
  view: 'my-work' as ViewName,
  selectedFocusId: null as string | null,
  selectedRequestId: null as string | null,
  requestDetail: null as any,
  buildStoryDrawerOpen: false,
  buildStoryGroupBy: 'date' as 'date' | 'focus',
  rulePreviewOpen: false,
  addRuleOpen: false,
  project: 'all',
  projects: [] as string[],
  reqFilter: 'all' as ReqFilter,
  reqLayout: 'cards' as ReqLayout,
  reqSort: 'priority' as 'priority' | 'recent',
  focusSearch: '',
  artworkMode: getSavedArtworkMode(),
  idleExpanded: false,
  shippedExpanded: false,
  ruleStrengthFilter: 'all' as RuleStrengthFilter,
  ruleCarouselIdx: 0,
  editingRuleId: null as string | null,
  pastSort: 'newest' as 'newest' | 'busiest',
  showSpecIds: false,
  livePopoverOpen: false,
  statsPopoverOpen: false,
  moreMenuOpen: false,
  sseConnected: false,
  isProcessing: false,
  queueDepth: 0,
  lastCheckedAt: Date.now(),
  liveStatus: {
    machinesCount: 0,
    connectedAgents: 0,
    activeAgents: 0,
    agents: [] as Array<{ conversationId: string; sessionId: string; project: string; machineId: string; status: 'working' | 'idle'; lastActiveAt: number }>,
  },
  overview: {
    needsYou: [] as WorkRequestItem[],
    movingNow: [] as WorkRequestItem[],
    allRequests: [] as WorkRequestItem[],
    focusAreas: [] as FocusAreaItem[],
    suggestedFocusCount: 0,
    otherRequestsCount: 0,
    buildStory: [] as BuildStoryEntry[],
    buildStoryOverview: null as {
      entries: BuildStoryEntry[];
      groupedByFocus: Array<{ focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>;
      velocity: { sessionsThisWeek: number; sessionsPrevWeek: number; filesTouchedThisWeek: number; shippedThisWeek: number; weeklyTrendPct: number };
    } | null,
    pendingRulesCount: 0,
    approvedRulesCount: 0,
    monthlyActivity: [] as Array<{ month: string; count: number }>,
    stats: null as any,
  },
  rules: [] as BehavioralRuleItem[],
  syncInfo: null as any,
  detailOpenSections: new Set<string>(['deliverables']),
  initialLoading: true,
  scrolled: false,
  reviewStack: createInitialReviewStackState(),
};

const appEl = document.getElementById('app') as HTMLElement;
initTheme();
mountConsoleDrawer(document.body);

function parseQuotes(raw: string): string[] {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function syncFromUrl(): void {
  const params = new URLSearchParams(location.search);
  const viewParam = params.get('view');
  const focusParam = params.get('focus');
  const reqParam = params.get('request');
  if (focusParam === 'other') state.view = 'other';
  else if (focusParam) { state.view = 'focus-detail'; state.selectedFocusId = focusParam; }
  else if (viewParam === 'review-stack') state.view = 'review-stack';
  else if (viewParam === 'suggested') state.view = 'suggested';
  else if (viewParam === 'rules') state.view = 'rules';
  else if (viewParam === 'past-focus') state.view = 'past-focus';
  else if (viewParam === 'focus-overview') state.view = 'focus-overview';
  else state.view = 'my-work';
  if (reqParam) {
    state.selectedRequestId = reqParam;
    void loadRequestDetail(reqParam);
  }
}

function setUrlView(view: ViewName, extra: Record<string, string> = {}): void {
  state.view = view;
  const params = new URLSearchParams();
  if (view === 'review-stack' || view === 'suggested' || view === 'rules' || view === 'past-focus' || viewParamIsOverview(view)) {
    params.set('view', view);
  } else if (view === 'other') {
    params.set('focus', 'other');
  } else if (view === 'focus-detail' && state.selectedFocusId) {
    params.set('focus', state.selectedFocusId);
  }
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  history.replaceState(null, '', qs ? `/?${qs}` : '/');
}

function viewParamIsOverview(view: ViewName): boolean {
  return view === 'focus-overview';
}

async function loadAll(): Promise<void> {
  const projParam = state.project !== 'all' ? `?project=${encodeURIComponent(state.project)}` : '';
  try {
    const [projRes, overviewRes, rulesRes, procRes] = await Promise.all([
      fetch('/api/projects').then((r) => r.json()).catch(() => ({ projects: [] })),
      fetch(`/api/work-view/overview${projParam}`).then((r) => r.json()).catch(() => null),
      fetch('/api/work-view/rules').then((r) => r.json()).catch(() => ({ rules: [], syncInfo: null })),
      fetch('/api/processing-status').then((r) => r.json()).catch(() => null),
      loadReviewStack(state.reviewStack, state.project),
    ]);
    if (Array.isArray(projRes.projects)) state.projects = projRes.projects;
    if (overviewRes) state.overview = overviewRes;
    if (Array.isArray(rulesRes.rules)) state.rules = rulesRes.rules;
    if (rulesRes.syncInfo) state.syncInfo = rulesRes.syncInfo;
    if (procRes?.liveStatus) state.liveStatus = procRes.liveStatus;
    state.lastCheckedAt = Date.now();
  } finally {
    state.initialLoading = false;
  }
  render();
}

async function loadRequestDetail(requestId: string): Promise<void> {
  state.selectedRequestId = requestId;
  state.requestDetail = null;
  render();
  const detail = await fetch(`/api/work-view/requests/${encodeURIComponent(requestId)}`).then((r) => r.json()).catch(() => null);
  state.requestDetail = detail;
  render();
}

function pageTitleForView(): string {
  switch (state.view) {
    case 'review-stack': return 'Review Stack';
    case 'suggested': return 'Suggested focus areas';
    case 'focus-overview': return 'Focus overview';
    case 'focus-detail': return 'Focus area';
    case 'other': return 'Other requests';
    case 'rules': return 'My Rules';
    case 'past-focus': return 'Past focus';
    default: return 'My Work';
  }
}

function renderTopbar(): string {
  const theme = getThemeChoice();
  const stats = state.overview.stats;
  return `
    <header class="topbar ${state.scrolled ? 'scrolled' : ''}">
      <div class="topbar-left">
        <div class="brand">
          <span class="${state.isProcessing ? 'spin' : ''}" style="display:inline-flex;">${LOGO_SVG}</span>
          <span>antigravity-mem</span>
          <span class="brand-sep">·</span>
          <span class="brand-page">${escapeHtml(pageTitleForView())}</span>
        </div>
      </div>
      <div class="topbar-right">
        <select id="wv-project" class="select" aria-label="Project">
          <option value="all" ${state.project === 'all' ? 'selected' : ''}>All Projects</option>
          ${state.projects.map((p) => `<option value="${escapeHtml(p)}" ${state.project === p ? 'selected' : ''}>${escapeHtml(basename(p))}</option>`).join('')}
        </select>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="live-btn">
            <span class="dot ${state.sseConnected ? 'green' : 'amber'}"></span>
            ${state.sseConnected
              ? (state.liveStatus.connectedAgents > 0
                  ? `Live · ${state.liveStatus.connectedAgents} ${state.liveStatus.connectedAgents === 1 ? 'agent' : 'agents'} (${state.liveStatus.activeAgents} active)`
                  : 'Live')
              : 'Reconnecting'}
          </button>
          ${state.livePopoverOpen ? `
            <div class="popover">
              <div style="font-weight:600;margin-bottom:6px;">Connection & Live Agents</div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Local daemon: <strong>${state.sseConnected ? 'Connected' : 'Offline'}</strong></div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Machines: <strong>${state.liveStatus.machinesCount}</strong> · Connected: <strong>${state.liveStatus.connectedAgents}</strong> (${state.liveStatus.activeAgents} active)</div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Compression queue: <span class="mono">${state.queueDepth}</span></div>
              ${state.liveStatus.agents.length > 0 ? `
                <div class="popover-sep"></div>
                <div style="display:flex;flex-direction:column;gap:5px;max-height:180px;overflow-y:auto;">
                  ${state.liveStatus.agents.map((a) => `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;">
                      <span style="display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        <span class="dot ${a.status === 'working' ? 'blue' : 'green'}"></span>
                        <strong>${escapeHtml(a.project)}</strong>
                        <span class="muted">(${escapeHtml(a.machineId)})</span>
                      </span>
                      <span class="mono muted" style="flex-shrink:0;">${a.status} · ${escapeHtml(formatRelativeAge(a.lastActiveAt))}</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              <div style="font-size:12px;color:var(--text-muted);margin-top:6px;">Checked ${escapeHtml(formatClockTime(state.lastCheckedAt))}</div>
            </div>
          ` : ''}
        </div>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="stats-btn">
            🗄 ${stats ? `${stats.sessions} sessions` : 'Local DB'}
          </button>
          ${state.statsPopoverOpen && stats ? `
            <div class="popover">
              <div style="font-weight:600;margin-bottom:8px;">Local Memory Database</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
                <div>Sessions: <strong>${stats.sessions}</strong></div>
                <div>Observations: <strong>${stats.observations}</strong></div>
                <div>Notes: <strong>${stats.notes}</strong></div>
                <div>Saved: <strong>~${Number(stats.tokensSaved || 0).toLocaleString()}t</strong></div>
                <div>Compression: <strong>${stats.averageCompressionPct || 0}%</strong></div>
                <div>DB Size: <strong>${formatBytes(stats.database?.size || 0)}</strong></div>
              </div>
            </div>
          ` : ''}
        </div>
        <a class="pill-btn" href="/viewer">Classic viewer</a>
        <button type="button" class="pill-btn" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙'}
        </button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn">•••</button>
          ${state.moreMenuOpen ? `
            <div class="popover">
              <button type="button" class="popover-item" id="refresh-insights-btn">↻ Refresh insights now</button>
              <div class="popover-sep"></div>
              <div class="popover-label">Theme</div>
              ${(['system', 'light', 'dark'] as ThemeChoice[]).map((t) => `
                <button type="button" class="popover-item" data-theme-choice="${t}">
                  <span>${t === 'system' ? 'System' : t === 'light' ? 'Light mode' : 'Dark mode'}</span>
                  <span>${theme === t ? '✓' : ''}</span>
                </button>
              `).join('')}
              <div class="popover-sep"></div>
              <button type="button" class="popover-item" id="toggle-ids-btn">
                <span>Show IDs</span>
                <span>${state.showSpecIds ? '✓' : ''}</span>
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    </header>
  `;
}

function renderSidebar(): string {
  const o = state.overview;
  const navBtn = (view: ViewName, label: string, count?: string) => `
    <button type="button" class="nav-btn ${state.view === view ? 'active' : ''}" data-nav-view="${view}">
      <span>${escapeHtml(label)}</span>
      ${count ? `<span class="mono muted" style="font-size:11px;">${escapeHtml(count)}</span>` : ''}
    </button>
  `;
  return `
    <aside class="wv-sidebar" aria-label="Pages">
      <div>
        <div class="nav-group-label">My Focus</div>
        ${navBtn('other', 'Other', o.otherRequestsCount ? String(o.otherRequestsCount) : undefined)}
        ${navBtn('suggested', `${o.suggestedFocusCount} suggested`)}
        ${navBtn('focus-overview', 'Focus overview')}
      </div>
      <div>
        <div class="nav-group-label">Monitor</div>
        ${navBtn('my-work', 'My Work', o.movingNow.length ? String(o.movingNow.length) : undefined)}
        ${navBtn('review-stack', 'Review Stack', state.reviewStack.snapshot?.pendingCardIds.length ? String(state.reviewStack.snapshot.pendingCardIds.length) : undefined)}
      </div>
      <div>
        <div class="nav-group-label">Steer</div>
        ${navBtn('rules', 'My Rules', o.pendingRulesCount ? String(o.pendingRulesCount) : undefined)}
        ${navBtn('past-focus', 'Past focus')}
      </div>
    </aside>
  `;
}

function renderRequestCard(r: WorkRequestItem, compact = false): string {
  const statusBadge = r.status === 'working'
    ? `<span class="badge blue">Working</span>`
    : r.status === 'needs_you'
      ? `<span class="badge red">Needs you</span>`
      : r.status === 'shipped'
        ? `<span class="badge green">Shipped</span>`
        : `<span class="badge">Idle</span>`;
  return `
    <article class="card interactive" data-open-req="${escapeHtml(r.id)}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="badge purple">${escapeHtml(basename(r.project_path))}</span>
          ${r.focus_area_title ? `<span class="badge">${escapeHtml(r.focus_area_title)}</span>` : ''}
          ${state.showSpecIds ? `<span class="mono muted" style="font-size:11px;">${escapeHtml(r.id)}</span>` : ''}
        </div>
        ${statusBadge}
      </div>
      <div style="font-size:15px;font-weight:600;line-height:1.35;">${escapeHtml(r.title)}</div>
      ${!compact && r.summary ? `<div style="font-size:12.5px;color:var(--text-secondary);margin-top:5px;">${escapeHtml(r.summary.length > 180 ? r.summary.slice(0, 180) + '…' : r.summary)}</div>` : ''}
      ${!compact && r.agent_move ? `
        <div class="agent-move-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px;">
            <span class="agent-move-label" style="margin:0;">Next step</span>
            <span class="badge ${r.status === 'needs_you' ? 'red' : 'blue'}" style="font-size:10px;padding:1px 6px;">${escapeHtml(r.stage)}</span>
          </div>
          <div>${escapeHtml(r.agent_move)}</div>
        </div>
      ` : ''}
      <div class="progress-track"><div class="progress-fill ${r.status === 'shipped' ? 'shipped' : ''}" style="width:${r.progress_pct}%"></div></div>
      <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--text-muted);gap:8px;flex-wrap:wrap;">
        <span><strong style="color:var(--text-primary);">${r.progress_pct}%</strong> · ${escapeHtml(r.stage)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          ${r.status === 'working' ? `<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${escapeHtml(r.id)}">Handoff</button>` : ''}
          ${(r.status === 'needs_you' || r.status === 'idle') ? `<button type="button" class="btn sm" data-req-transition="working" data-req-id="${escapeHtml(r.id)}">Resume</button>` : ''}
          ${r.status !== 'shipped' ? `<button type="button" class="btn sm" data-req-transition="shipped" data-req-id="${escapeHtml(r.id)}">Ship</button>` : ''}
          <span>${escapeHtml(formatRelativeAge(r.started_at))}</span>
        </div>
      </div>
    </article>
  `;
}

function renderFocusAreasBlock(onlySuggested = false): string {
  const q = state.focusSearch.trim().toLowerCase();
  const list = state.overview.focusAreas.filter((f) => {
    if (onlySuggested) return f.status === 'suggested';
    if (f.status === 'done' || f.status === 'dismissed') return false;
    if (!q) return true;
    return f.title.toLowerCase().includes(q) || f.description.toLowerCase().includes(q);
  });

  if (onlySuggested) {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;font-size:24px;">Suggested focus areas <span class="badge orange" style="vertical-align:middle;">Your move</span></h1>
          <p class="muted" style="margin:4px 0 0;">Automatically grouped from your session prompts. Keep the ones you want to track.</p>
        </div>
        <span class="mono muted">${list.length} suggested</span>
      </div>
      ${list.length === 0 ? `<div class="empty-box">No pending focus area suggestions. Click "Refresh insights" in the ••• menu after running sessions.</div>` : `
        <div class="grid-2">
          ${list.map((f) => `
            <article class="card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <span class="badge orange">Suggested</span>
                <span class="mono muted" style="font-size:11.5px;">${f.requestCount} requests · asked ${f.ask_count}×</span>
              </div>
              <div style="font-size:16px;font-weight:600;">${escapeHtml(f.title)}</div>
              <div style="font-size:13px;color:var(--text-secondary);margin-top:5px;">${escapeHtml(f.description)}</div>
              ${f.quotes.length ? `
                <div class="agent-move-box" style="margin-top:10px;">
                  <div class="agent-move-label">Why it’s suggested</div>
                  <div>“${escapeHtml(f.quotes[0])}”</div>
                </div>
              ` : ''}
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
                <button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${escapeHtml(f.id)}">✓ Keep</button>
                <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${escapeHtml(f.id)}">Rename</button>
                ${state.overview.focusAreas.length > 1 ? `<button type="button" class="btn sm" data-fa-action="merge" data-fa-id="${escapeHtml(f.id)}">Merge</button>` : ''}
                <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${escapeHtml(f.id)}">Dismiss</button>
              </div>
            </article>
          `).join('')}
        </div>
      `}
    `;
  }

  return `
    <section style="margin-top:24px;">
      <div>
        <div class="sec-head">The Bigger Picture</div>
        <h2 style="margin:0;font-size:21px;">Your focus areas</h2>
        <div class="muted" style="font-size:13px;margin-top:2px;">What you’re working toward, across your agents and conversations.</div>
      </div>
      <div class="focus-toolbar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="muted" style="font-size:12.5px;">Artwork</span>
          <div class="segmented" role="group" aria-label="Artwork mode">
            ${(['full', 'compact', 'off'] as ArtworkMode[]).map((m) => {
              const label = m === 'full' ? 'Full' : m === 'compact' ? 'Compact' : 'Off';
              const active = state.artworkMode === m;
              return `<button type="button" class="${active ? 'active' : ''}" data-art-mode="${m}">${active ? '✓ ' : ''}${label}</button>`;
            }).join('')}
          </div>
        </div>
        <div>
          <label for="focus-search" class="muted" style="display:block;font-size:12px;margin-bottom:5px;">Find a focus area</label>
          <div class="focus-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input id="focus-search" class="input" type="search" value="${escapeHtml(state.focusSearch)}" placeholder="Search focus areas…" />
          </div>
        </div>
      </div>
      ${list.length === 0 ? `<div class="empty-box">No focus areas yet. Run sessions or refresh insights to cluster goals.</div>` : `
        <div class="grid-2">
          ${list.map((f) => {
            const reqLabel = `${f.requestCount} ${f.requestCount === 1 ? 'request' : 'requests'}`;
            const artHtml = renderFocusArtwork(f.artwork_key, state.artworkMode);
            const isFull = state.artworkMode === 'full';
            return `
            <article class="card interactive focus-card ${isFull ? 'full-art' : ''}" data-open-focus="${escapeHtml(f.id)}">
              ${isFull ? artHtml : ''}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-width:0;">
                <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
                  ${!isFull ? artHtml : ''}
                  <div style="min-width:0;flex:1;">
                    <div class="focus-title">${escapeHtml(f.title)}</div>
                    <div class="focus-desc">${escapeHtml(f.description)}</div>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                  ${f.workingCount ? `<span class="badge blue">${f.workingCount} working</span>` : ''}
                  <span class="badge">${reqLabel}</span>
                  <span class="muted" style="font-size:16px;line-height:1;">›</span>
                </div>
              </div>
            </article>`;
          }).join('')}
        </div>
      `}
    </section>
  `;
}

function renderMyWorkView(): string {
  const o = state.overview;
  let filtered = o.allRequests.filter((r) => {
    if (state.reqFilter === 'all') return true;
    return r.status === state.reqFilter;
  });
  if (state.reqSort === 'recent') {
    filtered = [...filtered].sort((a, b) => b.reviewed_at - a.reviewed_at);
  }
  const working = filtered.filter((r) => r.status === 'working');
  const idle = filtered.filter((r) => r.status === 'idle');
  const shipped = filtered.filter((r) => r.status === 'shipped');

  return `
    <section style="margin-bottom:20px;">
      <h2 class="sec-head"><span class="dot red"></span> Needs You · ${o.needsYou.length}</h2>
      ${o.needsYou.length === 0 ? `<div class="muted" style="font-size:13.5px;">Nothing needs you right now.</div>` : `
        <div class="grid-2">${o.needsYou.map((r) => renderRequestCard(r)).join('')}</div>
      `}
    </section>

    <section style="margin-bottom:22px;">
      <h2 class="sec-head"><span class="dot blue"></span> Moving Now · ${o.movingNow.length}</h2>
      ${o.movingNow.length === 0 ? `<div class="muted" style="font-size:13.5px;">No active sessions running at this moment.</div>` : `
        <div class="card" style="padding:4px 0;display:flex;flex-direction:column;">
          ${o.movingNow.map((r, i) => `
            <button type="button" data-open-req="${escapeHtml(r.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:10px 16px;background:transparent;border:none;${i > 0 ? 'border-top:1px solid var(--border-subtle);' : ''}cursor:pointer;text-align:left;">
              <span style="font-weight:500;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(r.title)}</span>
              <span class="mono muted" style="font-size:12px;flex-shrink:0;">${r.progress_pct}% · <span class="dot blue"></span> ${escapeHtml(formatRelativeAge(r.started_at))} ›</span>
            </button>
          `).join('')}
        </div>
      `}
    </section>

    ${renderFocusAreasBlock(false)}

    <section style="margin-top:26px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <h2 class="sec-head" style="margin:0;">All Requests</h2>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="segmented">
            ${(['cards', 'list', 'by-project'] as ReqLayout[]).map((l) => `
              <button type="button" class="${state.reqLayout === l ? 'active' : ''}" data-req-layout="${l}">${l === 'cards' ? 'Cards' : l === 'list' ? 'List' : 'By project'}</button>
            `).join('')}
          </div>
          <div class="segmented">
            <button type="button" class="${state.reqFilter === 'all' ? 'active' : ''}" data-req-filter="all">All ${o.allRequests.length}</button>
            <button type="button" class="${state.reqFilter === 'needs_you' ? 'active' : ''}" data-req-filter="needs_you">Needs you ${o.needsYou.length}</button>
            <button type="button" class="${state.reqFilter === 'working' ? 'active' : ''}" data-req-filter="working">Working ${o.movingNow.length}</button>
            <button type="button" class="${state.reqFilter === 'shipped' ? 'active' : ''}" data-req-filter="shipped">Shipped ${o.allRequests.filter((r) => r.status === 'shipped').length}</button>
          </div>
          <button type="button" class="btn sm" id="manual-refresh-btn">↻ Refresh now</button>
        </div>
      </div>

      ${state.reqLayout === 'by-project' ? (() => {
        const byProj = new Map<string, WorkRequestItem[]>();
        for (const r of filtered) {
          const key = basename(r.project_path);
          const list = byProj.get(key) || [];
          list.push(r);
          byProj.set(key, list);
        }
        return Array.from(byProj.entries()).map(([proj, items]) => `
          <div style="margin-bottom:14px;">
            <div class="sec-head">${escapeHtml(proj)} · ${items.length}</div>
            <div class="grid-2">${items.map((r) => renderRequestCard(r, false)).join('')}</div>
          </div>
        `).join('') || `<div class="empty-box">No requests match this filter.</div>`;
      })() : `
        ${working.length ? `
          <div class="${state.reqLayout === 'cards' ? 'grid-2' : 'timeline-list'}" style="display:grid;gap:10px;${state.reqLayout === 'cards' ? 'grid-template-columns:repeat(2,minmax(0,1fr));' : 'grid-template-columns:1fr;'}">
            ${working.map((r) => renderRequestCard(r, state.reqLayout === 'list')).join('')}
          </div>
        ` : ''}

        <button type="button" class="bucket-toggle" id="toggle-idle">
          <span>${state.idleExpanded ? '▾' : '▸'} <span class="dot" style="margin:0 4px;"></span> Idle</span>
          <span class="mono muted">${idle.length}</span>
        </button>
        ${state.idleExpanded && idle.length ? `
          <div style="display:grid;gap:10px;margin-top:8px;grid-template-columns:${state.reqLayout === 'cards' ? 'repeat(2,minmax(0,1fr))' : '1fr'};">
            ${idle.map((r) => renderRequestCard(r, state.reqLayout === 'list')).join('')}
          </div>
        ` : ''}

        <button type="button" class="bucket-toggle" id="toggle-shipped">
          <span>${state.shippedExpanded ? '▾' : '▸'} <span class="dot green" style="margin:0 4px;"></span> Shipped</span>
          <span class="mono muted">${shipped.length}</span>
        </button>
        ${state.shippedExpanded && shipped.length ? `
          <div style="display:grid;gap:10px;margin-top:8px;grid-template-columns:${state.reqLayout === 'cards' ? 'repeat(2,minmax(0,1fr))' : '1fr'};">
            ${shipped.map((r) => renderRequestCard(r, state.reqLayout === 'list')).join('')}
          </div>
        ` : ''}
      `}
    </section>

    <section class="card" style="margin-top:24px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
        <div class="sec-head" style="margin:0;">Build Story</div>
        <button type="button" class="btn sm" id="open-story-btn">Read the build story →</button>
      </div>
      ${(() => {
        const vel = o.buildStoryOverview?.velocity;
        return `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:12px;">
            <div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${o.needsYou.length}</div><div class="muted" style="font-size:12px;"><span class="dot red"></span> waiting on you</div></div>
            <div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${vel ? vel.sessionsThisWeek : o.allRequests.filter((r) => r.status !== 'shipped').length}</div><div class="muted" style="font-size:12px;"><span class="dot blue"></span> ${vel ? `sessions / wk (${vel.weeklyTrendPct >= 0 ? '+' : ''}${vel.weeklyTrendPct}%)` : 'still open'}</div></div>
            ${vel ? `<div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${vel.shippedThisWeek}</div><div class="muted" style="font-size:12px;"><span class="dot green"></span> shipped / wk</div></div>` : ''}
            ${vel ? `<div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${vel.filesTouchedThisWeek}</div><div class="muted" style="font-size:12px;">files touched / wk</div></div>` : ''}
          </div>
        `;
      })()}
      ${(o.buildStoryOverview?.entries || o.buildStory).slice(0, 4).map((b) => `
        <div style="display:flex;align-items:center;gap:10px;padding:4px 0;font-size:12.5px;flex-wrap:wrap;">
          <span class="mono muted" style="min-width:92px;">${escapeHtml(formatShortDate(b.entry_date))}</span>
          <span style="font-weight:500;">${escapeHtml(b.title)}</span>
          ${b.milestone ? `<span class="badge green">${escapeHtml(b.milestone)}</span>` : ''}
        </div>
      `).join('') || `<div class="muted" style="font-size:12.5px;">No build story entries yet.</div>`}
    </section>
  `;
}

function renderFocusDetailView(): string {
  const focus = state.overview.focusAreas.find((f) => f.id === state.selectedFocusId);
  if (!focus) return `<div class="empty-box">Focus area not found. <button type="button" class="btn sm" data-nav-view="my-work">Back to My Work</button></div>`;
  const linked = state.overview.allRequests.filter((r) => r.focus_area_id === focus.id);
  return `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn sm ghost" data-nav-view="focus-overview">← Focus overview</button>
    </div>
    <article class="card" style="margin-bottom:18px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span class="badge ${focus.status === 'kept' ? 'green' : 'orange'}">${escapeHtml(focus.status.toUpperCase())}</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${focus.status === 'suggested' ? `<button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${escapeHtml(focus.id)}">Keep</button>` : ''}
          <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${escapeHtml(focus.id)}">Rename</button>
          <button type="button" class="btn sm" data-fa-action="done" data-fa-id="${escapeHtml(focus.id)}">Mark Done</button>
          <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${escapeHtml(focus.id)}">Dismiss</button>
        </div>
      </div>
      <h1 style="margin:8px 0 4px;font-size:22px;">${escapeHtml(focus.title)}</h1>
      <p style="margin:0;color:var(--text-secondary);">${escapeHtml(focus.description)}</p>
      <div class="muted mono" style="font-size:12px;margin-top:10px;">${linked.length} requests · ${focus.shippedCount} shipped · asked ${focus.ask_count}×</div>
      ${focus.quotes.length ? `
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px;">
          ${focus.quotes.map((q) => `
            <div class="agent-move-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:0;">
              <span>“${escapeHtml(q)}”</span>
              <button type="button" class="btn sm" data-copy-prompt="${escapeHtml(q)}">Copy as prompt</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </article>
    <h2 class="sec-head">Linked Requests · ${linked.length}</h2>
    ${linked.length ? `<div class="grid-2">${linked.map((r) => renderRequestCard(r)).join('')}</div>` : `<div class="empty-box">No requests linked yet.</div>`}
  `;
}

function renderRulesView(): string {
  const pendingAll = state.rules.filter((r) => r.status === 'pending');
  const approved = state.rules.filter((r) => r.status === 'approved');
  const filteredPending = pendingAll.filter((r) => state.ruleStrengthFilter === 'all' || r.strength === state.ruleStrengthFilter);
  const idx = filteredPending.length ? Math.min(state.ruleCarouselIdx, filteredPending.length - 1) : 0;
  const activeRule = filteredPending[idx];
  const editing = activeRule && state.editingRuleId === activeRule.id;

  return `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px;">
      <div>
        <h1 style="margin:0;font-size:22px;">${pendingAll.length} learned rules waiting for you. ${approved.length} rules are on.</h1>
        <p class="muted" style="margin:4px 0 0;">If-then habits extracted from your prompts. Approved rules sync to MY-RULES.md and ~/.gemini/config/rules/my-rules.md.</p>
      </div>
      <button type="button" class="btn primary" id="add-rule-toggle">+ Add rule</button>
    </div>

    ${state.addRuleOpen ? `
      <form class="card" id="add-rule-form" style="margin-bottom:16px;display:grid;gap:10px;">
        <strong>Add a behavioral rule</strong>
        <input id="new-rule-when" class="input" placeholder="When (e.g. a task changes core DB or API behavior)" required />
        <input id="new-rule-then" class="input" placeholder="Then (e.g. write a failing test first and run npm run test:unit)" required />
        <div style="display:flex;gap:8px;align-items:center;">
          <select id="new-rule-scope" class="select">
            <option value="everywhere">Everywhere</option>
            ${state.projects.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(basename(p))}</option>`).join('')}
          </select>
          <button type="submit" class="btn primary sm">Save & Approve</button>
          <button type="button" class="btn sm ghost" id="cancel-add-rule">Cancel</button>
        </div>
      </form>
    ` : ''}

    <div class="rules-layout">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <strong>Needs your decision</strong>
            <span class="badge red">Your move</span>
          </div>
          <div class="segmented">
            ${(['all', 'strong', 'steady', 'light'] as RuleStrengthFilter[]).map((k) => {
              const cnt = k === 'all' ? pendingAll.length : pendingAll.filter((r) => r.strength === k).length;
              return `<button type="button" class="${state.ruleStrengthFilter === k ? 'active' : ''}" data-rule-strength="${k}">${k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)} ${cnt}</button>`;
            }).join('')}
          </div>
        </div>

        ${!activeRule ? `<div class="empty-box" style="margin-bottom:18px;">All learned rules have been decided!</div>` : `
          <article class="card" style="margin-bottom:18px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge">${escapeHtml(activeRule.scope === 'everywhere' ? 'Everywhere' : basename(activeRule.scope))}</span>
                <span class="badge ${activeRule.source === 'manual' ? 'blue' : 'amber'}">${activeRule.source === 'manual' ? 'Manual' : 'Auto-learned'}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="mono muted" style="font-size:12px;">${idx + 1} of ${filteredPending.length}</span>
                <button type="button" class="btn sm" id="rule-prev" ${idx <= 0 ? 'disabled' : ''}>‹</button>
                <button type="button" class="btn sm" id="rule-next" ${idx >= filteredPending.length - 1 ? 'disabled' : ''}>›</button>
              </div>
            </div>
            ${editing ? `
              <div style="display:grid;gap:8px;">
                <input id="edit-rule-when" class="input" value="${escapeHtml(activeRule.when_condition)}" />
                <input id="edit-rule-then" class="input" value="${escapeHtml(activeRule.then_behavior)}" />
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn sm primary" id="save-edit-rule" data-rule-id="${escapeHtml(activeRule.id)}">Save & Approve</button>
                  <button type="button" class="btn sm ghost" id="cancel-edit-rule">Cancel</button>
                </div>
              </div>
            ` : `
              <div style="font-size:13px;color:var(--text-muted);">When <span style="color:var(--text-primary);font-weight:500;">${escapeHtml(activeRule.when_condition)}</span></div>
              <div style="font-size:15.5px;font-weight:600;margin-top:4px;">Then ${escapeHtml(activeRule.then_behavior)}</div>
              <div class="muted" style="font-size:12px;margin-top:8px;">${escapeHtml(activeRule.strength)} · seen ${activeRule.repeat_count}×</div>
              ${parseQuotes(activeRule.quotes_json).slice(0, 2).map((q) => `<div class="agent-move-box">“${escapeHtml(q)}”</div>`).join('')}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;">
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn primary" data-rule-act="approve" data-rule-id="${escapeHtml(activeRule.id)}">✓ Approve</button>
                  <button type="button" class="btn" id="start-edit-rule" data-rule-id="${escapeHtml(activeRule.id)}">✎ Edit first</button>
                </div>
                <button type="button" class="btn ghost" data-rule-act="reject" data-rule-id="${escapeHtml(activeRule.id)}">✕ Reject</button>
              </div>
            `}
          </article>
        `}

        <h2 class="sec-head">Approved Rules · ${approved.length}</h2>
        ${approved.length === 0 ? `<div class="empty-box">No rules approved yet.</div>` : `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${approved.map((r) => `
              <div class="card" style="padding:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
                <div>
                  <div class="muted" style="font-size:12px;">When ${escapeHtml(r.when_condition)}</div>
                  <div style="font-weight:600;font-size:13.5px;">Then ${escapeHtml(r.then_behavior)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <span class="badge ${r.source === 'manual' ? 'blue' : 'amber'}">${r.source === 'manual' ? 'Manual' : 'Auto'}</span>
                  <span class="badge green">${escapeHtml(r.scope === 'everywhere' ? 'Everywhere' : basename(r.scope))}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>

      <aside class="card">
        <div class="mono" style="font-weight:700;font-size:13px;">MY-RULES.md</div>
        <div class="muted" style="font-size:12px;margin:4px 0 10px;">${approved.length} approved rules synced to Antigravity rules.</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button type="button" class="btn" id="preview-rules-btn">👁 Preview MY-RULES.md</button>
          <button type="button" class="btn" id="copy-rules-snippet-btn">Copy @MY-RULES.md snippet</button>
          <button type="button" class="btn primary" id="sync-rules-btn">Sync to Antigravity Rules</button>
        </div>
        ${state.syncInfo ? `
          <div class="muted mono" style="font-size:11px;margin-top:10px;word-break:break-all;">
            ${escapeHtml(state.syncInfo.myRulesPath)}<br/>
            ${escapeHtml(state.syncInfo.antigravityRulesPath)}
          </div>
        ` : ''}
      </aside>
    </div>
  `;
}

function renderPastFocusView(): string {
  const doneAreas = state.overview.focusAreas.filter((f) => f.status === 'done');
  const monthly = [...state.overview.monthlyActivity];
  if (state.pastSort === 'busiest') monthly.sort((a, b) => b.count - a.count);
  const maxCount = Math.max(1, ...monthly.map((m) => m.count));

  return `
    <section style="margin-bottom:24px;">
      <h2 class="sec-head">Done Areas · ${doneAreas.length}</h2>
      ${doneAreas.length === 0 ? `<div class="empty-box">No focus areas marked done yet. Open any focus area and click "Mark Done".</div>` : `
        <div class="grid-2">${doneAreas.map((f) => `
          <article class="card interactive" data-open-focus="${escapeHtml(f.id)}">
            <div style="font-weight:600;">${escapeHtml(f.title)}</div>
            <div class="muted" style="font-size:12px;">${escapeHtml(f.description)}</div>
          </article>
        `).join('')}</div>
      `}
    </section>

    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
        <h2 class="sec-head" style="margin:0;">Month by Month · ${monthly.length} months</h2>
        <div class="segmented">
          <button type="button" class="${state.pastSort === 'newest' ? 'active' : ''}" data-past-sort="newest">Newest first</button>
          <button type="button" class="${state.pastSort === 'busiest' ? 'active' : ''}" data-past-sort="busiest">Busiest first</button>
        </div>
      </div>
      ${monthly.length === 0 ? `<div class="empty-box">No session history yet.</div>` : monthly.map((m) => `
        <div class="bar-row">
          <span class="mono muted">${escapeHtml(m.month)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((m.count / maxCount) * 100)}%"></div></div>
          <span class="mono" style="text-align:right;">${m.count}</span>
        </div>
      `).join('')}
    </section>
  `;
}

function renderRequestDetailDrawer(): string {
  if (!state.selectedRequestId) return '';
  const d = state.requestDetail;
  const r: WorkRequestItem | undefined = d?.request;
  const focusOptions = state.overview.focusAreas.filter((f) => f.status !== 'dismissed');

  return `
    <div class="drawer-backdrop" id="req-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Request detail">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <div style="display:flex;gap:6px;align-items:center;">
            ${r ? `<span class="badge ${r.status === 'shipped' ? 'green' : r.status === 'needs_you' ? 'red' : 'blue'}">${escapeHtml(r.status.toUpperCase())}</span>` : ''}
            ${r ? `<span class="badge purple">${escapeHtml(basename(r.project_path))}</span>` : ''}
          </div>
          <button type="button" class="btn sm ghost" id="close-req-drawer">✕</button>
        </div>
        ${!d ? `<div class="muted">Loading request details...</div>` : `
          <h2 style="margin:0 0 8px;font-size:20px;">${escapeHtml(r!.title)}</h2>
          ${r!.summary ? `<p style="color:var(--text-secondary);font-size:13.5px;">${escapeHtml(r!.summary)}</p>` : ''}
          ${r!.agent_move ? `
            <div class="agent-move-box">
              <div class="agent-move-label">Agent’s move</div>
              <div>${escapeHtml(r!.agent_move)}</div>
            </div>
          ` : ''}
          <div class="progress-track"><div class="progress-fill ${r!.status === 'shipped' ? 'shipped' : ''}" style="width:${r!.progress_pct}%"></div></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:10px 0 16px;">
            <select id="move-focus-select" class="select" aria-label="Move to focus area">
              <option value="">Unassigned (Other)</option>
              ${focusOptions.map((f) => `<option value="${escapeHtml(f.id)}" ${r!.focus_area_id === f.id ? 'selected' : ''}>${escapeHtml(f.title)}</option>`).join('')}
            </select>
            <div style="display:flex;gap:6px;flex-wrap:wrap;" aria-label="State transitions">
              ${r!.status !== 'working' ? `<button type="button" class="btn sm" data-req-transition="working" data-req-id="${escapeHtml(r!.id)}">Resume Active</button>` : ''}
              ${(r!.status === 'working' || r!.status === 'idle') ? `<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${escapeHtml(r!.id)}">Human Handoff</button>` : ''}
              ${r!.status !== 'shipped' ? `<button type="button" class="btn sm primary" data-req-transition="shipped" data-req-id="${escapeHtml(r!.id)}">Mark Shipped</button>` : ''}
              ${r!.status !== 'idle' ? `<button type="button" class="btn sm ghost" data-req-transition="idle" data-req-id="${escapeHtml(r!.id)}">Move to Idle</button>` : ''}
            </div>
          </div>

          <div class="card" style="padding:12px;margin-bottom:14px;">
            <div style="font-weight:600;font-size:13px;margin-bottom:6px;">Your reply / Continue session</div>
            <textarea id="reply-prompt-box" class="textarea" rows="3" style="width:100%;" placeholder="Add follow-up instructions to copy with this session's context..."></textarea>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn sm primary" id="copy-resume-prompt">Copy context-rich resume prompt</button>
              <button type="button" class="btn sm" id="copy-cli-cmd">Copy CLI command</button>
            </div>
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="deliverables">
              <span>Deliverables (${d.deliverables?.length || 0})</span>
              <span>${state.detailOpenSections.has('deliverables') ? '▾' : '▸'}</span>
            </button>
            ${state.detailOpenSections.has('deliverables') ? `
              <div class="collapsible-body">
                ${d.deliverables?.length ? d.deliverables.map((f: string) => `<div class="mono" style="font-size:11.5px;padding:2px 0;">• ${escapeHtml(f)}</div>`).join('') : 'No changed files recorded yet.'}
              </div>
            ` : ''}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="checkpoints">
              <span>Checkpoints / Workstreams (${d.checkpoints?.length || 0})</span>
              <span>${state.detailOpenSections.has('checkpoints') ? '▾' : '▸'}</span>
            </button>
            ${state.detailOpenSections.has('checkpoints') ? `
              <div class="collapsible-body">
                ${d.checkpoints?.length ? d.checkpoints.map((c: any) => `
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <span class="badge">${escapeHtml(c.reason || 'checkpoint')}</span> <span class="mono muted">${escapeHtml(formatClockTime(c.created_at))}</span>
                    <div style="margin-top:3px;">${escapeHtml(c.summary || '')}</div>
                  </div>
                `).join('') : 'No mid-session checkpoints recorded.'}
              </div>
            ` : ''}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="story">
              <span>Build story (${d.story?.length || 0})</span>
              <span>${state.detailOpenSections.has('story') ? '▾' : '▸'}</span>
            </button>
            ${state.detailOpenSections.has('story') ? `
              <div class="collapsible-body">
                ${d.story?.length ? d.story.map((s: any) => `
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${escapeHtml(s.title)}</strong> <span class="mono muted">${escapeHtml(formatShortDate(s.entry_date))}</span>
                    <div class="muted">${escapeHtml(s.narrative || '')}</div>
                  </div>
                `).join('') : 'No build story steps yet.'}
              </div>
            ` : ''}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="records">
              <span>Latest records (${d.observations?.length || 0})</span>
              <span>${state.detailOpenSections.has('records') ? '▾' : '▸'}</span>
            </button>
            ${state.detailOpenSections.has('records') ? `
              <div class="collapsible-body">
                ${d.observations?.length ? d.observations.map((o: any) => `
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${escapeHtml(o.function_name)}</strong> <span class="mono muted">${escapeHtml(formatClockTime(o.timestamp))}</span>
                    <div class="muted">${escapeHtml(o.compressed_data || o.function_args || '')}</div>
                  </div>
                `).join('') : 'No observations yet.'}
              </div>
            ` : ''}
          </div>
        `}
      </div>
    </div>
  `;
}

function renderBuildStoryDrawer(): string {
  if (!state.buildStoryDrawerOpen) return '';
  const o = state.overview;
  const vel = o.buildStoryOverview?.velocity;
  const entries = o.buildStoryOverview?.entries || o.buildStory;
  const groups = o.buildStoryOverview?.groupedByFocus || [];
  const renderEntry = (b: BuildStoryEntry) => `
    <article class="card" style="padding:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="mono muted" style="font-size:11px;">${escapeHtml(formatShortDate(b.entry_date))} · ${escapeHtml(basename(b.project_path))}${b.files_count ? ` · ${b.files_count} files` : ''}</span>
        ${b.milestone ? `<span class="badge green">${escapeHtml(b.milestone)}</span>` : ''}
      </div>
      <div style="font-weight:600;margin:4px 0;">${escapeHtml(b.title)}</div>
      <div style="font-size:12.5px;color:var(--text-secondary);white-space:pre-wrap;">${escapeHtml(b.narrative)}</div>
    </article>
  `;
  return `
    <div class="drawer-backdrop" id="story-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Build Story">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <strong style="font-size:18px;">Build Story</strong>
          <button type="button" class="btn sm ghost" id="close-story-drawer">✕</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:16px;">
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${vel ? vel.sessionsThisWeek : o.allRequests.length}</div><div class="muted" style="font-size:12px;">sessions / wk</div></div>
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${vel ? vel.shippedThisWeek : 0}</div><div class="muted" style="font-size:12px;">shipped / wk</div></div>
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${vel ? vel.filesTouchedThisWeek : 0}</div><div class="muted" style="font-size:12px;">files touched / wk</div></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <div class="sec-head" style="margin:0;">${state.buildStoryGroupBy === 'focus' ? 'By Focus Area' : 'By Date'}</div>
          <div class="segmented">
            <button type="button" class="${state.buildStoryGroupBy === 'date' ? 'active' : ''}" data-story-group="date">By Date</button>
            <button type="button" class="${state.buildStoryGroupBy === 'focus' ? 'active' : ''}" data-story-group="focus">By Focus</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${state.buildStoryGroupBy === 'focus' && groups.length > 0
            ? groups.map((g) => `
              <div style="margin-bottom:10px;">
                <div class="sec-head" style="margin-bottom:6px;">${escapeHtml(g.focusTitle)} · ${g.entries.length}</div>
                <div style="display:flex;flex-direction:column;gap:8px;">${g.entries.map(renderEntry).join('')}</div>
              </div>
            `).join('')
            : (entries.map(renderEntry).join('') || `<div class="empty-box">No build story entries yet.</div>`)}
        </div>
      </div>
    </div>
  `;
}

function renderRulesPreviewModal(): string {
  if (!state.rulePreviewOpen || !state.syncInfo) return '';
  return `
    <div class="modal-backdrop" id="rules-preview-backdrop">
      <div class="modal" style="max-width:680px;padding:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong class="mono">MY-RULES.md Preview</strong>
          <button type="button" class="btn sm ghost" id="close-rules-preview">✕</button>
        </div>
        <pre class="console-pre" style="max-height:60vh;border-radius:8px;padding:14px;">${escapeHtml(state.syncInfo.markdown || '')}</pre>
      </div>
    </div>
  `;
}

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

function renderMainContent(): string {
  if (state.initialLoading) return renderWorkSkeleton();
  if (state.view === 'review-stack') return renderReviewStackView(state.reviewStack);
  if (state.view === 'suggested') return renderFocusAreasBlock(true);
  if (state.view === 'focus-overview') return renderFocusAreasBlock(false);
  if (state.view === 'focus-detail') return renderFocusDetailView();
  if (state.view === 'rules') return renderRulesView();
  if (state.view === 'past-focus') return renderPastFocusView();
  if (state.view === 'other') {
    const other = state.overview.allRequests.filter((r) => !r.focus_area_id);
    return `
      <h1 style="margin:0 0 6px;font-size:22px;">Other Requests</h1>
      <p class="muted" style="margin:0 0 16px;">Requests not assigned to a focus area yet.</p>
      ${other.length ? `<div class="grid-2">${other.map((r) => renderRequestCard(r)).join('')}</div>` : `<div class="empty-box">All requests are linked to focus areas.</div>`}
    `;
  }
  return renderMyWorkView();
}

function render(): void {
  appEl.innerHTML = `
    ${renderTopbar()}
    <div class="wv-layout">
      ${renderSidebar()}
      <main class="wv-main">${renderMainContent()}</main>
    </div>
    ${renderRequestDetailDrawer()}
    ${renderBuildStoryDrawer()}
    ${renderRulesPreviewModal()}
  `;
  bindEvents();
}

function bindEvents(): void {
  const projEl = document.getElementById('wv-project') as HTMLSelectElement | null;
  if (projEl) {
    projEl.onchange = () => {
      state.project = projEl.value;
      void loadAll();
    };
  }

  document.querySelectorAll<HTMLButtonElement>('[data-nav-view]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.navView as ViewName;
      setUrlView(next);
      render();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-open-req]').forEach((el) => {
    el.onclick = () => void loadRequestDetail(el.dataset.openReq || '');
  });
  document.querySelectorAll<HTMLElement>('[data-open-focus]').forEach((el) => {
    el.onclick = () => {
      state.selectedFocusId = el.dataset.openFocus || null;
      setUrlView('focus-detail');
      render();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-fa-action]').forEach((btn) => {
    btn.onclick = async (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.faId || '';
      const action = btn.dataset.faAction || '';
      let payload: any = { action };
      if (action === 'rename') {
        const title = window.prompt('New focus area title:');
        if (!title) return;
        payload.title = title;
      } else if (action === 'merge') {
        const candidates = state.overview.focusAreas.filter((f) => f.id !== id && f.status !== 'dismissed');
        if (candidates.length === 0) return;
        const promptLines = candidates.map((c, idx) => `${idx + 1}. ${c.title}`).join('\n');
        const choice = window.prompt(`Merge into which focus area? Enter number (1-${candidates.length}):\n${promptLines}`);
        const pickedIdx = Number(choice) - 1;
        if (!Number.isFinite(pickedIdx) || pickedIdx < 0 || pickedIdx >= candidates.length) return;
        payload.targetId = candidates[pickedIdx].id;
      }
      await fetch(`/api/work-view/focus/${encodeURIComponent(id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      await loadAll();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-copy-prompt]').forEach((btn) => {
    btn.onclick = () => void copyToClipboard(btn.dataset.copyPrompt || '', 'Copied prompt');
  });

  const focusSearch = document.getElementById('focus-search') as HTMLInputElement | null;
  if (focusSearch) {
    focusSearch.oninput = () => {
      state.focusSearch = focusSearch.value;
      render();
      const el = document.getElementById('focus-search') as HTMLInputElement | null;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    };
  }
  document.querySelectorAll<HTMLButtonElement>('[data-art-mode]').forEach((btn) => {
    btn.onclick = () => {
      const mode = (btn.dataset.artMode as ArtworkMode) || 'compact';
      state.artworkMode = mode;
      try { localStorage.setItem('antigravity-mem:artwork', mode); } catch { }
      render();
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-req-layout]').forEach((b) => {
    b.onclick = () => { state.reqLayout = (b.dataset.reqLayout as ReqLayout) || 'cards'; render(); };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-req-filter]').forEach((b) => {
    b.onclick = () => { state.reqFilter = (b.dataset.reqFilter as ReqFilter) || 'all'; render(); };
  });

  const idleBtn = document.getElementById('toggle-idle');
  if (idleBtn) idleBtn.onclick = () => { state.idleExpanded = !state.idleExpanded; render(); };
  const shipBtn = document.getElementById('toggle-shipped');
  if (shipBtn) shipBtn.onclick = () => { state.shippedExpanded = !state.shippedExpanded; render(); };

  const openStory = document.getElementById('open-story-btn');
  if (openStory) openStory.onclick = () => { state.buildStoryDrawerOpen = true; render(); };
  const closeStory = document.getElementById('close-story-drawer');
  if (closeStory) closeStory.onclick = () => { state.buildStoryDrawerOpen = false; render(); };
  const storyBackdrop = document.getElementById('story-drawer-backdrop');
  if (storyBackdrop) storyBackdrop.onclick = (e) => { if (e.target === storyBackdrop) { state.buildStoryDrawerOpen = false; render(); } };
  document.querySelectorAll<HTMLButtonElement>('[data-story-group]').forEach((btn) => {
    btn.onclick = () => {
      state.buildStoryGroupBy = (btn.dataset.storyGroup as 'date' | 'focus') || 'date';
      render();
    };
  });

  const closeReq = document.getElementById('close-req-drawer');
  if (closeReq) closeReq.onclick = () => { state.selectedRequestId = null; render(); };
  const reqBackdrop = document.getElementById('req-drawer-backdrop');
  if (reqBackdrop) reqBackdrop.onclick = (e) => { if (e.target === reqBackdrop) { state.selectedRequestId = null; render(); } };

  const moveSel = document.getElementById('move-focus-select') as HTMLSelectElement | null;
  if (moveSel && state.selectedRequestId) {
    moveSel.onchange = async () => {
      await fetch(`/api/work-view/requests/${encodeURIComponent(state.selectedRequestId!)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusAreaId: moveSel.value || null }),
      });
      showToast('Updated focus area');
      await loadAll();
    };
  }
  document.querySelectorAll<HTMLButtonElement>('[data-req-transition]').forEach((btn) => {
    btn.onclick = async (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.reqId || '';
      const status = btn.dataset.reqTransition || '';
      if (!id || !status) return;
      const body: Record<string, unknown> = { status };
      if (status === 'needs_you') {
        const note = window.prompt('Handoff note for yourself (optional):');
        if (note && note.trim()) body.agentMove = note.trim();
      }
      const res = await fetch(`/api/work-requests/${encodeURIComponent(id)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Transition rejected');
        return;
      }
      showToast(`Moved request to ${status.replace('_', ' ')}`);
      await loadAll();
      if (state.selectedRequestId === id) await loadRequestDetail(id);
    };
  });

  document.querySelectorAll<HTMLButtonElement>('[data-det-sec]').forEach((btn) => {
    btn.onclick = () => {
      const s = btn.dataset.detSec || '';
      if (state.detailOpenSections.has(s)) state.detailOpenSections.delete(s);
      else state.detailOpenSections.add(s);
      render();
    };
  });

  const copyResume = document.getElementById('copy-resume-prompt');
  if (copyResume && state.requestDetail?.request) {
    copyResume.onclick = () => {
      const r = state.requestDetail.request as WorkRequestItem;
      const followUp = (document.getElementById('reply-prompt-box') as HTMLTextAreaElement)?.value.trim();
      const text = [
        `Continue previous work on "${r.title}" (session ${r.session_id} in ${r.project_path}):`,
        r.summary ? `Context: ${r.summary}` : '',
        r.agent_move ? `Next step: ${r.agent_move}` : '',
        followUp ? `Follow-up: ${followUp}` : '',
      ].filter(Boolean).join('\n\n');
      void copyToClipboard(text, 'Copied resume prompt + context');
    };
  }
  const copyCli = document.getElementById('copy-cli-cmd');
  if (copyCli && state.requestDetail?.request) {
    copyCli.onclick = () => {
      const r = state.requestDetail.request as WorkRequestItem;
      const followUp = (document.getElementById('reply-prompt-box') as HTMLTextAreaElement)?.value.trim() || `Continue ${r.title}`;
      void copyToClipboard(`cd "${r.project_path}" && agy "${followUp.replace(/"/g, '\\"')}"`, 'Copied CLI resume command');
    };
  }

  // Rules view events
  document.querySelectorAll<HTMLButtonElement>('[data-rule-strength]').forEach((b) => {
    b.onclick = () => { state.ruleStrengthFilter = (b.dataset.ruleStrength as RuleStrengthFilter) || 'all'; state.ruleCarouselIdx = 0; render(); };
  });
  const rPrev = document.getElementById('rule-prev');
  if (rPrev) rPrev.onclick = () => { state.ruleCarouselIdx = Math.max(0, state.ruleCarouselIdx - 1); render(); };
  const rNext = document.getElementById('rule-next');
  if (rNext) rNext.onclick = () => { state.ruleCarouselIdx += 1; render(); };

  document.querySelectorAll<HTMLButtonElement>('[data-rule-act]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.ruleId || '';
      const action = btn.dataset.ruleAct || '';
      await fetch(`/api/work-view/rules/${encodeURIComponent(id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      showToast(action === 'approve' ? 'Rule approved & synced' : 'Rule rejected');
      await loadAll();
    };
  });

  const startEdit = document.getElementById('start-edit-rule');
  if (startEdit) startEdit.onclick = () => { state.editingRuleId = startEdit.dataset.ruleId || null; render(); };
  const cancelEdit = document.getElementById('cancel-edit-rule');
  if (cancelEdit) cancelEdit.onclick = () => { state.editingRuleId = null; render(); };
  const saveEdit = document.getElementById('save-edit-rule');
  if (saveEdit) {
    saveEdit.onclick = async () => {
      const id = saveEdit.dataset.ruleId || '';
      const whenCondition = (document.getElementById('edit-rule-when') as HTMLInputElement).value;
      const thenBehavior = (document.getElementById('edit-rule-then') as HTMLInputElement).value;
      await fetch(`/api/work-view/rules/${encodeURIComponent(id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'edit', whenCondition, thenBehavior }),
      });
      state.editingRuleId = null;
      showToast('Rule updated & synced');
      await loadAll();
    };
  }

  const addToggle = document.getElementById('add-rule-toggle');
  if (addToggle) addToggle.onclick = () => { state.addRuleOpen = !state.addRuleOpen; render(); };
  const cancelAdd = document.getElementById('cancel-add-rule');
  if (cancelAdd) cancelAdd.onclick = () => { state.addRuleOpen = false; render(); };
  const addForm = document.getElementById('add-rule-form') as HTMLFormElement | null;
  if (addForm) {
    addForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const whenCondition = (document.getElementById('new-rule-when') as HTMLInputElement).value;
      const thenBehavior = (document.getElementById('new-rule-then') as HTMLInputElement).value;
      const scope = (document.getElementById('new-rule-scope') as HTMLSelectElement).value;
      await fetch('/api/work-view/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whenCondition, thenBehavior, scope }),
      });
      state.addRuleOpen = false;
      showToast('Rule added & synced');
      await loadAll();
    };
  }

  const syncRulesBtn = document.getElementById('sync-rules-btn');
  if (syncRulesBtn) {
    syncRulesBtn.onclick = async () => {
      await fetch('/api/work-view/rules/sync', { method: 'POST' });
      showToast('Synced MY-RULES.md and ~/.gemini/config/rules/my-rules.md');
      await loadAll();
    };
  }
  const previewRulesBtn = document.getElementById('preview-rules-btn');
  if (previewRulesBtn) previewRulesBtn.onclick = () => { state.rulePreviewOpen = true; render(); };
  const closeRulesPreview = document.getElementById('close-rules-preview');
  if (closeRulesPreview) closeRulesPreview.onclick = () => { state.rulePreviewOpen = false; render(); };
  const copySnippetBtn = document.getElementById('copy-rules-snippet-btn');
  if (copySnippetBtn && state.syncInfo?.snippet) {
    copySnippetBtn.onclick = () => void copyToClipboard(state.syncInfo.snippet, 'Copied @MY-RULES.md snippet');
  }

  document.querySelectorAll<HTMLButtonElement>('[data-past-sort]').forEach((b) => {
    b.onclick = () => { state.pastSort = (b.dataset.pastSort as 'newest' | 'busiest') || 'newest'; render(); };
  });

  // Topbar popovers
  const liveBtn = document.getElementById('live-btn');
  if (liveBtn) liveBtn.onclick = (e) => { e.stopPropagation(); state.livePopoverOpen = !state.livePopoverOpen; state.statsPopoverOpen = false; state.moreMenuOpen = false; render(); };
  const statsBtn = document.getElementById('stats-btn');
  if (statsBtn) statsBtn.onclick = (e) => { e.stopPropagation(); state.statsPopoverOpen = !state.statsPopoverOpen; state.livePopoverOpen = false; state.moreMenuOpen = false; render(); };
  const moreBtn = document.getElementById('more-btn');
  if (moreBtn) moreBtn.onclick = (e) => { e.stopPropagation(); state.moreMenuOpen = !state.moreMenuOpen; state.livePopoverOpen = false; state.statsPopoverOpen = false; render(); };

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

  const toggleIds = document.getElementById('toggle-ids-btn');
  if (toggleIds) toggleIds.onclick = () => { state.showSpecIds = !state.showSpecIds; state.moreMenuOpen = false; render(); };

  const triggerRefresh = async () => {
    state.moreMenuOpen = false;
    showToast('Refreshing work insights...');
    await fetch('/api/work-view/refresh', { method: 'POST' });
    await loadAll();
    showToast('Insights refreshed');
  };
  const refreshInsightsBtn = document.getElementById('refresh-insights-btn');
  if (refreshInsightsBtn) refreshInsightsBtn.onclick = () => void triggerRefresh();
  const manualRefreshBtn = document.getElementById('manual-refresh-btn');
  if (manualRefreshBtn) manualRefreshBtn.onclick = () => void triggerRefresh();

  if (state.view === 'review-stack') {
    bindReviewStackEvents(state.reviewStack, state.project, render);
  }
}

document.addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement | null;
  if ((state.livePopoverOpen || state.statsPopoverOpen || state.moreMenuOpen) && !t?.closest('.popover-wrap')) {
    state.livePopoverOpen = false;
    state.statsPopoverOpen = false;
    state.moreMenuOpen = false;
    render();
  }
});

let loadAllTimer: number | null = null;

function scheduleLoadAll(): void {
  if (loadAllTimer !== null) clearTimeout(loadAllTimer);
  loadAllTimer = window.setTimeout(() => {
    loadAllTimer = null;
    void loadAll();
  }, 250);
}

function patchLiveStatusDom(): void {
  if (state.livePopoverOpen) {
    render();
    return;
  }
  const liveBtn = document.getElementById('live-btn');
  if (!liveBtn) return;
  const label = state.sseConnected
    ? (state.liveStatus.connectedAgents > 0
        ? `Live · ${state.liveStatus.connectedAgents} ${state.liveStatus.connectedAgents === 1 ? 'agent' : 'agents'} (${state.liveStatus.activeAgents} active)`
        : 'Live')
    : 'Reconnecting';
  liveBtn.innerHTML = `<span class="dot ${state.sseConnected ? 'green' : 'amber'}"></span> ${escapeHtml(label)}`;
}

connectSse(
  '/api/work-view/events',
  (msg) => {
    if (msg.type === 'processing_status') {
      state.isProcessing = Boolean(msg.isProcessing);
      state.queueDepth = Number(msg.queueDepth || 0);
      if (msg.liveStatus) state.liveStatus = msg.liveStatus;
      patchLiveStatusDom();
    } else if (msg.type === 'initial_load' || msg.type === 'agent_status') {
      if (msg.liveStatus) state.liveStatus = msg.liveStatus;
      patchLiveStatusDom();
    } else if (msg.type === 'work_updated' || msg.type === 'focus_updated' || msg.type === 'rules_updated' || msg.type === 'new_summary' || msg.type === 'review_stack_updated') {
      scheduleLoadAll();
    }
  },
  (connected) => {
    state.sseConnected = connected;
    patchLiveStatusDom();
  }
);

window.addEventListener('scroll', () => {
  const nextScrolled = window.scrollY > 24;
  if (nextScrolled !== state.scrolled) {
    state.scrolled = nextScrolled;
    document.querySelector('.topbar')?.classList.toggle('scrolled', nextScrolled);
  }
}, { passive: true });

document.addEventListener('keydown', (ev) => {
  if (state.view !== 'review-stack' || !state.reviewStack.snapshot) return;
  const tag = (ev.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const deck = buildReviewDeck(state.reviewStack.snapshot, state.reviewStack.focusFilter);
  const idx = deck.cards.length ? Math.max(0, Math.min(state.reviewStack.browseIndex, deck.cards.length - 1)) : 0;
  const current = state.reviewStack.mode === 'work' ? deck.pending[0] : deck.cards[idx];
  if (!current || state.reviewStack.saving) return;
  const key = ev.key.toLowerCase();
  if (key === 's' && state.reviewStack.mode === 'work') {
    void sendReviewAction(state.reviewStack, state.project, { action: 'seen', cardId: current.id }).then((res) => {
      state.reviewStack.lastUndo = res.eventId ? { type: 'single', eventId: res.eventId } : null;
      state.reviewStack.notice = 'Marked as seen.';
      render();
    });
  } else if (key === 'k' && state.reviewStack.mode === 'work') {
    void sendReviewAction(state.reviewStack, state.project, { action: 'skip', cardId: current.id }).then((res) => {
      state.reviewStack.lastUndo = res.eventId ? { type: 'single', eventId: res.eventId } : null;
      state.reviewStack.notice = 'Skipped for now.';
      render();
    });
  } else if (key === 'b') {
    const next = !state.reviewStack.snapshot.bookmarks[current.id];
    void sendReviewAction(state.reviewStack, state.project, { action: 'bookmark', cardId: current.id, saved: next }).then(() => {
      showToast(next ? 'Bookmarked card' : 'Bookmark removed');
      render();
    });
  }
});

syncFromUrl();
render();
void loadAll();
