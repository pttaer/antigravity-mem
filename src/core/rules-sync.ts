import fs from 'fs';
import os from 'os';
import path from 'path';
import type { BehavioralRule, MemoryDatabase } from './database';

export interface RulesSyncResult {
  myRulesPath: string;
  antigravityRulesPath: string;
  count: number;
  markdown: string;
  snippet: string;
}

/**
 * Formats approved behavioral rules into clean, human-editable markdown
 * grouped by scope (Everywhere vs per-project).
 */
export function renderMyRulesMarkdown(rules: BehavioralRule[]): string {
  const lines: string[] = [
    '# Antigravity Memory — My Rules',
    '',
    '> Auto-generated from approved behavioral rules in Antigravity Memory.',
    '> Edit in the My Rules dashboard (`http://127.0.0.1:37788/?view=rules`) or re-sync anytime.',
    '',
  ];

  if (rules.length === 0) {
    lines.push('_No approved rules yet. Approve learned rules or add your own in My Rules._', '');
    return lines.join('\n');
  }

  const everywhere = rules.filter((r) => !r.scope || r.scope === 'everywhere');
  const scoped = new Map<string, BehavioralRule[]>();
  for (const r of rules) {
    if (r.scope && r.scope !== 'everywhere') {
      const list = scoped.get(r.scope) || [];
      list.push(r);
      scoped.set(r.scope, list);
    }
  }

  if (everywhere.length > 0) {
    lines.push('## Everywhere', '');
    for (const r of everywhere) {
      lines.push(`- **When** ${r.when_condition} → **Then** ${r.then_behavior}`);
    }
    lines.push('');
  }

  for (const [scope, group] of scoped.entries()) {
    const label = path.basename(scope) || scope;
    lines.push(`## Project: ${label} (\`${scope}\`)`, '');
    for (const r of group) {
      lines.push(`- **When** ${r.when_condition} → **Then** ${r.then_behavior}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Persists approved behavioral rules to `~/.antigravity-mem/MY-RULES.md` and
 * syncs them into Antigravity's native rules folder (`~/.gemini/config/rules/my-rules.md`).
 */
export function syncApprovedRules(
  db: MemoryDatabase,
  dataDir: string,
  antigravityRulesPath: string = process.env.ANTIGRAVITY_MEM_RULES_PATH || path.join(os.homedir(), '.gemini', 'config', 'rules', 'my-rules.md')
): RulesSyncResult {
  const approved = db.getApprovedBehavioralRules();
  const markdown = renderMyRulesMarkdown(approved);

  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const myRulesPath = path.join(dataDir, 'MY-RULES.md');
  fs.writeFileSync(myRulesPath, markdown, 'utf-8');

  const agyDir = path.dirname(antigravityRulesPath);
  if (!fs.existsSync(agyDir)) fs.mkdirSync(agyDir, { recursive: true });
  fs.writeFileSync(antigravityRulesPath, markdown, 'utf-8');

  const snippet = `# Load Antigravity Memory personal rules\n@${myRulesPath.replace(/\\/g, '/')}`;

  return {
    myRulesPath,
    antigravityRulesPath,
    count: approved.length,
    markdown,
    snippet,
  };
}
