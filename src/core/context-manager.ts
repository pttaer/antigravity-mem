import * as path from 'path';
import { MemoryDatabase, Session, Note, NoteWithSession, Observation } from './database';

export interface BuildContextOptions {
  projectPath: string;
  currentPrompt?: string;
  recentLimit?: number;
  searchLimit?: number;
  injectApprovedRules?: boolean;
  excludeSessionId?: string;
  currentSessionId?: string;
  mode?: 'start' | 'full';
}

/**
 * Agent bookkeeping and self-referential memory tools that add noise without
 * meaningful project history when captured via passive PostToolUse hooks.
 */
export const NOISE_TOOLS = new Set<string>([
  'update_focus',
  'update_steps',
  'manage_task',
  'memory_session_start',
  'memory_get_or_start_session',
  'memory_app_overview',
  'memory_app_feed',
  'memory_app_update_settings',
  'memory_app_work',
  'memory_app_rules',
  'memory_open_viewer',
  'memory_list_sessions',
  'memory_session_status',
  'memory_search_index',
  'memory_timeline',
  'memory_get_observations',
  'memory_get_notes',
  'memory_get_session',
]);

const GENERIC_PLACEHOLDER_TITLES = new Set<string>([
  'read file',
  'edited file',
  'searched codebase',
  'ran command',
  'call_mcp_tool',
]);

export function safeParseJson(raw?: string): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function compactText(text: string, max = 90): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

export function isNoiseTool(fn: string, argsStr?: string): boolean {
  const normalizedFn = (fn || '').trim();
  if (NOISE_TOOLS.has(normalizedFn)) return true;
  if (normalizedFn === 'call_mcp_tool') {
    const args = safeParseJson(argsStr);
    if (typeof args?.ToolName === 'string' && NOISE_TOOLS.has(args.ToolName.trim())) {
      return true;
    }
  }
  return false;
}

/**
 * Converts raw tool identifiers (including `mcp_<server>_<action>` and
 * `call_mcp_tool`) into readable titles with file/query/tool context.
 */
export function formatToolTitle(
  fn: string,
  argsStr?: string,
  filesModified: string[] = [],
  filesRead: string[] = []
): string {
  const args = safeParseJson(argsStr);
  const target = filesModified[0] || filesRead[0];
  const base = target ? path.basename(target) : '';
  const lower = fn.toLowerCase();

  if (lower === 'call_mcp_tool') {
    const server = typeof args?.ServerName === 'string' ? args.ServerName.trim() : '';
    const tool = typeof args?.ToolName === 'string' ? args.ToolName.trim() : '';
    const label = [server, tool].filter(Boolean).join('.');
    const inner = typeof args?.Arguments === 'object' && args.Arguments
      ? args.Arguments
      : (typeof args?.Arguments === 'string' ? safeParseJson(args.Arguments) : null);
    const hint = inner?.query || inner?.sessionId || inner?.anchorId || inner?.projectPath || (Array.isArray(inner?.ids) ? inner.ids[0] : undefined);
    if (label && hint) return `MCP ${label}: ${compactText(String(hint), 50)}`;
    return label ? `MCP ${label}` : 'call_mcp_tool';
  }

  if (lower.startsWith('mcp_')) {
    const parts = fn.slice(4).split('_');
    const serverLabel = parts.length > 2
      ? parts.slice(0, 2).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : (parts[0] ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) : 'MCP');
    const action = parts.length > 2 ? parts.slice(2).join('_') : parts.slice(1).join('_') || fn;
    const hint = args?.toolSummary || args?.url || args?.query || args?.uid;
    return hint
      ? `${serverLabel}: ${compactText(String(hint), 65)}`
      : `${serverLabel}: ${action}`;
  }

  if (lower.includes('read') || lower === 'view_file') {
    const range = args?.StartLine && args?.EndLine ? ` (L${args.StartLine}–L${args.EndLine})` : '';
    return base ? `Read ${base}${range}` : `Read file`;
  }
  if (lower.includes('write') || lower.includes('edit') || lower.includes('replace')) {
    return base ? `Edited ${base}` : `Edited file`;
  }
  if (lower.includes('search') || lower.includes('grep') || lower.includes('find')) {
    const q = args?.Query || args?.query || args?.Pattern || args?.pattern || args?.SearchPath || args?.SearchDirectory || args?.Path || args?.path;
    return q ? `Searched ${compactText(String(q), 55)}` : `Searched codebase`;
  }
  if (lower.includes('run') || lower.includes('command')) {
    const hint = args?.toolSummary || args?.CommandLine || args?.command;
    return hint ? `Ran ${compactText(String(hint), 60)}` : `Ran command`;
  }

  if (base) return `${fn}: ${base}`;
  const summaryHint = args?.toolSummary || args?.Description || args?.action || args?.Role || args?.TypeName;
  if (typeof summaryHint === 'string' && summaryHint.trim()) {
    return `${fn}: ${compactText(summaryHint, 60)}`;
  }
  return fn;
}

