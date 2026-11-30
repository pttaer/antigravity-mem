export type NoteType = 'decision' | 'bugfix' | 'security' | 'discovery' | 'change' | 'note';

const RULES: Array<{ type: NoteType; keywords: string[] }> = [
  { type: 'security', keywords: ['security', 'vulnerab', 'auth', 'token', 'encrypt', 'cve'] },
  { type: 'change', keywords: ['renamed', 'refactor', 'moved', 'updated', 'changed'] },
  { type: 'decision', keywords: ['decided', 'chose', 'chose to', 'trade-off', 'tradeoff', 'went with', 'picked'] },
  { type: 'discovery', keywords: ['discovered', 'found that', 'turns out', 'root cause', 'realized'] },
  { type: 'bugfix', keywords: ['fix', 'bug', 'broke', 'broken', 'crash', 'error'] }
];

/**
 * Deterministic keyword heuristic — no LLM call on the note-save hot path.
 * First matching rule wins; falls back to 'note' if nothing matches.
 */
export function classifyNoteType(annotation?: string, aiResponse?: string): NoteType {
  const text = `${annotation || ''} ${aiResponse || ''}`.toLowerCase();
  if (!text.trim()) return 'note';
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => text.includes(kw))) {
      return rule.type;
    }
  }
  return 'note';
}
