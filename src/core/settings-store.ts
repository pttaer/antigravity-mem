import fs from 'fs';
import path from 'path';

export interface PersistedSettings {
  recentLimit: number;
  summaryBudgetChars: number;
  injectApprovedRules: boolean;
  autoFilterNoise: boolean;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  recentLimit: 3,
  summaryBudgetChars: 20000,
  injectApprovedRules: true,
  autoFilterNoise: true,
};

function settingsPath(dataDir: string): string {
  return path.join(dataDir, 'settings.json');
}

export function loadSettings(dataDir: string): PersistedSettings {
  try {
    const raw = fs.readFileSync(settingsPath(dataDir), 'utf-8');
    const parsed = JSON.parse(raw);
    const recentLimit = Number(parsed.recentLimit);
    const summaryBudgetChars = Number(parsed.summaryBudgetChars);
    return {
      recentLimit: Number.isFinite(recentLimit) && recentLimit >= 1 ? recentLimit : DEFAULT_SETTINGS.recentLimit,
      summaryBudgetChars: Number.isFinite(summaryBudgetChars) && summaryBudgetChars >= 1000 ? summaryBudgetChars : DEFAULT_SETTINGS.summaryBudgetChars,
      injectApprovedRules: typeof parsed.injectApprovedRules === 'boolean' ? parsed.injectApprovedRules : DEFAULT_SETTINGS.injectApprovedRules,
      autoFilterNoise: typeof parsed.autoFilterNoise === 'boolean' ? parsed.autoFilterNoise : DEFAULT_SETTINGS.autoFilterNoise,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(dataDir: string, settings: PersistedSettings): void {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settingsPath(dataDir), JSON.stringify(settings, null, 2) + '\n');
}
