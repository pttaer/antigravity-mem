import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';

type Tab = 'feed' | 'work' | 'sessions' | 'notes' | 'rules' | 'story' | 'search';

interface OverviewData {
  activeProject: string;
  projects: string[];
  stats: {
    sessions: number;
    observations: number;
    notes: number;
    tokensSaved: number;
    averageCompressionPct: number;
  };
  settings: {
    recentLimit: number;
    summaryBudgetChars: number;
  };
  tab?: Tab;
  query?: string;
}

interface FeedItem {
  id: string;
  kind: 'observation' | 'work' | 'session' | 'note' | 'rule' | 'story' | 'index';
  ruleStatus?: string;
  title: string;
  subtitle?: string;
  body: string;
  badges?: Array<{ label: string; tone?: 'info' | 'success' | 'warning' | 'danger' }>;
  files?: string[];
  timestamp?: number;
  projectPath?: string;
}

interface FeedResponse {
  items: FeedItem[];
  total: number;
  hasMore: boolean;
  tab: Tab;
  projectPath: string;
}

const app = new App({ name: 'Antigravity Memory', version: '0.2.0' }, {});

const state = {
  projectPath: 'all',
  projects: [] as string[],
  tab: 'feed' as Tab,
  kindFilter: 'all',
  query: '',
  offset: 0,
  limit: 15,
  total: 0,
  hasMore: false,
  items: [] as FeedItem[],
  stats: null as OverviewData['stats'] | null,
  settings: { recentLimit: 5, summaryBudgetChars: 20000 },
  canMessage: false,
  canUpdateContext: false,
  canOpenLinks: false,
  hasPendingContext: false,
  selectedItems: {} as Record<string, { id: string; kind: string; title: string; body: string }>,
  loading: false,
  expandedCheckpoints: {} as Record<string, { items: any[]; index: number }>,
};