const MAX_NOTES_PER_SESSION = 3;
const MAX_PROSE_SUMMARY_CHARS = 220; // fallback only, when summary_json is absent
const MAX_START_CONTEXT_CHARS = 1200; // ~300 tokens for Start-Once hook injection
const MAX_CONTEXT_CHARS = 2400; // ~600 tokens for explicit on-the-fly full context
const MAX_INDEX_OBSERVATIONS = 15;

const TYPE_GLYPHS: Record<string, string> = {
  bugfix: '!',
  feature: '◆',
  discovery: '○',
  change: '●',
  decision: '⚖',
  check: '✓'
};

export function normalizeDisplayPath(rawPath: string, projectPath?: string): string {
  const forwardSlashed = rawPath.replace(/\\/g, '/');
  if (!projectPath) return forwardSlashed;
  const normalizedProject = projectPath.replace(/\\/g, '/').replace(/\/$/, '');
  if (forwardSlashed.toLowerCase().startsWith(normalizedProject.toLowerCase() + '/')) {
    return forwardSlashed.slice(normalizedProject.length + 1);
  }
  return forwardSlashed;
}

export function deriveObservationType(functionName: string, resultStr?: string, argsStr?: string): string {
  const fn = functionName.toLowerCase();
  if (resultStr && (resultStr.includes('Error') || resultStr.includes('failed') || resultStr.includes('Exception'))) {
    return 'bugfix';
  }
  if (fn.includes('write') || fn.includes('replace') || fn.includes('edit') || fn.includes('patch') || fn.includes('create')) {
    return 'change';
  }
  if (fn.includes('search') || fn.includes('view') || fn.includes('grep') || fn.includes('read') || fn.includes('list') || fn.includes('find')) {
    return 'discovery';
  }
  if (fn.includes('test') || fn.includes('verify')) {
    return 'feature';
  }
  if ((fn.includes('run') || fn.includes('command')) && argsStr) {
    const lowerArgs = argsStr.toLowerCase();
    if (/\b(git\s+(status|diff|log|show)|curl|rg|grep|find|ls|dir|get-childitem|select-string)\b/.test(lowerArgs)) {
      return 'discovery';
    }
    if (/\b(test|jest|vitest|pytest|typecheck|tsc|build|lint)\b/.test(lowerArgs)) {
      return 'discovery';
    }
  }
  return 'change';
}

