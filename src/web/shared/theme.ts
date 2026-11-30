export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'antigravity-mem:theme';

export function getThemeChoice(): ThemeChoice {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch { }
  return 'system';
}

export function applyThemeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch { }
  const resolved = choice === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : choice;
  document.documentElement.setAttribute('data-theme', resolved);
}

export function initTheme(): ThemeChoice {
  const choice = getThemeChoice();
  applyThemeChoice(choice);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getThemeChoice() === 'system') applyThemeChoice('system');
  });
  return choice;
}