const elProject = document.getElementById('project-select') as HTMLSelectElement;
const elRefresh = document.getElementById('refresh-btn') as HTMLButtonElement;
const elSettingsBtn = document.getElementById('settings-btn') as HTMLButtonElement;
const elSettingsPanel = document.getElementById('settings-panel') as HTMLDivElement;
const elRecentInput = document.getElementById('setting-recent') as HTMLInputElement;
const elBudgetInput = document.getElementById('setting-budget') as HTMLInputElement;
const elSaveSettings = document.getElementById('save-settings-btn') as HTMLButtonElement;
const elStats = document.getElementById('stats') as HTMLDivElement;
const elStatus = document.getElementById('status-line') as HTMLDivElement;
const elSelectionBar = document.getElementById('selection-bar') as HTMLDivElement;
const elFullUiLink = document.getElementById('full-ui-link') as HTMLAnchorElement | null;
const elFeed = document.getElementById('feed-list') as HTMLDivElement;
const elPager = document.getElementById('pager') as HTMLDivElement;
const elSearchForm = document.getElementById('search-form') as HTMLFormElement;
const elSearchInput = document.getElementById('search-input') as HTMLInputElement;
const elKindFilters = document.getElementById('kind-filters') as HTMLDivElement;
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab'));

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function applyTheme(ctx?: McpUiHostContext): void {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

function setStatus(msg: string): void {
  elStatus.textContent = msg;
}

function formatTime(epoch?: number): string {
  if (!epoch) return '';
  try {
    return new Date(epoch).toLocaleString();
  } catch {
    return '';
  }
}

function toFileUri(rawPath: string, projectPath?: string): string | null {
  let p = rawPath.trim();
  if (!p) return null;
  if (p.startsWith('file://')) return p;
  if (!p.startsWith('/') && !/^[a-zA-Z]:[\\/]/.test(p)) {
    const base = projectPath && projectPath !== 'all' ? projectPath : (state.projectPath !== 'all' ? state.projectPath : '');
    if (!base) return null;
    p = `${base.replace(/[\\/]+$/, '')}/${p.replace(/^[\\/]+/, '')}`;
  }
  const normalized = p.replace(/\\/g, '/');
  return /^[a-zA-Z]:\//.test(normalized) ? `file:///${normalized}` : `file://${normalized}`;
}

function renderStats(): void {
  if (!state.stats) {
    elStats.innerHTML = '';
    return;
  }
  const s = state.stats;
  const parts = [
    `<span><strong>${escapeHtml(s.sessions.toLocaleString())}</strong> sessions</span>`,
    `<span><strong>${escapeHtml(s.observations.toLocaleString())}</strong> observations</span>`,
    `<span><strong>${escapeHtml(s.notes.toLocaleString())}</strong> notes</span>`,
    `<span><strong>~${escapeHtml(s.tokensSaved.toLocaleString())}</strong> tokens saved (${escapeHtml(String(s.averageCompressionPct))}%)</span>`,
  ];
  elStats.innerHTML = parts.join('<span aria-hidden="true">·</span>');
}

function renderProjects(): void {
  const options = ['all', ...state.projects.filter((p) => p && p !== 'all')];
  if (state.projectPath && !options.includes(state.projectPath)) {
    options.push(state.projectPath);
  }
  elProject.innerHTML = options
    .map((p) => {
      const label = p === 'all' ? 'All Projects' : (p.split(/[\\/]/).filter(Boolean).pop() || p);
      return `<option value="${escapeHtml(p)}" title="${escapeHtml(p)}">${escapeHtml(label)}</option>`;
    })
    .join('');
  elProject.value = state.projectPath;
}

function renderTabs(): void {
  for (const btn of tabButtons) {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  }
  if (elKindFilters) {
    if (state.tab !== 'feed') {
      elKindFilters.innerHTML = '';
    } else {
      const kinds = ['all', 'discovery', 'change', 'bugfix', 'feature', 'decision'];
      elKindFilters.innerHTML = kinds
        .map((k) => `<button type="button" class="tab ${state.kindFilter === k ? 'active' : ''}" data-kind-filter="${k}" style="padding:3px 8px;font-size:11px;">${k[0].toUpperCase() + k.slice(1)}</button>`)
        .join('');
    }
  }
}

function renderSelectionBar(): void {
  if (!elSelectionBar) return;
  const count = Object.keys(state.selectedItems).length;
  if (!state.canUpdateContext || (count === 0 && !state.hasPendingContext)) {
    elSelectionBar.classList.remove('open');
    elSelectionBar.innerHTML = '';
    return;
  }
  elSelectionBar.classList.add('open');
  elSelectionBar.innerHTML = `
    <span>${count > 0 ? `<strong>${count}</strong> selected` : 'Context attached to next message'}</span>
    <div class="controls">
      ${count > 0 ? `<button type="button" class="primary" data-sel-action="attach-selected">Attach Selected (${count})</button>` : ''}
      ${count > 0 ? `<button type="button" data-sel-action="clear-selection">Unselect</button>` : ''}
      ${state.hasPendingContext ? `<button type="button" data-sel-action="clear-context">Clear Context</button>` : ''}
    </div>
  `;
}

function renderFeed(): void {
  if (state.items.length === 0) {
    elFeed.innerHTML = `<div class="empty">${state.loading ? 'Loading...' : 'No memory items found for this filter.'}</div>`;
    elPager.innerHTML = '';
    return;
  }

  elFeed.innerHTML = state.items.map((item, idx) => {
    const badges = (item.badges || [])
      .map((b) => `<span class="badge ${escapeHtml(b.tone || '')}">${escapeHtml(b.label)}</span>`)
      .join('');
    const files = (item.files || []).slice(0, 6)
      .map((f) => `<button type="button" class="file-chip" data-file="${escapeHtml(f)}" data-idx="${idx}">${escapeHtml(f)}</button>`)
      .join('');
    const actions: string[] = [];
    if (item.kind === 'rule' && item.ruleStatus === 'pending') {
      actions.push(`<button type="button" class="primary" data-action="rule-approve" data-idx="${idx}">Approve</button>`);
      actions.push(`<button type="button" data-action="rule-reject" data-idx="${idx}">Reject</button>`);
    }
    if (item.kind === 'session') {
      const hasOpen = Boolean(state.expandedCheckpoints[item.id]);
      actions.push(`<button type="button" data-action="toggle-checkpoints" data-idx="${idx}">${hasOpen ? 'Hide Turns' : 'Turns'}</button>`);
    }
    if (state.canUpdateContext) {
      actions.push(`<button type="button" data-action="context" data-idx="${idx}">Attach to Next Message</button>`);
    }
    if (state.canMessage) {
      actions.push(`<button type="button" data-action="ask" data-idx="${idx}">Ask in Chat</button>`);
      actions.push(`<button type="button" data-action="new-chat" data-idx="${idx}">New Chat</button>`);
    }
    const isSelected = Boolean(state.selectedItems[item.id]);

    const chkState = item.kind === 'session' ? state.expandedCheckpoints[item.id] : undefined;
    let chkHtml = '';
    if (chkState) {
      if (chkState.items.length === 0) {
        chkHtml = `<div class="card-meta" style="margin-top:8px;">No turn checkpoints recorded for this session.</div>`;
      } else {
        const cIdx = Math.max(0, Math.min(chkState.index, chkState.items.length - 1));
        const activeChk = chkState.items[cIdx];
        chkHtml = `
          <div style="margin-top:8px;padding:8px;border-radius:6px;background:var(--bg-tertiary);border:1px solid var(--border-primary);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
              <span class="card-meta">Turn ${escapeHtml(String(activeChk.prompt_number || cIdx + 1))} / ${chkState.items.length} · ${escapeHtml(String(activeChk.reason || 'turn'))} · ${escapeHtml(formatTime(activeChk.created_at))}</span>
              <span style="display:flex;gap:4px;">
                <button type="button" data-action="chk-prev" data-idx="${idx}" ${cIdx <= 0 ? 'disabled' : ''}>‹</button>
                <button type="button" data-action="chk-next" data-idx="${idx}" ${cIdx >= chkState.items.length - 1 ? 'disabled' : ''}>›</button>
              </span>
            </div>
            <div class="card-body">${escapeHtml(String(activeChk.summary || ''))}</div>
          </div>
        `;
      }
    }

    return `
      <div class="card">
        <div class="card-head">
          <div class="card-title-row">
            ${state.canUpdateContext ? `<input type="checkbox" class="select-cb" data-select-idx="${idx}" aria-label="Select ${escapeHtml(item.title)}" ${isSelected ? 'checked' : ''} />` : ''}
            <div class="card-title">${escapeHtml(item.title)}</div>
          </div>
          <div class="badges">${badges}</div>
        </div>
        ${item.subtitle || item.timestamp ? `<div class="card-meta">${escapeHtml([item.subtitle, formatTime(item.timestamp)].filter(Boolean).join(' · '))}</div>` : ''}
        ${item.body ? `<div class="card-body">${escapeHtml(item.body)}</div>` : ''}
        ${files ? `<div class="chips">${files}</div>` : ''}
        ${chkHtml}
        ${actions.length ? `<div class="card-actions">${actions.join('')}</div>` : ''}
      </div>
    `;
  }).join('');

  const start = state.offset + 1;
  const end = state.offset + state.items.length;
  elPager.innerHTML = `
    <span>Showing ${start}–${end}${state.total ? ` of ${state.total}` : ''}</span>
    <div class="controls">
      <button type="button" id="prev-page" ${state.offset === 0 ? 'disabled' : ''}>Prev</button>
      <button type="button" id="next-page" ${!state.hasMore ? 'disabled' : ''}>Next</button>
    </div>
  `;
}

function applyOverview(data: OverviewData): void {
  if (data.activeProject) state.projectPath = data.activeProject;
  if (Array.isArray(data.projects)) state.projects = data.projects;
  if (data.stats) state.stats = data.stats;
  if (data.settings) {
    state.settings = data.settings;
    elRecentInput.value = String(data.settings.recentLimit);
    elBudgetInput.value = String(data.settings.summaryBudgetChars);
  }
  if (data.tab) state.tab = data.tab;
  if (typeof data.query === 'string') {
    state.query = data.query;
    elSearchInput.value = data.query;
  }
  renderProjects();
  renderStats();
  renderTabs();
}

async function loadOverview(): Promise<void> {
  const res = await app.callServerTool({
    name: 'memory_app_overview',
    arguments: { projectPath: state.projectPath },
  });
  if (!res.isError && res.structuredContent) {
    applyOverview(res.structuredContent as unknown as OverviewData);
  }
}

async function loadFeed(): Promise<void> {
  state.loading = true;
  setStatus('Loading...');
  try {
    const res = await app.callServerTool({
      name: 'memory_app_feed',
      arguments: {
        projectPath: state.projectPath,
        tab: state.tab,
        kind: state.tab === 'feed' ? state.kindFilter : undefined,
        query: state.query || undefined,
        offset: state.offset,
        limit: state.limit,
      },
    });
    if (res.isError) {
      setStatus('Failed to load memory feed.');
      return;
    }
    const data = res.structuredContent as unknown as FeedResponse | undefined;
    if (data) {
      state.items = data.items || [];
      state.total = data.total ?? state.items.length;
      state.hasMore = Boolean(data.hasMore);
      setStatus(`Ready (${state.projectPath === 'all' ? 'All projects' : state.projectPath})`);
    }
  } catch (err: any) {
    setStatus(`Error: ${err?.message || String(err)}`);
  } finally {
    state.loading = false;
    renderFeed();
  }
}

async function refreshAll(): Promise<void> {
  await loadOverview();
  await loadFeed();
}

const AuxPaneResponseSchema = {
  '~standard': {
    version: 1 as const,
    vendor: 'antigravity-memory',
    validate: (value: unknown) => {
      if (!value || typeof value !== 'object') {
        return { value: {} as { isError?: boolean } };
      }
      return { value: value as { isError?: boolean } };
    },
  },
};

async function syncAttachedContext(): Promise<number> {
  const selected = Object.values(state.selectedItems);
  if (selected.length === 0) {
    await app.updateModelContext({ content: [] });
    state.hasPendingContext = false;
    return 0;
  }
  const combined = selected
    .map((s) => `[Memory ${s.kind}: ${s.title} (${s.id})]\n${s.body}`)
    .join('\n\n---\n\n');
  await app.updateModelContext({ content: [{ type: 'text', text: combined }] });
  state.hasPendingContext = true;
  return selected.length;
}

elFeed.addEventListener('click', async (ev) => {
  const target = ev.target as HTMLElement | null;
  if (!target) return;

  const fileAttr = target.getAttribute('data-file');
  if (fileAttr) {
    const idx = Number(target.getAttribute('data-idx'));
    const item = state.items[idx];
    const uri = toFileUri(fileAttr, item?.projectPath);
    if (!uri) {
      setStatus(`Cannot resolve file URI for ${fileAttr}`);
      return;
    }
    try {
      const res = await app.request(
        { method: 'com.google.antigravity/toggle-aux-pane', params: { tabType: 'fileView', uri } },
        AuxPaneResponseSchema as any,
      );
      if (res.isError) {
        setStatus(`Side pane unavailable for ${fileAttr}`);
      }
    } catch {
      setStatus(`Host does not support opening side-pane files here`);
    }
    return;
  }

  const action = target.getAttribute('data-action');
  if (!action) return;
  const idx = Number(target.getAttribute('data-idx'));
  const item = state.items[idx];
  if (!item) return;

  if (action === 'rule-approve' || action === 'rule-reject') {
    const ruleAction = action === 'rule-approve' ? 'approve' : 'reject';
    const res = await app.callServerTool({
      name: 'memory_app_rule_action',
      arguments: { ruleId: item.id, action: ruleAction },
    });
    if (!res.isError) {
      setStatus(`Rule ${ruleAction}d and synced.`);
      await loadFeed();
    }
    return;
  }

  if (action === 'toggle-checkpoints') {
    if (state.expandedCheckpoints[item.id]) {
      delete state.expandedCheckpoints[item.id];
      renderFeed();
      return;
    }
    const res = await app.callServerTool({
      name: 'memory_app_session_checkpoints',
      arguments: { sessionId: item.id },
    });
    const payload = res.structuredContent as { checkpoints?: any[] } | undefined;
    const list = Array.isArray(payload?.checkpoints) ? payload!.checkpoints : [];
    state.expandedCheckpoints[item.id] = { items: list, index: Math.max(0, list.length - 1) };
    renderFeed();
    return;
  }

  if (action === 'chk-prev' || action === 'chk-next') {
    const chk = state.expandedCheckpoints[item.id];
    if (chk) {
      chk.index = action === 'chk-prev'
        ? Math.max(0, chk.index - 1)
        : Math.min(chk.items.length - 1, chk.index + 1);
      renderFeed();
    }
    return;
  }

  if (action === 'context' && state.canUpdateContext) {
    state.selectedItems[item.id] = { id: item.id, kind: item.kind, title: item.title, body: item.body };
    const count = await syncAttachedContext();
    renderSelectionBar();
    renderFeed();
    setStatus(`Attached "${item.title}" (${count} item(s) in context).`);
  } else if (action === 'ask' && state.canMessage) {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: `Follow up on memory item ${item.id} (${item.title}):\n${item.body.slice(0, 800)}` }],
    });
    setStatus(`Sent follow-up for "${item.title}" to conversation.`);
  } else if (action === 'new-chat' && state.canMessage) {
    const res = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: `Continue work on ${item.kind} "${item.title}" (${item.id}):\n${item.body.slice(0, 1200)}` }],
      _meta: { 'com.google.antigravity/message': { target: 'new' } },
    } as any);
    const newId = (res as any)?._meta?.['com.google.antigravity/message']?.conversationId;
    setStatus(newId ? `Started new chat (${String(newId).slice(0, 8)}…) for "${item.title}".` : `Started new chat for "${item.title}".`);
  }
});