export function deriveObservationFiles(
  argsStr?: string,
  projectPath?: string,
  functionName?: string
): { read: string[]; modified: string[] } {
  const read: string[] = [];
  const modified: string[] = [];
  if (!argsStr) return { read, modified };

  const fnLower = (functionName || '').toLowerCase();
  const isWriteFn =
    fnLower.includes('write') ||
    fnLower.includes('edit') ||
    fnLower.includes('replace') ||
    fnLower.includes('create') ||
    fnLower.includes('patch');

  try {
    const parsed = typeof argsStr === 'string' ? JSON.parse(argsStr) : argsStr;
    if (Array.isArray(parsed.filesRead)) {
      for (const f of parsed.filesRead) {
        if (typeof f === 'string' && f.trim()) read.push(normalizeDisplayPath(f, projectPath));
      }
    }
    if (Array.isArray(parsed.filesModified)) {
      for (const f of parsed.filesModified) {
        if (typeof f === 'string' && f.trim()) modified.push(normalizeDisplayPath(f, projectPath));
      }
    }
    const fileFields = [
      'TargetFile', 'AbsolutePath', 'SearchPath', 'SearchDirectory', 'Path',
      'path', 'filePath', 'file_path', 'targetFile', 'target_file', 'filename'
    ];
    for (const key of fileFields) {
      if (parsed[key] && typeof parsed[key] === 'string') {
        const val = normalizeDisplayPath(parsed[key], projectPath);
        const keyLower = key.toLowerCase();
        if (keyLower.includes('target') || keyLower.includes('write') || (key === 'Path' && isWriteFn)) {
          modified.push(val);
        } else {
          read.push(val);
        }
      }
    }
  } catch {
    const match = argsStr.match(/([a-zA-Z]:\\[^\s"']+|\/[^\s"']+)/g);
    if (match) {
      read.push(...match.slice(0, 3).map((p) => normalizeDisplayPath(p, projectPath)));
    }
  }
  return { read: [...new Set(read)], modified: [...new Set(modified)] };
}

export function deriveObservationTitle(obs: Observation, filesModified: string[], filesRead: string[]): string {
  if (obs.compressed_data) {
    const firstLine = obs.compressed_data.split('\n')[0].replace(/^[#\-\*\s]+/, '').trim();
    const lower = firstLine.toLowerCase();
    const isGeneric =
      GENERIC_PLACEHOLDER_TITLES.has(lower) ||
      lower === obs.function_name.toLowerCase() ||
      lower === `${obs.function_name.toLowerCase()} executed`;
    if (firstLine.length > 5 && !firstLine.startsWith('MOCK:') && !isGeneric) {
      return compactText(firstLine, 100);
    }
  }
  const formatted = formatToolTitle(obs.function_name, obs.function_args, filesModified, filesRead);
  if (formatted && formatted !== obs.function_name) {
    return formatted;
  }
  const target = filesModified[0] || filesRead[0];
  if (target) {
    return `${obs.function_name}: ${path.basename(target)}`;
  }
  return formatted || `${obs.function_name} executed`;
}

function isGenericPrompt(prompt?: string): boolean {
  const trimmed = (prompt || '').trim();
  return !trimmed || /^Session for\s+/i.test(trimmed);
}

export class ContextManager {
  constructor(private db: MemoryDatabase) { }

  buildContext({
    projectPath,
    currentPrompt = '',
    recentLimit = 3,
    searchLimit = 2,
    injectApprovedRules = true,
    excludeSessionId,
    currentSessionId,
    mode = 'start'
  }: BuildContextOptions): string {
    const candidateRecent = this.db.getRecentSessions(projectPath, Math.max(recentLimit * 3, 15));
    const candidateRelevant = currentPrompt
      ? this.db.searchSessionsRanked(projectPath, currentPrompt, Math.max(searchLimit * 2, 6))
      : [];

    const allCandidateIds = Array.from(new Set([...candidateRecent, ...candidateRelevant].map((s) => s.id)));
    const noteCache = this.db.getNotesBySessionIds(allCandidateIds);
    const getNotes = (sessionId: string): Note[] => {
      let cached = noteCache.get(sessionId);
      if (!cached) {
        cached = this.db.getNotesForSession(sessionId);
        noteCache.set(sessionId, cached);
      }
      return cached;
    };

    const filteredRecent = candidateRecent
      .filter((s) => s.id !== excludeSessionId && !this.isLowSignalSession(s, getNotes(s.id).length))
      .slice(0, recentLimit);

    const filteredRelevant = candidateRelevant
      .filter((s) => s.id !== excludeSessionId && !this.isLowSignalSession(s, getNotes(s.id).length))
      .slice(0, searchLimit);

    const sessions = this.deduplicate([...filteredRecent, ...filteredRelevant]);
    const includedSessionIds = new Set(sessions.map((s) => s.id));

    const relatedNotes = mode === 'full' && currentPrompt
      ? this.db
        .searchNotes(projectPath, currentPrompt, 8)
        .filter((n) => n.session_id !== excludeSessionId && !includedSessionIds.has(n.session_id))
      : [];

    const activeSessions = this.db
      .getActiveSessions(projectPath)
      .filter((s) => s.id !== excludeSessionId)
      .slice(0, recentLimit);

    const recentObservations = mode === 'full'
      ? this.db.getRecentObservations(projectPath, MAX_INDEX_OBSERVATIONS, excludeSessionId)
      : [];
    const activeRules = injectApprovedRules ? this.db.getApprovedBehavioralRules(projectPath) : [];

    return this.formatContext(
      projectPath,
      sessions,
      relatedNotes,
      activeSessions,
      recentObservations,
      getNotes,
      activeRules,
      mode,
      currentSessionId
    );
  }

  private isLowSignalSession(session: Session, noteCount: number): boolean {
    if (session.total_observations > 0 || noteCount > 0 || session.summary_json) {
      return false;
    }
    const summary = (session.summary || '').trim();
    const boilerplateSummary =
      !summary ||
      /^Session started with intent:/i.test(summary) ||
      /work was initiated and session completed/i.test(summary);
    return boilerplateSummary || isGenericPrompt(session.user_prompt);
  }

  private deduplicate(sessions: Session[]): Session[] {
    const seen = new Set<string>();
    return sessions.filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }

  private formatContext(
    projectPath: string,
    sessions: Session[],
    relatedNotes: NoteWithSession[] = [],
    activeSessions: Session[] = [],
    recentObservations: Observation[] = [],
    getNotes: (sessionId: string) => Note[] = (id) => this.db.getNotesForSession(id),
    activeRules: Array<{ when_condition: string; then_behavior: string }> = [],
    mode: 'start' | 'full' = 'start',
    currentSessionId?: string
  ): string {
    const activeWithCheckpoints = activeSessions
      .map((active) => ({ active, checkpoint: this.db.getLatestCheckpoint(active.id) }))
      .filter((entry): entry is { active: Session; checkpoint: NonNullable<typeof entry.checkpoint> } => !!entry.checkpoint);

    if (
      sessions.length === 0 &&
      relatedNotes.length === 0 &&
      activeWithCheckpoints.length === 0 &&
      recentObservations.length === 0 &&
      activeRules.length === 0
    ) {
      return currentSessionId
        ? `No prior memory for this project. (session: ${currentSessionId})`
        : 'No prior memory for this project.';
    }

    const projectLabel = path.basename(projectPath.replace(/[\\/]+$/, '')) || 'project';
    const parts: string[] = [];
    parts.push(`# Memory [${projectLabel}]${currentSessionId ? ` (session: ${currentSessionId})` : ''}`);
    if (mode === 'full') {
      parts.push('LEGEND: ! bugfix | ◆ feature | ○ discovery | ● change | ⚖ decision');
    }
    parts.push('Recall on demand: `memory_search_index` -> `memory_timeline` / `memory_get_notes` / `memory_get_session`.');

    if (activeRules.length > 0) {
      parts.push('\n## Active Rules (MY-RULES)');
      let ruleChars = 0;
      for (const r of activeRules.slice(0, 8)) {
        const line = `- When ${r.when_condition} → ${r.then_behavior}`;
        if (ruleChars + line.length > 500) break;
        parts.push(line);
        ruleChars += line.length + 1;
      }
    }

    for (const { active, checkpoint } of activeWithCheckpoints) {
      parts.push(`\n## Session in progress (${active.id})`);
      if (active.user_prompt && !isGenericPrompt(active.user_prompt)) {
        parts.push(`Task: ${compactText(active.user_prompt, 120)}`);
      }
      parts.push(`So far: ${checkpoint.summary.length > MAX_PROSE_SUMMARY_CHARS ? checkpoint.summary.slice(0, MAX_PROSE_SUMMARY_CHARS) + '…' : checkpoint.summary}`);
    }

    const budgetCap = mode === 'start' ? MAX_START_CONTEXT_CHARS : MAX_CONTEXT_CHARS;

    if (mode === 'start') {
      if (sessions.length > 0) {
        parts.push('\n## Recent Sessions');
        for (const session of sessions) {
          if (parts.join('\n').length >= budgetCap - 80) break;
          const date = new Date(session.created_at).toISOString().split('T')[0];
          const task = session.custom_title
            ? compactText(session.custom_title, 70)
            : (session.user_prompt && !isGenericPrompt(session.user_prompt) ? compactText(session.user_prompt, 70) : 'No prompt');
          let tail = '';
          if (session.summary_json) {
            try {
              const s = JSON.parse(session.summary_json) as { filesChanged?: string[]; openItems?: string[] };
              const bits: string[] = [];
              if (s.filesChanged?.length) bits.push(`files: ${s.filesChanged.slice(0, 3).join(', ')}`);
              if (s.openItems?.length) bits.push(`open: ${compactText(s.openItems[0], 60)}`);
              if (bits.length) tail = ` (${bits.join('; ')})`;
            } catch { /* ignore */ }
          } else if (session.summary) {
            tail = ` — ${compactText(session.summary, 90)}`;
          }
          parts.push(`- ${date} [${session.status}] ${session.id}: ${task}${tail}`);
        }
      }
    } else {
      // Reserve headroom for the observation index and related notes when present.
      const reserveForTail = (recentObservations.length > 0 ? 650 : 0) + (relatedNotes.length > 0 ? 350 : 0);
      const sessionCharCeiling = Math.max(900, budgetCap - reserveForTail);

      sessions.forEach((session, idx) => {
        const currentLength = parts.join('\n').length;
        if (idx > 0 && currentLength >= sessionCharCeiling) return;

        const date = new Date(session.created_at).toISOString().split('T')[0];
        parts.push(`\n## Session ${date} [${session.status}] (${session.id})`);
        if (session.user_prompt && !isGenericPrompt(session.user_prompt)) {
          parts.push(`Task: ${session.user_prompt}`);
        }

        let usedStructured = false;
        if (session.summary_json) {
          try {
            const s = JSON.parse(session.summary_json) as { filesChanged?: string[]; investigated?: string[]; learned?: string[]; openItems?: string[] };
            if (s.filesChanged?.length) { parts.push(`Files: ${s.filesChanged.join(', ')}`); usedStructured = true; }
            if (s.investigated?.length) { parts.push(`Investigated: ${s.investigated.join('; ')}`); usedStructured = true; }
            if (s.learned?.length) { parts.push(`Learned: ${s.learned.join('; ')}`); usedStructured = true; }
            if (s.openItems?.length) { parts.push(`Open: ${s.openItems.join('; ')}`); usedStructured = true; }
          } catch { /* fall through to prose below */ }
        }
        if (!usedStructured && session.summary) {
          const prose = session.summary.trim();
          parts.push(prose.length > MAX_PROSE_SUMMARY_CHARS ? prose.slice(0, MAX_PROSE_SUMMARY_CHARS) + '…' : prose);
        }

        const notes = getNotes(session.id).slice(-MAX_NOTES_PER_SESSION);
        if (notes.length > 0) {
          parts.push('\n### Key Actions');
          notes.forEach((note: Note) => {
            if (note.ai_response) parts.push(`- ${note.ai_response}`);
            if (note.annotation) parts.push(`  Note: ${note.annotation}`);
          });
        }

        const statusParts: string[] = [];
        if (session.total_observations) statusParts.push(`${session.total_observations} changes captured`);
        if (session.tokens_saved) statusParts.push(`~${session.tokens_saved} tokens saved`);
        if (statusParts.length > 0) parts.push(`\n${statusParts.join(' · ')}`);
      });

      if (recentObservations.length > 0) {
        this.appendObservationIndex(parts, projectPath, recentObservations);
      }

      if (relatedNotes.length > 0) {
        parts.push('\n## Related Past Notes');
        parts.push('These notes from older sessions matched your current query:');
        const seenSessions = new Set<string>();
        relatedNotes.forEach((note) => {
          const date = new Date(note.session_created_at).toISOString().split('T')[0];
          const sessionLabel = note.session_user_prompt
            ? `"${note.session_user_prompt}"`
            : note.session_id;
          if (!seenSessions.has(note.session_id)) {
            parts.push(`\n### From session ${date} — ${sessionLabel}`);
            seenSessions.add(note.session_id);
          }
          if (note.ai_response) parts.push(`- ${note.ai_response}`);
          if (note.annotation) parts.push(`  Note: ${note.annotation}`);
        });
      }
    }

    const result = parts.join('\n');

    if (result.length > budgetCap) {
      return result.slice(0, budgetCap) + '\n…[truncated — use memory_search_index for details]';
    }
    return result;
  }

  private appendObservationIndex(parts: string[], projectPath: string, observations: Observation[]): void {
    const byDate = new Map<string, Map<string, Array<{ obs: Observation; files: { read: string[]; modified: string[] } }>>>();
    for (const obs of observations) {
      if (isNoiseTool(obs.function_name, obs.function_args)) continue;
      const date = new Date(obs.timestamp).toISOString().split('T')[0];
      const files = deriveObservationFiles(obs.function_args, projectPath, obs.function_name);
      const primaryFile = files.modified[0] || files.read[0] || 'General';
      let fileMap = byDate.get(date);
      if (!fileMap) {
        fileMap = new Map<string, Array<{ obs: Observation; files: { read: string[]; modified: string[] } }>>();
        byDate.set(date, fileMap);
      }
      const list = fileMap.get(primaryFile) || [];
      list.push({ obs, files });
      fileMap.set(primaryFile, list);
    }

    const indexLines: string[] = ['\n## Recent Activity Index'];
    let budgetUsed = parts.join('\n').length + 40;
    const footerReserve = 120;

    for (const [date, fileMap] of byDate.entries()) {
      const dateHeader = `### ${date}`;
      if (budgetUsed + dateHeader.length + footerReserve > MAX_CONTEXT_CHARS) break;
      indexLines.push(dateHeader);
      budgetUsed += dateHeader.length + 1;

      for (const [file, list] of fileMap.entries()) {
        const fileHeader = `**${file}**`;
        if (budgetUsed + fileHeader.length + footerReserve > MAX_CONTEXT_CHARS) break;
        indexLines.push(fileHeader);
        budgetUsed += fileHeader.length + 1;

        for (const { obs, files } of list) {
          const type = obs.observation_type || deriveObservationType(obs.function_name, obs.function_result);
          const glyph = TYPE_GLYPHS[type] || '●';
          const title = deriveObservationTitle(obs, files.modified, files.read);
          const time = new Date(obs.timestamp).toTimeString().slice(0, 5);
          const savedSuffix = obs.tokens_saved && obs.tokens_saved > 0 ? ` (~${obs.tokens_saved}t)` : '';
          const row = `- ${obs.id} | ${time} | ${glyph} | ${title}${savedSuffix}`;
          if (budgetUsed + row.length + footerReserve > MAX_CONTEXT_CHARS) break;
          indexLines.push(row);
          budgetUsed += row.length + 1;
        }
      }
    }

    if (indexLines.length > 1) {
      parts.push(...indexLines);
    }
  }
}
