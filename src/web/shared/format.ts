export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatClockTime(epoch?: number | null): string {
  if (!epoch) return '';
  try {
    return new Date(epoch).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  } catch {
    return '';
  }
}

export function formatShortDate(epoch?: number | null): string {
  if (!epoch) return '';
  try {
    return new Date(epoch).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function formatDayKey(epoch: number): string {
  const d = new Date(epoch);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDayHeader(epoch: number): string {
  const now = new Date();
  const target = new Date(epoch);
  const todayKey = formatDayKey(now.getTime());
  const yestKey = formatDayKey(now.getTime() - 86_400_000);
  const key = formatDayKey(epoch);
  const short = target.toLocaleDateString([], { month: 'short', day: 'numeric' }).toUpperCase();
  if (key === todayKey) return `TODAY · ${short}`;
  if (key === yestKey) return `YESTERDAY · ${short}`;
  return short;
}

export function formatRelativeAge(epoch?: number | null): string {
  if (!epoch) return '';
  const diffMs = Math.max(0, Date.now() - epoch);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr`;
  const days = Math.floor(hrs / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export function formatTimestamp(epoch?: number | null, mode: 'clock' | 'relative' = 'clock'): string {
  if (!epoch) return '';
  return mode === 'relative' ? `${formatRelativeAge(epoch)} ago` : formatClockTime(epoch);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function basename(p?: string | null): string {
  if (!p) return 'AntigravityMem';
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function showToast(msg: string): void {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export async function copyToClipboard(text: string, label = 'Copied to clipboard'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(label);
  }
}

export const LOGO_SVG = `
<svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="ag-brand-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <circle cx="16" cy="16" r="13.5" stroke="url(#ag-brand-grad)" stroke-width="1.5" opacity="0.35"/>
  <ellipse cx="16" cy="16" rx="12.5" ry="4.8" stroke="url(#ag-brand-grad)" stroke-width="1.8" transform="rotate(-30 16 16)"/>
  <ellipse cx="16" cy="16" rx="12.5" ry="4.8" stroke="url(#ag-brand-grad)" stroke-width="1.8" transform="rotate(30 16 16)"/>
  <circle cx="16" cy="16" r="3.4" fill="url(#ag-brand-grad)"/>
</svg>`;