elFeed.addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement | null;
  if (!input || !input.hasAttribute('data-select-idx')) return;
  const idx = Number(input.getAttribute('data-select-idx'));
  const item = state.items[idx];
  if (!item) return;
  if (input.checked) {
    state.selectedItems[item.id] = { id: item.id, kind: item.kind, title: item.title, body: item.body };
  } else {
    delete state.selectedItems[item.id];
  }
  renderSelectionBar();
});

if (elSelectionBar) {
  elSelectionBar.addEventListener('click', async (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-sel-action]');
    const selAction = btn?.getAttribute('data-sel-action');
    if (!selAction) return;
    if (selAction === 'clear-selection') {
      state.selectedItems = {};
      renderSelectionBar();
      renderFeed();
    } else if (selAction === 'clear-context' && state.canUpdateContext) {
      await app.updateModelContext({ content: [] });
      state.hasPendingContext = false;
      renderSelectionBar();
      setStatus('Cleared attached context.');
    } else if (selAction === 'attach-selected' && state.canUpdateContext) {
      const count = await syncAttachedContext();
      if (count === 0) return;
      renderSelectionBar();
      setStatus(`Attached ${count} memory item(s) to next message context.`);
    }
  });
}

if (elFullUiLink) {
  elFullUiLink.addEventListener('click', (ev) => {
    if (!state.canOpenLinks) return;
    ev.preventDefault();
    void app.openLink({ url: elFullUiLink.href }).catch(() => {
      setStatus('Could not open Full UI link.');
    });
  });
}

