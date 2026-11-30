const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  cs: 'csharp',
  rb: 'ruby',
  sql: 'sql',
  json: 'json',
  md: 'markdown',
  html: 'html',
  css: 'css'
};

const CATEGORY_RULES: Array<{ tag: string; keywords: string[] }> = [
  { tag: 'git', keywords: ['git ', 'git commit', 'git push', 'git diff', 'git status', 'git log'] },
  { tag: 'test', keywords: ['test', 'assert', 'spec.', '.spec', 'jest', 'mocha'] },
  { tag: 'database', keywords: ['sqlite', 'select ', 'insert into', 'update ', 'create table', 'database', '.db'] },
  { tag: 'network', keywords: ['fetch(', 'http://', 'https://', 'axios', 'api call', 'endpoint'] },
  { tag: 'file', keywords: ['edit_file', 'read_file', 'write_file', 'create_file', 'delete_file'] },
  { tag: 'build', keywords: ['npm run build', 'tsc', 'webpack', 'vite', 'compile'] }
];

const FILE_PATH_PATTERN = /(?:[\w\-./\\]+)\.(\w{1,6})\b/g;

/**
 * Deterministic keyword/pattern heuristic — no LLM call on the observation
 * capture hot path. Mirrors classifyNoteType's approach (src/core/classify.ts)
 * but returns a set of tags instead of a single label.
 */
export function extractConcepts(functionName: string, functionArgs?: unknown, compressedText?: string): string[] {
  const argsStr = functionArgs ? JSON.stringify(functionArgs) : '';
  const haystack = `${functionName} ${argsStr} ${compressedText || ''}`.toLowerCase();
  const tags = new Set<string>();

  let match: RegExpExecArray | null;
  FILE_PATH_PATTERN.lastIndex = 0;
  while ((match = FILE_PATH_PATTERN.exec(haystack)) !== null) {
    const lang = EXTENSION_TO_LANGUAGE[match[1]];
    if (lang) tags.add(lang);
  }

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      tags.add(rule.tag);
    }
  }

  return Array.from(tags).slice(0, 6);
}
