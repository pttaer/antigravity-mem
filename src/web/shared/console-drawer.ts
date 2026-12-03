import { ICONS, escapeHtml } from './format';

export function mountConsoleDrawer(container: HTMLElement): void {
  let open = false;
  let autoRefresh = true;
  let levelFilter = 'ALL';
  let logsText = '';
  let timer: number | null = null;

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'console-fab';
  fab.title = 'Open memory logs';
  fab.setAttribute('aria-label', 'Open memory logs');
  fab.innerHTML = ICONS.terminal;

  const drawer = document.createElement('div');
  drawer.className = 'console-drawer';
  drawer.style.display = 'none';

  async function loadLogs(): Promise<void> {
    try {
      const res = await fetch('/api/logs');
      const data = await res.json();
      logsText = data.logs || '';
      renderDrawer();
    } catch { }
  }

  function renderDrawer(): void {
    const lines = logsText
      ? logsText.split('\n').filter((line) => levelFilter === 'ALL' || line.includes(`[${levelFilter}]`))
      : [];
    drawer.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0.5rem 0.875rem;border-bottom:1px solid var(--border-subtle);background:var(--bg-elevated);">
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <strong style="font-size:0.7812rem;">Daemon Console Logs</strong>
          ${['ALL', 'INFO', 'DEBUG', 'WARN', 'ERROR'].map((lvl) => `
            <button type="button" class="pill-btn btn sm ${levelFilter === lvl ? 'active' : ''}" data-log-lvl="${lvl}">${lvl}</button>
          `).join('')}
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <label style="display:inline-flex;align-items:center;gap:0.3125rem;font-size:0.75rem;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="console-auto" ${autoRefresh ? 'checked' : ''} /> Auto-refresh
          </label>
          <button type="button" class="btn sm" id="console-refresh">Refresh</button>
          <button type="button" class="btn sm" id="console-clear">Clear</button>
          <button type="button" class="btn sm ghost" id="console-close">✕</button>
        </div>
      </div>
      <pre class="console-pre">${lines.length ? escapeHtml(lines.join('\n')) : 'No matching log lines yet.'}</pre>
    `;

    drawer.querySelectorAll<HTMLButtonElement>('[data-log-lvl]').forEach((btn) => {
      btn.onclick = () => {
        levelFilter = btn.dataset.logLvl || 'ALL';
        renderDrawer();
      };
    });
    const autoEl = drawer.querySelector<HTMLInputElement>('#console-auto');
    if (autoEl) {
      autoEl.onchange = () => { autoRefresh = autoEl.checked; };
    }
    const refBtn = drawer.querySelector<HTMLButtonElement>('#console-refresh');
    if (refBtn) refBtn.onclick = () => void loadLogs();
    const clrBtn = drawer.querySelector<HTMLButtonElement>('#console-clear');
    if (clrBtn) {
      clrBtn.onclick = async () => {
        await fetch('/api/logs/clear', { method: 'POST' });
        logsText = '';
        renderDrawer();
      };
    }
    const clsBtn = drawer.querySelector<HTMLButtonElement>('#console-close');
    if (clsBtn) clsBtn.onclick = () => toggle(false);
    const pre = drawer.querySelector<HTMLElement>('.console-pre');
    if (pre) pre.scrollTop = pre.scrollHeight;
  }

  function toggle(next?: boolean): void {
    open = next ?? !open;
    drawer.style.display = open ? 'flex' : 'none';
    if (open) {
      void loadLogs();
      if (timer === null) {
        timer = window.setInterval(() => {
          if (open && autoRefresh) void loadLogs();
        }, 2500);
      }
    }
  }

  fab.onclick = () => toggle();
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && open) toggle(false);
  });
  container.appendChild(fab);
  container.appendChild(drawer);
}