elPager.addEventListener('click', (ev) => {
  const id = (ev.target as HTMLElement | null)?.id;
  if (id === 'prev-page' && state.offset > 0) {
    state.offset = Math.max(0, state.offset - state.limit);
    void loadFeed();
  } else if (id === 'next-page' && state.hasMore) {
    state.offset += state.limit;
    void loadFeed();
  }
});

elProject.addEventListener('change', () => {
  state.projectPath = elProject.value;
  state.offset = 0;
  state.selectedItems = {};
  renderSelectionBar();
  void refreshAll();
});

elRefresh.addEventListener('click', () => {
  void refreshAll();
});

elSettingsBtn.addEventListener('click', () => {
  elSettingsPanel.classList.toggle('open');
});

elSaveSettings.addEventListener('click', async () => {
  const recentLimit = Number(elRecentInput.value);
  const summaryBudgetChars = Number(elBudgetInput.value);
  const res = await app.callServerTool({
    name: 'memory_app_update_settings',
    arguments: { recentLimit, summaryBudgetChars },
  });
  if (!res.isError) {
    setStatus('Settings saved.');
    elSettingsPanel.classList.remove('open');
    await loadOverview();
  }
});

for (const btn of tabButtons) {
  btn.addEventListener('click', () => {
    const nextTab = (btn.dataset.tab || 'feed') as Tab;
    state.tab = nextTab;
    state.offset = 0;
    renderTabs();
    void loadFeed();
  });
}

if (elKindFilters) {
  elKindFilters.addEventListener('click', (ev) => {
    const k = (ev.target as HTMLElement | null)?.getAttribute('data-kind-filter');
    if (!k) return;
    state.kindFilter = k;
    state.offset = 0;
    renderTabs();
    void loadFeed();
  });
}

elSearchForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  state.query = elSearchInput.value.trim();
  state.tab = state.query ? 'search' : 'feed';
  state.offset = 0;
  renderTabs();
  void loadFeed();
});

// Register all handlers before connect() so initial tool input/result aren't missed.
app.ontoolinput = ({ arguments: args }) => {
  if (typeof args?.projectPath === 'string' && args.projectPath.trim()) {
    state.projectPath = args.projectPath;
  }
  if (typeof args?.tab === 'string') {
    state.tab = args.tab as Tab;
  }
  if (typeof args?.query === 'string') {
    state.query = args.query;
    elSearchInput.value = args.query;
  }
  renderTabs();
};

app.ontoolresult = (result) => {
  if (result.structuredContent) {
    applyOverview(result.structuredContent as unknown as OverviewData);
    void loadFeed();
  }
};

app.ontoolcancelled = () => {
  setStatus('Request cancelled.');
};

app.onhostcontextchanged = (ctx) => {
  applyTheme(ctx);
};

async function init(): Promise<void> {
  await app.connect();
  applyTheme(app.getHostContext());
  const caps = app.getHostCapabilities();
  state.canMessage = Boolean(caps?.message);
  state.canUpdateContext = Boolean(caps?.updateModelContext);
  state.canOpenLinks = Boolean(caps?.openLinks);
  renderSelectionBar();
  await refreshAll();
}

init().catch((err) => {
  setStatus(`Initialization error: ${err?.message || String(err)}`);
});
