import fs from 'fs';
import path from 'path';
import os from 'os';
import Database from 'better-sqlite3';
import { randomUUID, createHash } from 'node:crypto';
import { classifyNoteType, NoteType } from './classify';
import { extractConcepts } from './concepts';
import { cleanFocusQuote, isLowSignalPrompt } from './signal-filter';

export type { NoteType };

export type SessionStatus = 'active' | 'summarized' | 'completed';

export interface Session {
  id: string;
  project_path: string;
  user_prompt?: string;
  custom_title?: string;
  conversation_id?: string;
  summary?: string;
  summary_json?: string;
  created_at: number;
  ended_at?: number;
  status: SessionStatus;
  total_observations: number;
  tokens_saved: number;
}

export interface StructuredSummary {
  headline?: string;
  filesChanged: string[];
  investigated: string[];
  learned: string[];
  openItems: string[];
  notes?: string[];
}

export type CheckpointReason = 'budget' | 'manual' | 'turn' | 'incremental' | 'recycle';

export interface SummaryCheckpoint {
  id: string;
  session_id: string;
  summary: string;
  summary_json?: string;
  reason: CheckpointReason;
  prompt_number: number;
  prompt_chars: number;
  created_at: number;
}

export type ObservationStatus = 'pending' | 'captured' | 'compressed' | 'failed';

export interface Observation {
  id: string;
  session_id: string;
  function_name: string;
  function_args?: string;
  function_result?: string;
  compressed_data?: string;
  original_tokens?: number;
  compressed_tokens?: number;
  tokens_saved?: number;
  timestamp: number;
  status: ObservationStatus;
  observation_type?: string;
  content_hash?: string;
  concepts?: string;
}

export type NoteSource = 'manual' | 'auto';

export interface Note {
  id: string;
  session_id: string;
  user_prompt?: string;
  ai_response?: string;
  annotation?: string;
  source: NoteSource;
  timestamp: number;
  note_type: NoteType;
}

export interface NoteWithSession extends Note {
  session_created_at: number;
  session_user_prompt?: string;
}

export interface SearchResult extends Session {
  rank?: number;
  matched_text?: string;
}

export interface IndexEntry {
  id: string;
  type: 'session' | 'note' | 'observation';
  title: string;
  snippet: string;
  date: number;
  score: number;
}

export type FocusAreaStatus = 'suggested' | 'kept' | 'dismissed' | 'done';

export interface FocusArea {
  id: string;
  title: string;
  description: string;
  status: FocusAreaStatus;
  artwork_key: string;
  ask_count: number;
  sample_quotes_json: string;
  merged_into_id?: string | null;
  created_at: number;
  updated_at: number;
}

export type WorkRequestStatus = 'needs_you' | 'working' | 'idle' | 'shipped';
export type WorkStage = 'exploring' | 'planning' | 'building' | 'verifying' | 'shipped';

export interface WorkRequest {
  id: string;
  session_id: string;
  focus_area_id?: string | null;
  project_path: string;
  title: string;
  summary?: string | null;
  agent_move?: string | null;
  status: WorkRequestStatus;
  stage: WorkStage;
  progress_pct: number;
  started_at: number;
  reviewed_at: number;
  updated_at: number;
}

export type RuleStrength = 'strong' | 'steady' | 'light';
export type RuleStatus = 'pending' | 'approved' | 'rejected';
export type RuleSource = 'manual' | 'auto';

export interface BehavioralRule {
  id: string;
  when_condition: string;
  then_behavior: string;
  scope: string;
  strength: RuleStrength;
  repeat_count: number;
  status: RuleStatus;
  source: RuleSource;
  quotes_json: string;
  source_session_id?: string | null;
  created_at: number;
  updated_at: number;
}

export interface BuildStoryEntry {
  id: string;
  session_id: string;
  request_id?: string | null;
  project_path: string;
  title: string;
  narrative: string;
  milestone?: string | null;
  files_count: number;
  entry_date: number;
}

export interface BuildStoryVelocity {
  sessionsThisWeek: number;
  sessionsPrevWeek: number;
  filesTouchedThisWeek: number;
  shippedThisWeek: number;
  weeklyTrendPct: number;
}

export type ReviewStackCardKind = 'summary' | 'note' | 'request';

export interface ReviewStackCard {
  id: string;
  kind: ReviewStackCardKind;
  title: string;
  excerpt: string;
  projectPath: string;
  projectName: string;
  focus: string;
  focusId?: string | null;
  sessionId: string;
  createdAt: number;
  bullets?: string[];
  files?: string[];
}

export interface ReviewStackEvent {
  id: string;
  card_id: string;
  focus: string;
  action: 'seen' | 'skip' | 'bookmark' | 'follow-up';
  group_id?: string | null;
  note?: string | null;
  closed: number;
  undone: number;
  created_at: number;
}

export interface ReviewStackSnapshot {
  cards: ReviewStackCard[];
  pendingCardIds: string[];
  reviews: ReviewStackEvent[];
  bookmarks: Record<string, boolean>;
  followUps: Array<{
    id: string;
    cardId: string;
    cardTitle: string;
    note: string;
    closed: boolean;
    createdAt: number;
  }>;
}

export type ReviewStackActionInput =
  | { action: 'seen' | 'skip'; cardId: string; projectPath?: string }
  | { action: 'seen-group'; focus: string; projectPath?: string }
  | { action: 'bookmark'; cardId: string; saved: boolean; projectPath?: string }
  | { action: 'follow-up'; cardId: string; note: string; projectPath?: string }
  | { action: 'set-follow-up'; eventId: string; closed: boolean; projectPath?: string }
  | { action: 'undo'; eventId: string; projectPath?: string }
  | { action: 'undo-group'; groupId: string; projectPath?: string };

export class MemoryDatabase {
  static readonly STALE_SESSION_MS = 24 * 60 * 60 * 1000;
  static readonly STALE_WORKING_REQUEST_MS = 4 * 60 * 60 * 1000;
  private static readonly DEDUP_WINDOW_MS = 60 * 1000;

  private db: Database.Database;
  private stmtCache: Map<string, Database.Statement> = new Map();
  private hydratedWorkProjects: Set<string> = new Set();
  private lastReconcileAt = 0;

  private prep(sql: string): Database.Statement {
    let stmt = this.stmtCache.get(sql);
    if (!stmt) {
      stmt = this.db.prepare(sql);
      this.stmtCache.set(sql, stmt);
    }
    return stmt;
  }

  static normalizeProjectPath(projectPath: string): string {
    if (!projectPath || projectPath === 'all') return projectPath;
    let resolved = projectPath.trim();
    const isUnixAbs = resolved.startsWith('/');
    const isWinAbs = /^[a-zA-Z]:[\\/]/.test(resolved);
    if (!isUnixAbs && !isWinAbs) {
      resolved = path.resolve(resolved);
    }
    let norm = resolved.replace(/\\/g, '/').replace(/([^:])\/+/g, '$1/');
    if (norm.length > 1 && !/^[a-zA-Z]:\/$/.test(norm)) {
      norm = norm.replace(/\/+$/, '');
    }
    if (/^[A-Z]:\//.test(norm)) {
      norm = norm[0].toLowerCase() + norm.slice(1);
    }
    return norm;
  }

  private projectFilter(column: string, projectPath?: string): { clause: string; params: string[] } {
    if (!projectPath || projectPath === 'all') {
      return { clause: '', params: [] };
    }
    const norm = MemoryDatabase.normalizeProjectPath(projectPath);
    const variants = new Set<string>([norm, projectPath]);
    if (/^[a-zA-Z]:\//.test(norm)) {
      const lower = norm[0].toLowerCase() + norm.slice(1);
      const upper = norm[0].toUpperCase() + norm.slice(1);
      variants.add(lower);
      variants.add(upper);
      variants.add(lower.replace(/\//g, '\\'));
      variants.add(upper.replace(/\//g, '\\'));
    }
    const list = Array.from(variants);
    const placeholders = list.map(() => '?').join(', ');
    return {
      clause: `${column} IN (${placeholders})`,
      params: list
    };
  }

  constructor(dbPath?: string) {
    const defaultPath = path.join(os.homedir(), '.antigravity-mem', 'memory.db');
    const resolvedPath = dbPath ?? process.env.ANTIGRAVITY_MEM_DB ?? defaultPath;
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(resolvedPath);
    this.enablePragmas();
    this.ensureSchema();
  }

  close() {
    this.stmtCache.clear();
    this.db.close();
  }

  createSession(projectPath: string, userPrompt?: string, conversationId?: string): Session {
    const normPath = projectPath ? MemoryDatabase.normalizeProjectPath(projectPath) : '';
    const session: Session = {
      id: `sess_${randomUUID()}`,
      project_path: normPath,
      user_prompt: userPrompt,
      conversation_id: conversationId,
      summary: undefined,
      created_at: Date.now(),
      ended_at: undefined,
      status: 'active',
      total_observations: 0,
      tokens_saved: 0
    };

    this.prep(`
      INSERT INTO sessions (
        id, project_path, user_prompt, conversation_id, summary, created_at, ended_at,
        status, total_observations, tokens_saved
      ) VALUES (@id, @project_path, @user_prompt, @conversation_id, @summary, @created_at,
        @ended_at, @status, @total_observations, @tokens_saved)
    `).run(session);
    return session;
  }

  endSession(sessionId: string, summary?: string, status: SessionStatus = 'summarized') {
    const endedAt = Date.now();
    this.prep(
      `UPDATE sessions SET summary = COALESCE(?, summary), status = ?, ended_at = ? WHERE id = ?`
    ).run(summary, status, endedAt, sessionId);
  }

  setSessionTitle(sessionId: string, title: string): void {
    this.prep(`UPDATE sessions SET custom_title = ? WHERE id = ?`).run(title, sessionId);
  }

  updateSessionPrompt(sessionId: string, userPrompt: string): void {
    this.prep(`UPDATE sessions SET user_prompt = ? WHERE id = ?`).run(userPrompt, sessionId);
  }

  saveStructuredSummary(sessionId: string, structured: StructuredSummary): void {
    this.prep(`UPDATE sessions SET summary_json = ? WHERE id = ?`)
      .run(JSON.stringify(structured), sessionId);
  }

  saveSummaryCheckpoint(
    sessionId: string,
    summary: string,
    structured: StructuredSummary | null,
    reason: CheckpointReason,
    meta: { promptNumber?: number; promptChars?: number } = {}
  ): SummaryCheckpoint {
    const latest = this.getLatestCheckpoint(sessionId);
    const promptNumber = meta.promptNumber ?? ((latest?.prompt_number ?? 0) + 1);
    const promptChars = reason === 'recycle' ? 0 : (meta.promptChars ?? 0);
    const checkpoint: SummaryCheckpoint = {
      id: `chkpt_${randomUUID()}`,
      session_id: sessionId,
      summary,
      summary_json: structured ? JSON.stringify(structured) : undefined,
      reason,
      prompt_number: promptNumber,
      prompt_chars: promptChars,
      created_at: Date.now()
    };
    this.db.prepare(`
      INSERT INTO session_summary_checkpoints (id, session_id, summary, summary_json, reason, prompt_number, prompt_chars, created_at)
      VALUES (@id, @session_id, @summary, @summary_json, @reason, @prompt_number, @prompt_chars, @created_at)
    `).run(checkpoint);
    return checkpoint;
  }

  getCheckpointCharStats(sessionId: string): { charsSinceReset: number; recycleCount: number; nextPromptNumber: number } {
    const all = this.getCheckpointsForSession(sessionId);
    let charsSinceReset = 0;
    let recycleCount = 0;
    for (const c of all) {
      if (c.reason === 'recycle') {
        recycleCount++;
        charsSinceReset = 0;
      } else {
        charsSinceReset += Number(c.prompt_chars || 0);
      }
    }
    const lastPromptNumber = all.length > 0 ? Number(all[all.length - 1].prompt_number || all.length) : 0;
    return {
      charsSinceReset,
      recycleCount,
      nextPromptNumber: lastPromptNumber + 1,
    };
  }

  getLatestCheckpoint(sessionId: string): SummaryCheckpoint | undefined {
    return this.db.prepare(
      `SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`
    ).get(sessionId) as SummaryCheckpoint | undefined;
  }

  getCheckpointsForSession(sessionId: string): SummaryCheckpoint[] {
    return this.db.prepare(
      `SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at ASC, rowid ASC`
    ).all(sessionId) as SummaryCheckpoint[];
  }

  private static stableStringify(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((v) => MemoryDatabase.stableStringify(v)).join(',')}]`;
    if (value && typeof value === 'object') {
      const keys = Object.keys(value as Record<string, unknown>).sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${MemoryDatabase.stableStringify((value as Record<string, unknown>)[k])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  private hashObservationContent(functionName: string, functionArgs?: unknown): string {
    const argsStr = functionArgs ? MemoryDatabase.stableStringify(functionArgs) : '';
    return createHash('sha256').update(`${functionName}::${argsStr}`).digest('hex');
  }

  saveObservation(sessionId: string, functionName: string, functionArgs?: unknown, observationType?: string): Observation {
    const contentHash = this.hashObservationContent(functionName, functionArgs);
    const dedupCutoff = Date.now() - MemoryDatabase.DEDUP_WINDOW_MS;

    const existing = this.prep(
      `SELECT id, session_id, function_name, function_args, compressed_data, original_tokens, compressed_tokens, tokens_saved, timestamp, status, observation_type, content_hash, concepts
       FROM observations WHERE session_id = ? AND content_hash = ? AND timestamp >= ? ORDER BY timestamp DESC LIMIT 1`
    ).get(sessionId, contentHash, dedupCutoff) as Observation | undefined;
    if (existing) {
      console.error('[DB] Deduped repeated observation', { sessionId, functionName, existingId: existing.id });
      return existing;
    }

    const obs: Observation = {
      id: `obs_${randomUUID()}`,
      session_id: sessionId,
      function_name: functionName,
      function_args: functionArgs ? JSON.stringify(functionArgs) : undefined,
      function_result: undefined,
      compressed_data: undefined,
      original_tokens: undefined,
      compressed_tokens: undefined,
      tokens_saved: undefined,
      timestamp: Date.now(),
      status: 'pending',
      observation_type: observationType,
      content_hash: contentHash
    };

    this.prep(`
      INSERT INTO observations (
        id, session_id, function_name, function_args, function_result,
        compressed_data, original_tokens, compressed_tokens, tokens_saved,
        timestamp, status, observation_type, content_hash, concepts
      ) VALUES (@id, @session_id, @function_name, @function_args, @function_result,
        @compressed_data, @original_tokens, @compressed_tokens, @tokens_saved,
        @timestamp, @status, @observation_type, @content_hash, @concepts)
    `).run({
      ...obs,
      content_hash: contentHash,
      concepts: JSON.stringify(extractConcepts(functionName, functionArgs))
    });

    this.prep(
      `UPDATE sessions SET total_observations = total_observations + 1 WHERE id = ?`
    ).run(sessionId);

    return obs;
  }

  updateObservationResult(observationId: string, result: unknown) {
    this.prep(
      `UPDATE observations SET function_result = ?, status = 'captured', timestamp = ? WHERE id = ?`
    ).run(JSON.stringify(result), Date.now(), observationId);
  }

  markObservationCompressed(
    observationId: string,
    compressedData: string,
    originalTokens: number,
    compressedTokens: number
  ) {
    const tokensSaved = Math.max(originalTokens - compressedTokens, 0);
    this.prep(
      `UPDATE observations
       SET compressed_data = ?,
           original_tokens = ?,
           compressed_tokens = ?,
           tokens_saved = ?,
           status = 'compressed'
       WHERE id = ?`
    ).run(compressedData, originalTokens, compressedTokens, tokensSaved, observationId);

    console.error('[DB] Marked observation as compressed', {
      observationId,
      originalTokens,
      compressedTokens,
      tokensSaved
    });
  }

  getSession(sessionId: string): Session | undefined {
    return this.prep(`SELECT * FROM sessions WHERE id = ?`).get(sessionId) as Session | undefined;
  }

  getObservation(observationId: string): Observation | undefined {
    return this.prep(`SELECT * FROM observations WHERE id = ?`).get(observationId) as Observation | undefined;
  }

  getObservationsForSession(sessionId: string): Observation[] {
    return this.prep(
      `SELECT * FROM observations WHERE session_id = ? ORDER BY timestamp ASC`
    ).all(sessionId) as Observation[];
  }

  getRecentObservations(projectPath?: string, limit = 40, excludeSessionId?: string): Observation[] {
    const pf = this.projectFilter('s.project_path', projectPath);
    const projectClause = pf.clause ? `AND ${pf.clause}` : '';
    const excludeClause = excludeSessionId ? `AND o.session_id != ?` : '';
    const params = excludeSessionId ? [...pf.params, excludeSessionId, limit] : [...pf.params, limit];
    return this.prep(`
      SELECT o.id, o.session_id, o.function_name, o.function_args, o.compressed_data,
             o.original_tokens, o.compressed_tokens, o.tokens_saved, o.timestamp,
             o.status, o.observation_type, o.content_hash, o.concepts
      FROM observations o
      JOIN sessions s ON s.id = o.session_id
      WHERE (o.compressed_data IS NOT NULL OR o.function_args IS NOT NULL)
        ${projectClause}
        ${excludeClause}
      ORDER BY o.timestamp DESC
      LIMIT ?
    `).all(...params) as Observation[];
  }

  getObservationsByIds(ids: string[]): Observation[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT * FROM observations WHERE id IN (${placeholders})`
    ).all(...ids) as Observation[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is Observation => !!r);
  }

  getNotesByIds(ids: string[]): NoteWithSession[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(`
      SELECT n.*, s.created_at as session_created_at, s.user_prompt as session_user_prompt
      FROM notes n
      JOIN sessions s ON s.id = n.session_id
      WHERE n.id IN (${placeholders})
    `).all(...ids) as NoteWithSession[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is NoteWithSession => !!r);
  }

  getObservationsByConcept(projectPath: string | undefined, concept: string, limit = 20): Observation[] {
    const pf = this.projectFilter('s.project_path', projectPath);
    const filterClause = pf.clause ? `AND ${pf.clause}` : '';

    return this.db.prepare(`
      SELECT o.* FROM observations o
      JOIN sessions s ON s.id = o.session_id
      WHERE o.concepts IS NOT NULL
        AND EXISTS (SELECT 1 FROM json_each(o.concepts) WHERE value = ?)
        ${filterClause}
      ORDER BY o.timestamp DESC
      LIMIT ?
    `).all(concept, ...pf.params, limit) as Observation[];
  }

  getTimeline(anchorObservationId: string, depthBefore = 3, depthAfter = 3): Observation[] {
    const anchor = this.getObservation(anchorObservationId);
    if (!anchor) return [];

    const sessionObs = this.getObservationsForSession(anchor.session_id);
    const anchorIndex = sessionObs.findIndex((o) => o.id === anchorObservationId);
    if (anchorIndex === -1) return [];

    const start = Math.max(0, anchorIndex - depthBefore);
    const end = Math.min(sessionObs.length, anchorIndex + depthAfter + 1);
    return sessionObs.slice(start, end);
  }

  getObservationCounts(sessionId: string) {
    const obsCounts = this.db.prepare(
      `SELECT status, COUNT(*) as count FROM observations WHERE session_id = ? GROUP BY status`
    ).all(sessionId) as { status: ObservationStatus; count: number }[];
    const notesCount = this.db.prepare(
      `SELECT COUNT(*) as count FROM notes WHERE session_id = ?`
    ).get(sessionId) as { count: number };
    const byStatus: Record<string, number> = {};
    obsCounts.forEach((row) => {
      byStatus[row.status] = row.count;
    });
    return {
      observations: byStatus,
      notes: notesCount?.count ?? 0
    };
  }

  saveNote(
    sessionId: string,
    userPrompt?: string,
    aiResponse?: string,
    annotation?: string,
    source: NoteSource = 'manual'
  ): Note {
    const note: Note = {
      id: `note_${randomUUID()}`,
      session_id: sessionId,
      user_prompt: userPrompt,
      ai_response: aiResponse,
      annotation,
      source,
      timestamp: Date.now(),
      note_type: classifyNoteType(annotation, aiResponse)
    };

    this.db.prepare(`
      INSERT INTO notes (id, session_id, user_prompt, ai_response, annotation, source, timestamp, note_type)
      VALUES (@id, @session_id, @user_prompt, @ai_response, @annotation, @source, @timestamp, @note_type)
    `).run(note);

    console.error('[DB] Saved note', { noteId: note.id, sessionId, source, noteType: note.note_type });
    return note;
  }

  getNotesForSession(sessionId: string): Note[] {
    return this.prep(
      `SELECT * FROM notes WHERE session_id = ? ORDER BY timestamp ASC`
    ).all(sessionId) as Note[];
  }

  getNotesBySessionIds(sessionIds: string[]): Map<string, Note[]> {
    const map = new Map<string, Note[]>();
    if (sessionIds.length === 0) return map;
    const placeholders = sessionIds.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT * FROM notes WHERE session_id IN (${placeholders}) ORDER BY timestamp ASC`
    ).all(...sessionIds) as Note[];
    for (const n of rows) {
      const list = map.get(n.session_id);
      if (list) list.push(n);
      else map.set(n.session_id, [n]);
    }
    return map;
  }

  pruneRawObservationPayloads(olderThanMs = 7 * 24 * 60 * 60 * 1000, maxArgsChars = 512): number {
    const cutoff = Date.now() - olderThanMs;
    const res = this.db.prepare(
      `UPDATE observations
       SET function_result = NULL,
           function_args = CASE WHEN LENGTH(function_args) > ? THEN SUBSTR(function_args, 1, ?) ELSE function_args END
       WHERE status = 'compressed'
         AND compressed_data IS NOT NULL
         AND timestamp <= ?
         AND (function_result IS NOT NULL OR LENGTH(function_args) > ?)`
    ).run(maxArgsChars, maxArgsChars, cutoff, maxArgsChars);
    return res.changes as number;
  }

  getImportantNotes(projectPath?: string, limit = 20): NoteWithSession[] {
    const pf = this.projectFilter('s.project_path', projectPath);
    const projectClause = pf.clause ? `AND ${pf.clause}` : '';
    return this.prep(`
      SELECT n.*, s.created_at as session_created_at, s.user_prompt as session_user_prompt
      FROM notes n
      JOIN sessions s ON s.id = n.session_id
      WHERE n.note_type IN ('decision', 'bugfix', 'security')
        ${projectClause}
      ORDER BY n.timestamp DESC
      LIMIT ?
    `).all(...pf.params, limit) as NoteWithSession[];
  }

  getRecentSessions(projectPath?: string, limit = 5, includeActive = false): Session[] {
    const pf = this.projectFilter('project_path', projectPath);
    const clauses: string[] = [];
    if (!includeActive) clauses.push("status != 'active'");
    if (pf.clause) clauses.push(pf.clause);
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.prep(
      `SELECT id, project_path, user_prompt, custom_title, conversation_id, summary, summary_json,
              created_at, ended_at, status, total_observations, tokens_saved
       FROM sessions ${whereClause} ORDER BY created_at DESC LIMIT ?`
    ).all(...pf.params, limit) as Session[];
  }

  getActiveSessionForConversation(conversationId: string): Session | undefined {
    return this.prep(
      `SELECT * FROM sessions WHERE conversation_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`
    ).get(conversationId) as Session | undefined;
  }

  getActiveSession(projectPath?: string): Session | undefined {
    const pf = this.projectFilter('project_path', projectPath);
    const whereClause = pf.clause ? `WHERE status = 'active' AND ${pf.clause}` : `WHERE status = 'active'`;
    return this.db.prepare(
      `SELECT * FROM sessions ${whereClause} ORDER BY created_at DESC LIMIT 1`
    ).get(...pf.params) as Session | undefined;
  }

  getActiveSessions(projectPath?: string): Session[] {
    const pf = this.projectFilter('project_path', projectPath);
    const whereClause = pf.clause ? `WHERE status = 'active' AND ${pf.clause}` : `WHERE status = 'active'`;
    return this.db.prepare(
      `SELECT * FROM sessions ${whereClause} ORDER BY created_at DESC`
    ).all(...pf.params) as Session[];
  }

  searchSessions(projectPath: string | undefined, query: string, limit = 5): SearchResult[] {
    const searchQuery = this.buildSearchQuery(query);
    if (!searchQuery) return [];

    const pf = this.projectFilter('s.project_path', projectPath);
    const filterClause = pf.clause ? `AND ${pf.clause}` : '';
    return this.db.prepare(
      `SELECT s.*, fts.rank as rank
       FROM sessions_fts fts
       JOIN sessions s ON s.id = fts.session_id
       WHERE fts.sessions_fts MATCH ?
         ${filterClause}
       ORDER BY fts.rank LIMIT ?`
    ).all(searchQuery, ...pf.params, limit) as SearchResult[];
  }

  searchSessionsRanked(projectPath: string | undefined, query: string, limit = 5): SearchResult[] {
    const searchQuery = this.buildSearchQuery(query);
    if (!searchQuery) return [];

    try {
      const directMatches = this.searchSessions(projectPath, query, 1000)
        .map((s) => ({ ...s, fts_rank: (s as any).rank, match_source: 'session' })) as any[];

      const pf = this.projectFilter('s.project_path', projectPath);
      const filterClause = pf.clause ? `AND ${pf.clause}` : '';
      const filterParams = [searchQuery, ...pf.params];

      const noteMatches = this.db.prepare(`
        SELECT s.*, fts.rank as fts_rank, 'note' as match_source
        FROM notes_fts fts
        JOIN notes n ON n.id = fts.note_id
        JOIN sessions s ON s.id = n.session_id
        WHERE fts.notes_fts MATCH ? ${filterClause}
      `).all(...filterParams) as any[];

      const obsMatches = this.db.prepare(`
        SELECT s.*, fts.rank as fts_rank, 'observation' as match_source
        FROM observations_fts fts
        JOIN observations o ON o.id = fts.observation_id
        JOIN sessions s ON s.id = o.session_id
        WHERE fts.observations_fts MATCH ? ${filterClause}
      `).all(...filterParams) as any[];

      const allMatches = [...directMatches, ...noteMatches, ...obsMatches];
      const sessionScores = new Map<string, { session: Session; score: number }>();
      for (const match of allMatches) {
        const sourceWeight = match.match_source === 'session' ? 1.5 : (match.match_source === 'note' ? 1.2 : 1.0);
        const score = this.scoreMatch(match.fts_rank, match.created_at, sourceWeight);

        const existing = sessionScores.get(match.id);
        if (existing) {
          existing.score += score;
        } else {
          sessionScores.set(match.id, { session: match, score });
        }
      }

      return Array.from(sessionScores.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(item => ({ ...item.session, rank: item.score }));
    } catch {
      return this.searchSessions(projectPath, query, limit);
    }
  }

  private static readonly NOTE_TYPE_WEIGHT: Record<string, number> = {
    security: 2.0,
    bugfix: 1.8,
    decision: 1.8,
    discovery: 1.4,
    change: 1.2,
    note: 1.0
  };

  /**
   * bm25 + exponential recency decay, halfLifeDays=7. Extracted from
   * searchSessionsRanked so searchIndex reuses the identical formula instead
   * of duplicating it.
   */
  private scoreMatch(ftsRank: number | null, createdAt: number, sourceWeight: number): number {
    const bm25 = ftsRank ? Math.abs(Number(ftsRank)) : 1.0;
    const halfLifeDays = 7;
    const decayConstant = Math.LN2 / (halfLifeDays * 86400000);
    const ageMs = Math.max(0, Date.now() - createdAt);
    const recencyWeight = Math.exp(-decayConstant * ageMs);
    return (1 + bm25) * recencyWeight * sourceWeight;
  }

  searchIndex(projectPath: string | undefined, query: string, limit = 10): IndexEntry[] {
    const truncate = (text: string | undefined, max = 150): string => {
      if (!text) return '';
      return text.length > max ? text.slice(0, max) + '…' : text;
    };

    const formatSessionEntry = (s: Session, ftsRank: number | null): IndexEntry => {
      let snippet = '';
      if (s.summary_json) {
        try {
          const parsed = JSON.parse(s.summary_json) as { filesChanged?: string[]; investigated?: string[]; learned?: string[]; openItems?: string[] };
          const parts: string[] = [];
          if (parsed.filesChanged?.length) parts.push(`Files: ${parsed.filesChanged.join(', ')}`);
          if (parsed.investigated?.length) parts.push(`Investigated: ${parsed.investigated.join('; ')}`);
          if (parsed.learned?.length) parts.push(`Learned: ${parsed.learned.join('; ')}`);
          if (parsed.openItems?.length) parts.push(`Open: ${parsed.openItems.join('; ')}`);
          snippet = truncate(parts.join(' | '));
        } catch { /* fall through to prose */ }
      }
      if (!snippet) snippet = truncate(s.summary);
      return {
        id: s.id,
        type: 'session',
        title: s.custom_title || s.user_prompt || `Session ${new Date(s.created_at).toISOString().split('T')[0]}`,
        snippet,
        date: s.created_at,
        score: this.scoreMatch(ftsRank, s.created_at, 1.5)
      };
    };

    const formatNoteEntry = (n: any, ftsRank: number | null): IndexEntry => {
      const typeWeight = MemoryDatabase.NOTE_TYPE_WEIGHT[n.note_type] ?? 1.0;
      return {
        id: n.id,
        type: 'note',
        title: `Note in session ${n.session_id}`,
        snippet: truncate(n.ai_response || n.annotation),
        date: n.timestamp,
        score: this.scoreMatch(ftsRank, n.timestamp, 1.2 * typeWeight)
      };
    };

    const formatObsEntry = (o: any, ftsRank: number | null): IndexEntry => ({
      id: o.id,
      type: 'observation',
      title: o.function_name,
      snippet: truncate(o.compressed_data || o.function_result),
      date: o.timestamp,
      score: this.scoreMatch(ftsRank, o.timestamp, 1.0)
    });

    const trimmed = query.trim();
    if (/^[\s*]+$/.test(trimmed) && trimmed.includes('*')) {
      const pf = this.projectFilter('s.project_path', projectPath);
      const filterClause = pf.clause ? `WHERE ${pf.clause}` : '';
      const recentSessions = this.getRecentSessions(projectPath, limit, true).map((s) => formatSessionEntry(s, null));
      const recentNotes = (this.db.prepare(`
        SELECT n.id, n.ai_response, n.annotation, n.timestamp, n.note_type, n.session_id
        FROM notes n
        JOIN sessions s ON s.id = n.session_id
        ${filterClause}
        ORDER BY n.timestamp DESC
        LIMIT ?
      `).all(...pf.params, limit) as any[]).map((n) => formatNoteEntry(n, null));
      const recentObs = this.getRecentObservations(projectPath, limit).map((o) => formatObsEntry(o, null));
      return [...recentSessions, ...recentNotes, ...recentObs]
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    }

    const searchQuery = this.buildSearchQuery(query);
    if (!searchQuery) return [];

    const sessionEntries = this.searchSessions(projectPath, query, 1000)
      .map((s) => formatSessionEntry(s, (s as any).rank));

    const pf = this.projectFilter('s.project_path', projectPath);
    const filterClause = pf.clause ? `AND ${pf.clause}` : '';
    const filterParams = [searchQuery, ...pf.params];

    const noteRows = (this.db.prepare(`
      SELECT n.id, n.ai_response, n.annotation, n.timestamp, n.note_type, fts.rank as rank, n.session_id
      FROM notes_fts fts
      JOIN notes n ON n.id = fts.note_id
      JOIN sessions s ON s.id = n.session_id
      WHERE fts.notes_fts MATCH ? ${filterClause}
    `).all(...filterParams) as any[]);
    const noteEntries = noteRows.map((n) => formatNoteEntry(n, n.rank));

    const obsRows = (this.db.prepare(`
      SELECT o.id, o.function_name, o.compressed_data, o.function_result, o.timestamp, fts.rank as rank
      FROM observations_fts fts
      JOIN observations o ON o.id = fts.observation_id
      JOIN sessions s ON s.id = o.session_id
      WHERE fts.observations_fts MATCH ? ${filterClause}
    `).all(...filterParams) as any[]);
    const obsEntries = obsRows.map((o) => formatObsEntry(o, o.rank));

    return [...sessionEntries, ...noteEntries, ...obsEntries]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  mergeIndexEntries(resultSets: IndexEntry[][], limit: number): IndexEntry[] {
    const byId = new Map<string, IndexEntry>();
    for (const set of resultSets) {
      for (const entry of set) {
        const existing = byId.get(entry.id);
        if (existing) {
          existing.score += entry.score;
        } else {
          byId.set(entry.id, { ...entry });
        }
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  searchNotes(projectPath: string, query: string, limit = 5): NoteWithSession[] {
    const searchQuery = this.buildSearchQuery(query);
    if (!searchQuery) return [];

    const pf = this.projectFilter('s.project_path', projectPath);
    const filterClause = pf.clause ? `AND ${pf.clause}` : '';
    return this.db.prepare(`
      SELECT n.*, s.created_at as session_created_at, s.user_prompt as session_user_prompt
      FROM notes_fts fts
      JOIN notes n ON n.id = fts.note_id
      JOIN sessions s ON s.id = n.session_id
      WHERE fts.notes_fts MATCH ?
        ${filterClause}
      ORDER BY fts.rank LIMIT ?
    `).all(searchQuery, ...pf.params, limit) as NoteWithSession[];
  }

  private static vectorToBlob(vector: Float32Array): Buffer {
    return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
  }

  private static blobToVector(blob: Buffer): Float32Array {
    return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
  }

  private static cosineSimilarity(a: Float32Array, b: Float32Array): number {
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  saveObservationEmbedding(observationId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE observations SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), observationId);
  }

  saveNoteEmbedding(noteId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE notes SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), noteId);
  }

  saveSessionEmbedding(sessionId: string, vector: Float32Array): void {
    this.db.prepare(`UPDATE sessions SET embedding = ? WHERE id = ?`)
      .run(MemoryDatabase.vectorToBlob(vector), sessionId);
  }

  /**
   * Brute-force cosine similarity over observations with a stored embedding,
   * scoped to a project.
   */
  semanticSearch(projectPath: string | undefined, queryVector: Float32Array, limit = 10): IndexEntry[] {
    const pf = this.projectFilter('s.project_path', projectPath);
    const baseClause = pf.clause ? `WHERE ${pf.clause} AND o.embedding IS NOT NULL` : 'WHERE o.embedding IS NOT NULL';

    const rows = this.db.prepare(`
      SELECT o.id, o.function_name, o.compressed_data, o.function_result, o.timestamp, o.embedding
      FROM observations o
      JOIN sessions s ON s.id = o.session_id
      ${baseClause}
    `).all(...pf.params) as any[];

    const truncate = (text: string | undefined, max = 150): string =>
      !text ? '' : text.length > max ? text.slice(0, max) + '…' : text;

    return rows
      .map((o) => ({
        id: o.id,
        type: 'observation' as const,
        title: o.function_name,
        snippet: truncate(o.compressed_data || o.function_result),
        date: o.timestamp,
        score: MemoryDatabase.cosineSimilarity(queryVector, MemoryDatabase.blobToVector(o.embedding))
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  closeStaleActiveSessions(projectPath: string, thresholdMs = MemoryDatabase.STALE_SESSION_MS): number {
    const now = Date.now();
    const cutoff = now - thresholdMs;
    const pf = this.projectFilter('project_path', projectPath);
    const projectClause = pf.clause ? `AND ${pf.clause}` : '';
    const result = this.db.prepare(
      `UPDATE sessions SET status = 'completed', ended_at = ?
       WHERE status = 'active' AND created_at < ? ${projectClause}`
    ).run(now, cutoff, ...pf.params);
    if ((result.changes as number) > 0) {
      const pfW = this.projectFilter('project_path', projectPath);
      const wClause = pfW.clause ? `AND ${pfW.clause}` : '';
      this.db.prepare(
        `UPDATE work_requests
         SET status = 'idle', stage = 'verifying', progress_pct = 80,
             agent_move = COALESCE(NULLIF(agent_move, 'Session active — awaiting next tool/user turn'), 'Ready for review or follow-up'),
             updated_at = ?
         WHERE status = 'working' ${wClause}
           AND session_id IN (SELECT id FROM sessions WHERE status != 'active' AND created_at < ?)`
      ).run(now, ...pfW.params, cutoff);
    }
    this.reconcileWorkViewState(projectPath, thresholdMs);
    return result.changes as number;
  }

  getStats(projectPath?: string): {
    sessions: number;
    notes: number;
    observations: number;
    tokensSaved: number;
    originalTokens: number;
    averageCompressionPct: number;
    lastSessionAt: number | null;
  } {
    const pfSess = this.projectFilter('project_path', projectPath);
    const whereSess = pfSess.clause ? `WHERE ${pfSess.clause}` : '';
    const pfJoin = this.projectFilter('s.project_path', projectPath);
    const whereJoin = pfJoin.clause ? `WHERE ${pfJoin.clause}` : '';
    const andJoin = pfJoin.clause ? `AND ${pfJoin.clause}` : '';

    const sessions = (this.db.prepare(`SELECT COUNT(*) as count FROM sessions ${whereSess}`).get(...pfSess.params) as { count: number }).count;
    const notes = (this.db.prepare(`SELECT COUNT(*) as count FROM notes n JOIN sessions s ON s.id = n.session_id ${whereJoin}`).get(...pfJoin.params) as { count: number }).count;
    const observations = (this.db.prepare(`SELECT COUNT(*) as count FROM observations o JOIN sessions s ON s.id = o.session_id ${whereJoin}`).get(...pfJoin.params) as { count: number }).count;
    const tokenStats = this.db.prepare(
      `SELECT COALESCE(SUM(o.tokens_saved), 0) as saved, COALESCE(SUM(o.original_tokens), 0) as original
       FROM observations o JOIN sessions s ON s.id = o.session_id
       WHERE o.status = 'compressed' ${andJoin}`
    ).get(...pfJoin.params) as { saved: number; original: number };
    const lastSession = this.db.prepare(
      `SELECT created_at FROM sessions ${whereSess} ORDER BY created_at DESC LIMIT 1`
    ).get(...pfSess.params) as { created_at: number } | undefined;

    return {
      sessions,
      notes,
      observations,
      tokensSaved: tokenStats.saved,
      originalTokens: tokenStats.original,
      averageCompressionPct: tokenStats.original > 0
        ? Number(((tokenStats.saved / tokenStats.original) * 100).toFixed(1))
        : 0,
      lastSessionAt: lastSession?.created_at ?? null
    };
  }

  deleteSession(sessionId: string): boolean {
    const result = this.db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
    return (result.changes as number) > 0;
  }

  deleteObservation(observationId: string): { deleted: boolean; sessionId?: string } {
    const row = this.db.prepare(
      `SELECT id, session_id, COALESCE(tokens_saved, 0) as tokens_saved FROM observations WHERE id = ?`
    ).get(observationId) as { id: string; session_id: string; tokens_saved: number } | undefined;
    if (!row) return { deleted: false };

    const tx = this.db.transaction(() => {
      this.db.prepare(`DELETE FROM observations WHERE id = ?`).run(observationId);
      this.db.prepare(
        `UPDATE sessions
         SET total_observations = MAX(0, total_observations - 1),
             tokens_saved = MAX(0, tokens_saved - ?)
         WHERE id = ?`
      ).run(row.tokens_saved, row.session_id);
    });
    tx();
    return { deleted: true, sessionId: row.session_id };
  }

  getSessionDetail(sessionId: string): {
    session: Session;
    observations: Observation[];
    notes: Note[];
    checkpoints: SummaryCheckpoint[];
  } | null {
    const session = this.getSession(sessionId);
    if (!session) return null;
    return {
      session,
      observations: this.getObservationsForSession(sessionId),
      notes: this.getNotesForSession(sessionId),
      checkpoints: this.getCheckpointsForSession(sessionId),
    };
  }

  pruneSessions(projectPath: string, olderThanDays: number): number {
    const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    const pf = this.projectFilter('project_path', projectPath);
    const projectClause = pf.clause ? `AND ${pf.clause}` : '';
    const result = this.db.prepare(
      `DELETE FROM sessions WHERE status != 'active' AND created_at < ? ${projectClause}`
    ).run(cutoff, ...pf.params);
    return result.changes as number;
  }

  getAllProjectPaths(): string[] {
    const rows = this.db.prepare(
      `SELECT DISTINCT project_path FROM sessions WHERE project_path IS NOT NULL AND project_path != ''`
    ).all() as { project_path: string }[];
    return Array.from(new Set(rows.map((r) => MemoryDatabase.normalizeProjectPath(r.project_path)).filter(Boolean)));
  }

  getPaginatedObservations(
    offset = 0,
    limit = 20,
    projectPath?: string,
    observationType?: string
  ): { items: (Observation & { project_path?: string })[]; total: number } {
    const clauses: string[] = [];
    const params: any[] = [];
    if (projectPath && projectPath !== 'all') {
      if (projectPath.includes('/') || projectPath.includes('\\')) {
        const pf = this.projectFilter('s.project_path', projectPath);
        clauses.push(pf.clause);
        params.push(...pf.params);
      } else {
        clauses.push("(s.project_path = ? OR REPLACE(s.project_path, '\\', '/') LIKE ?)");
        params.push(projectPath, `%/${projectPath}`);
      }
    }
    if (observationType && observationType !== 'all') {
      clauses.push("LOWER(COALESCE(o.observation_type, '')) = LOWER(?)");
      params.push(observationType);
    }
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const totalRow = this.prep(
      `SELECT COUNT(*) as count FROM observations o JOIN sessions s ON s.id = o.session_id ${whereClause}`
    ).get(...params) as { count: number };

    const items = this.prep(
      `SELECT o.id, o.session_id, o.function_name, o.function_args, o.function_result,
              o.compressed_data, o.original_tokens, o.compressed_tokens, o.tokens_saved,
              o.timestamp, o.status, o.observation_type, o.content_hash, o.concepts, s.project_path
       FROM observations o
       JOIN sessions s ON s.id = o.session_id
       ${whereClause}
       ORDER BY o.timestamp DESC
       LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as (Observation & { project_path?: string })[];

    return { items, total: totalRow.count };
  }

  private getPaginatedSessionsWithField(
    column: 'summary' | 'user_prompt',
    offset = 0,
    limit = 20,
    projectPath?: string
  ): { items: Session[]; total: number } {
    let whereClause = `WHERE s.${column} IS NOT NULL AND s.${column} != ''`;
    const params: any[] = [];
    if (projectPath && projectPath !== 'all') {
      if (projectPath.includes('/') || projectPath.includes('\\')) {
        const pf = this.projectFilter('s.project_path', projectPath);
        whereClause += ` AND ${pf.clause}`;
        params.push(...pf.params);
      } else {
        whereClause += " AND (s.project_path = ? OR REPLACE(s.project_path, '\\', '/') LIKE ?)";
        params.push(projectPath, `%/${projectPath}`);
      }
    }

    const totalRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM sessions s ${whereClause}`
    ).get(...params) as { count: number };

    const items = this.db.prepare(
      `SELECT s.* FROM sessions s ${whereClause} ORDER BY s.created_at DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as Session[];

    return { items, total: totalRow.count };
  }

  getPaginatedSummaries(
    offset = 0,
    limit = 20,
    projectPath?: string
  ): { items: Session[]; total: number } {
    const clauses: string[] = [
      `((s.summary IS NOT NULL AND s.summary != '') OR EXISTS (SELECT 1 FROM session_summary_checkpoints c WHERE c.session_id = s.id))`
    ];
    const params: any[] = [];
    if (projectPath && projectPath !== 'all') {
      if (projectPath.includes('/') || projectPath.includes('\\')) {
        const pf = this.projectFilter('s.project_path', projectPath);
        clauses.push(pf.clause);
        params.push(...pf.params);
      } else {
        clauses.push("(s.project_path = ? OR REPLACE(s.project_path, '\\', '/') LIKE ?)");
        params.push(projectPath, `%/${projectPath}`);
      }
    }
    const whereClause = `WHERE ${clauses.join(' AND ')}`;
    const totalRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM sessions s ${whereClause}`
    ).get(...params) as { count: number };

    const items = this.prep(
      `SELECT s.id, s.project_path, s.user_prompt, s.custom_title, s.conversation_id,
              s.summary, s.summary_json, s.created_at, s.ended_at, s.status,
              s.total_observations, s.tokens_saved
       FROM sessions s ${whereClause}
       ORDER BY COALESCE(
         s.ended_at,
         (SELECT MAX(c.created_at) FROM session_summary_checkpoints c WHERE c.session_id = s.id),
         s.created_at
       ) DESC
       LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as Session[];

    return { items, total: totalRow.count };
  }

  private getObservationsForTitleDerivation(sessionIds: string[]): Map<string, Observation[]> {
    const map = new Map<string, Observation[]>();
    if (sessionIds.length === 0) return map;
    const placeholders = sessionIds.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT id, session_id, function_name, function_args, compressed_data, timestamp, status, observation_type
       FROM observations WHERE session_id IN (${placeholders}) ORDER BY timestamp ASC`
    ).all(...sessionIds) as Observation[];
    for (const r of rows) {
      const list = map.get(r.session_id);
      if (list) list.push(r);
      else map.set(r.session_id, [r]);
    }
    return map;
  }

  private needsObservationsForTitle(s: Session): boolean {
    if (s.custom_title && s.custom_title.trim()) return false;
    const p = (s.user_prompt || '').trim();
    if (p && !/^Session\s+(for|in)\s+/i.test(p) && !isLowSignalPrompt(p)) return false;
    if (s.summary_json) {
      try {
        const parsed = JSON.parse(s.summary_json);
        if (typeof parsed?.headline === 'string' && parsed.headline.trim()) return false;
      } catch { }
    }
    return true;
  }

  getPaginatedSummariesWithMeta(
    offset = 0,
    limit = 20,
    projectPath?: string
  ): { items: Array<{ session: Session; observations: Observation[]; latestCheckpoint?: SummaryCheckpoint }>; total: number } {
    const { items: sessions, total } = this.getPaginatedSummaries(offset, limit, projectPath);
    if (sessions.length === 0) return { items: [], total };

    const ids = sessions.map((s) => s.id);
    const placeholders = ids.map(() => '?').join(',');
    const chkRows = this.db.prepare(
      `SELECT c.* FROM session_summary_checkpoints c
       JOIN (
         SELECT session_id, MAX(created_at) as max_ts
         FROM session_summary_checkpoints
         WHERE session_id IN (${placeholders})
         GROUP BY session_id
       ) m ON m.session_id = c.session_id AND c.created_at = m.max_ts
       ORDER BY c.rowid DESC`
    ).all(...ids) as SummaryCheckpoint[];
    const chkMap = new Map<string, SummaryCheckpoint>();
    for (const c of chkRows) {
      if (!chkMap.has(c.session_id)) chkMap.set(c.session_id, c);
    }

    const needObsIds = sessions.filter((s) => this.needsObservationsForTitle(s)).map((s) => s.id);
    const obsMap = this.getObservationsForTitleDerivation(needObsIds);

    return {
      items: sessions.map((session) => ({
        session,
        observations: obsMap.get(session.id) || [],
        latestCheckpoint: chkMap.get(session.id),
      })),
      total,
    };
  }

  getPaginatedSessionsWithMeta(
    offset = 0,
    limit = 50,
    projectPath?: string,
    query?: string
  ): { items: Array<Session & { notes_count: number; short_id: string; observations: Observation[] }>; total: number } {
    const { items, total } = this.getPaginatedSessions(offset, limit, projectPath, query);
    if (items.length === 0) return { items: [], total };
    const needObsIds = items.filter((s) => this.needsObservationsForTitle(s)).map((s) => s.id);
    const obsMap = this.getObservationsForTitleDerivation(needObsIds);
    return {
      items: items.map((s) => ({ ...s, observations: obsMap.get(s.id) || [] })),
      total,
    };
  }

  getPaginatedPrompts(
    offset = 0,
    limit = 20,
    projectPath?: string
  ): { items: Session[]; total: number } {
    return this.getPaginatedSessionsWithField('user_prompt', offset, limit, projectPath);
  }

  getPaginatedSessions(
    offset = 0,
    limit = 50,
    projectPath?: string,
    query?: string
  ): { items: Array<Session & { notes_count: number; short_id: string }>; total: number } {
    const clauses: string[] = [];
    const params: any[] = [];
    if (projectPath && projectPath !== 'all') {
      if (projectPath.includes('/') || projectPath.includes('\\')) {
        const pf = this.projectFilter('s.project_path', projectPath);
        clauses.push(pf.clause);
        params.push(...pf.params);
      } else {
        clauses.push("(s.project_path = ? OR REPLACE(s.project_path, '\\', '/') LIKE ?)");
        params.push(projectPath, `%/${projectPath}`);
      }
    }
    const q = (query || '').trim().toLowerCase();
    if (q) {
      clauses.push(`(LOWER(COALESCE(s.custom_title, '')) LIKE ? OR LOWER(COALESCE(s.user_prompt, '')) LIKE ? OR LOWER(COALESCE(s.summary, '')) LIKE ?)`);
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const totalRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM sessions s ${whereClause}`
    ).get(...params) as { count: number };
    const rows = this.db.prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM notes n WHERE n.session_id = s.id) as notes_count
       FROM sessions s
       ${whereClause}
       ORDER BY s.created_at DESC
       LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as Array<Session & { notes_count: number }>;
    return {
      items: rows.map((s) => ({ ...s, short_id: s.id.replace(/^sess_/, '').slice(0, 8) })),
      total: totalRow.count,
    };
  }

  getObservationTypeCounts(projectPath?: string): Record<string, number> {
    let whereObs = '';
    const obsParams: any[] = [];
    let whereSess = '';
    const sessParams: any[] = [];
    if (projectPath && projectPath !== 'all') {
      if (projectPath.includes('/') || projectPath.includes('\\')) {
        const pfObs = this.projectFilter('s.project_path', projectPath);
        whereObs = `WHERE ${pfObs.clause}`;
        obsParams.push(...pfObs.params);
        const pfSess = this.projectFilter('project_path', projectPath);
        whereSess = `WHERE ${pfSess.clause}`;
        sessParams.push(...pfSess.params);
      } else {
        whereObs = "WHERE (s.project_path = ? OR REPLACE(s.project_path, '\\', '/') LIKE ?)";
        obsParams.push(projectPath, `%/${projectPath}`);
        whereSess = "WHERE (project_path = ? OR REPLACE(project_path, '\\', '/') LIKE ?)";
        sessParams.push(projectPath, `%/${projectPath}`);
      }
    }

    const counts: Record<string, number> = {
      all: 0,
      prompt: 0,
      summary: 0,
      discovery: 0,
      change: 0,
      feature: 0,
      decision: 0,
      bugfix: 0,
      security_note: 0,
      other: 0,
    };

    const obsRows = this.db.prepare(
      `SELECT COALESCE(NULLIF(o.observation_type, ''), 'other') as kind, COUNT(*) as count
       FROM observations o JOIN sessions s ON s.id = o.session_id
       ${whereObs}
       GROUP BY kind`
    ).all(...obsParams) as Array<{ kind: string; count: number }>;
    for (const r of obsRows) {
      const k = r.kind.toLowerCase();
      if (k in counts) counts[k] += r.count;
      else counts.other += r.count;
      counts.all += r.count;
    }

    const promptRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM sessions ${whereSess ? whereSess + ' AND' : 'WHERE'} user_prompt IS NOT NULL AND user_prompt != ''`
    ).get(...sessParams) as { count: number };
    counts.prompt = promptRow.count;
    counts.all += promptRow.count;

    const summaryRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM sessions s
       ${whereSess ? whereSess.replace(/project_path/g, 's.project_path') + ' AND' : 'WHERE'}
       ((s.summary IS NOT NULL AND s.summary != '') OR EXISTS (SELECT 1 FROM session_summary_checkpoints c WHERE c.session_id = s.id))`
    ).get(...sessParams) as { count: number };
    counts.summary = summaryRow.count;
    counts.all += summaryRow.count;

    const secRow = this.db.prepare(
      `SELECT COUNT(*) as count FROM notes n JOIN sessions s ON s.id = n.session_id
       ${whereObs ? whereObs + " AND n.note_type = 'security'" : "WHERE n.note_type = 'security'"}`
    ).get(...obsParams) as { count: number };
    counts.security_note = secRow.count;
    counts.all += secRow.count;

    return counts;
  }

  searchHybrid(
    projectPath: string | undefined,
    query: string,
    queryVector: Float32Array | null,
    limit = 20
  ): IndexEntry[] {
    const keywordHits = this.searchIndex(projectPath, query, limit);
    if (!queryVector) return keywordHits;
    const semanticHits = this.semanticSearch(projectPath, queryVector, limit)
      .filter((r) => r.score >= 0.3)
      .map((r) => ({ ...r, score: r.score * 2 }));
    return this.mergeIndexEntries([keywordHits, semanticHits], limit);
  }

  private isGenericWorkTitle(title?: string | null): boolean {
    const t = (title || '').trim();
    return !t || /^Session\s+(for|in)\s+/i.test(t) || isLowSignalPrompt(t);
  }

  deriveWorkRequestTitle(session: Session, observations?: Observation[], fallbackTitle?: string): string {
    const custom = (session.custom_title || '').trim();
    if (custom && !/^Session\s+(for|in)\s+/i.test(custom)) return custom.slice(0, 140);

    const prompt = (session.user_prompt || '').trim();
    if (prompt && !isLowSignalPrompt(prompt)) return prompt.slice(0, 140);

    if (session.summary_json) {
      try {
        const structured = JSON.parse(session.summary_json) as StructuredSummary;
        if (structured?.headline?.trim()) return structured.headline.trim().slice(0, 140);
      } catch { }
    }

    if (session.summary) {
      const firstBullet = session.summary
        .split(/\r?\n/)
        .map((l) => l.replace(/^[\-\*•#\s]+/, '').trim())
        .find((l) => l.length >= 6);
      if (firstBullet) return firstBullet.slice(0, 140);
    }

    const obsList = observations ?? this.getObservationsForSession(session.id);
    for (const obs of obsList) {
      if (obs.function_name === 'turn_synthesis' && obs.compressed_data) {
        const line = obs.compressed_data.split(/\r?\n/)[0]?.trim();
        if (line) return line.slice(0, 140);
      }
    }

    if (obsList.length > 0) {
      const actionWords: string[] = [];
      const files: string[] = [];
      for (const obs of obsList.slice(0, 8)) {
        const fn = (obs.function_name || '').toLowerCase();
        if (fn.includes('write') || fn.includes('edit') || fn.includes('replace') || fn.includes('create')) {
          actionWords.push('Edit');
        } else if (fn.includes('read') || fn.includes('view') || fn.includes('search') || fn.includes('grep') || fn.includes('find')) {
          actionWords.push('Investigate');
        } else if (fn.includes('run') || fn.includes('test') || fn.includes('command')) {
          actionWords.push('Run');
        }
        try {
          const args = obs.function_args ? JSON.parse(obs.function_args) : {};
          const f = args.path || args.TargetFile || args.filePath || args.AbsolutePath;
          if (typeof f === 'string' && f) files.push(path.basename(f));
        } catch { }
      }
      const uniqueActions = Array.from(new Set(actionWords));
      const uniqueFiles = Array.from(new Set(files)).slice(0, 2);
      if (uniqueActions.length > 0) {
        const hint = uniqueFiles.length > 0 ? ` (${uniqueFiles.join(', ')})` : '';
        return `${uniqueActions.join(' + ')} in ${path.basename(session.project_path || 'workspace')}${hint}`.slice(0, 140);
      }
      const firstCompressed = obsList[0].compressed_data?.split(/\r?\n/)[0]?.trim();
      if (firstCompressed) return firstCompressed.slice(0, 140);
    }

    if (prompt && !/^Session\s+(for|in)\s+/i.test(prompt)) return prompt.slice(0, 140);
    if (fallbackTitle && fallbackTitle.trim()) return fallbackTitle.trim().slice(0, 140);
    return `Session in ${path.basename(session.project_path || 'workspace')}`.slice(0, 140);
  }

  ensureWorkRequestForSession(
    session: Session,
    patch: Partial<Pick<WorkRequest, 'focus_area_id' | 'title' | 'summary' | 'agent_move' | 'status' | 'stage' | 'progress_pct'>> = {}
  ): WorkRequest {
    const existing = this.db.prepare(
      `SELECT * FROM work_requests WHERE session_id = ? LIMIT 1`
    ).get(session.id) as WorkRequest | undefined;
    const now = Date.now();
    if (existing) {
      const upgradedTitle = !patch.title && this.isGenericWorkTitle(existing.title)
        ? this.deriveWorkRequestTitle(session, undefined, existing.title)
        : existing.title;
      const next: WorkRequest = {
        ...existing,
        focus_area_id: patch.focus_area_id !== undefined ? patch.focus_area_id : existing.focus_area_id,
        title: (patch.title || upgradedTitle).slice(0, 140),
        summary: patch.summary !== undefined ? patch.summary : existing.summary,
        agent_move: patch.agent_move !== undefined ? patch.agent_move : existing.agent_move,
        status: patch.status || existing.status,
        stage: patch.stage || existing.stage,
        progress_pct: typeof patch.progress_pct === 'number' ? patch.progress_pct : existing.progress_pct,
        reviewed_at: now,
        updated_at: now,
      };
      this.db.prepare(
        `UPDATE work_requests
         SET focus_area_id = ?, title = ?, summary = ?, agent_move = ?, status = ?, stage = ?, progress_pct = ?, reviewed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        next.focus_area_id ?? null,
        next.title,
        next.summary ?? null,
        next.agent_move ?? null,
        next.status,
        next.stage,
        next.progress_pct,
        next.reviewed_at,
        next.updated_at,
        next.id
      );
      return next;
    }

    const title = (patch.title || this.deriveWorkRequestTitle(session)).slice(0, 140);
    const defaultStatus: WorkRequestStatus = session.status === 'active' ? 'working' : 'idle';
    const row: WorkRequest = {
      id: `req_${randomUUID()}`,
      session_id: session.id,
      focus_area_id: patch.focus_area_id ?? null,
      project_path: MemoryDatabase.normalizeProjectPath(session.project_path || ''),
      title,
      summary: patch.summary ?? session.summary ?? null,
      agent_move: patch.agent_move ?? null,
      status: patch.status ?? defaultStatus,
      stage: patch.stage ?? (session.status === 'active' ? 'building' : 'verifying'),
      progress_pct: patch.progress_pct ?? (session.status === 'active' ? 35 : 85),
      started_at: session.created_at,
      reviewed_at: now,
      updated_at: now,
    };
    this.db.prepare(
      `INSERT INTO work_requests (
        id, session_id, focus_area_id, project_path, title, summary, agent_move,
        status, stage, progress_pct, started_at, reviewed_at, updated_at
      ) VALUES (@id, @session_id, @focus_area_id, @project_path, @title, @summary, @agent_move,
        @status, @stage, @progress_pct, @started_at, @reviewed_at, @updated_at)`
    ).run(row);
    return row;
  }

  moveWorkRequestFocus(requestId: string, focusAreaId: string | null): boolean {
    const res = this.db.prepare(
      `UPDATE work_requests SET focus_area_id = ?, updated_at = ? WHERE id = ?`
    ).run(focusAreaId, Date.now(), requestId);
    return (res.changes as number) > 0;
  }

  static readonly ALLOWED_WORK_TRANSITIONS: Record<WorkRequestStatus, WorkRequestStatus[]> = {
    working: ['needs_you', 'shipped', 'idle'],
    needs_you: ['working', 'shipped', 'idle'],
    idle: ['working', 'needs_you', 'shipped'],
    shipped: ['working', 'idle'],
  };

  transitionWorkRequest(
    requestId: string,
    nextStatus: WorkRequestStatus,
    opts: { agentMove?: string; progressPct?: number; stage?: WorkStage } = {}
  ): { ok: boolean; request?: WorkRequest; error?: string; code?: 404 | 400 } {
    const existing = this.db.prepare(`SELECT * FROM work_requests WHERE id = ?`).get(requestId) as WorkRequest | undefined;
    if (!existing) {
      return { ok: false, error: 'Request not found', code: 404 };
    }
    if (existing.status !== nextStatus) {
      const allowed = MemoryDatabase.ALLOWED_WORK_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(nextStatus)) {
        return {
          ok: false,
          error: `Invalid transition from ${existing.status} to ${nextStatus}`,
          code: 400,
        };
      }
    }

    const stage: WorkStage = opts.stage ?? (
      nextStatus === 'shipped'
        ? 'shipped'
        : nextStatus === 'working'
          ? 'building'
          : 'verifying'
    );
    const progressPct = typeof opts.progressPct === 'number'
      ? Math.max(0, Math.min(100, Math.round(opts.progressPct)))
      : (nextStatus === 'shipped' ? 100 : existing.progress_pct);
    const agentMove = opts.agentMove !== undefined
      ? opts.agentMove
      : (nextStatus === 'shipped'
          ? 'Completed'
          : nextStatus === 'needs_you'
            ? (existing.agent_move || 'Waiting for your review or input')
            : existing.agent_move);
    const now = Date.now();

    this.db.prepare(
      `UPDATE work_requests
       SET status = ?, stage = ?, progress_pct = ?, agent_move = ?, reviewed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextStatus, stage, progressPct, agentMove ?? null, now, now, requestId);

    const updated = this.db.prepare(`SELECT * FROM work_requests WHERE id = ?`).get(requestId) as WorkRequest;
    return { ok: true, request: updated };
  }

  updateWorkRequestStatus(requestId: string, status: WorkRequestStatus): boolean {
    const stage: WorkStage = status === 'shipped' ? 'shipped' : status === 'working' ? 'building' : 'verifying';
    const progress = status === 'shipped' ? 100 : undefined;
    const res = progress !== undefined
      ? this.db.prepare(`UPDATE work_requests SET status = ?, stage = ?, progress_pct = ?, updated_at = ? WHERE id = ?`).run(status, stage, progress, Date.now(), requestId)
      : this.db.prepare(`UPDATE work_requests SET status = ?, updated_at = ? WHERE id = ?`).run(status, Date.now(), requestId);
    return (res.changes as number) > 0;
  }

  upsertFocusAreaSuggestion(title: string, description: string, quote?: string): FocusArea {
    const cleanTitle = title.trim().slice(0, 90) || 'General Development';
    const sanitizedQuote = cleanFocusQuote(quote);
    const existing = this.db.prepare(
      `SELECT * FROM focus_areas WHERE LOWER(title) = LOWER(?) AND status != 'dismissed' LIMIT 1`
    ).get(cleanTitle) as FocusArea | undefined;
    const now = Date.now();
    if (existing) {
      let quotes: string[] = [];
      try { quotes = JSON.parse(existing.sample_quotes_json || '[]'); } catch { quotes = []; }
      quotes = quotes.map((q) => cleanFocusQuote(q)).filter((q): q is string => Boolean(q));
      if (sanitizedQuote && !quotes.includes(sanitizedQuote)) {
        quotes = [sanitizedQuote, ...quotes].slice(0, 8);
      }
      const nextDesc = existing.description || description;
      this.db.prepare(
        `UPDATE focus_areas SET ask_count = ask_count + 1, description = ?, sample_quotes_json = ?, updated_at = ? WHERE id = ?`
      ).run(nextDesc, JSON.stringify(quotes), now, existing.id);
      return { ...existing, ask_count: existing.ask_count + 1, description: nextDesc, sample_quotes_json: JSON.stringify(quotes), updated_at: now };
    }

    const artworks = ['workspace', 'momentum', 'storytelling', 'knowledge', 'sync', 'wellbeing'];
    const artworkKey = artworks[Math.abs(cleanTitle.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % artworks.length];
    const quotes = sanitizedQuote ? [sanitizedQuote] : [];
    const fa: FocusArea = {
      id: `fa_${randomUUID().slice(0, 12)}`,
      title: cleanTitle,
      description: description.trim() || `Ongoing work around ${cleanTitle}.`,
      status: 'suggested',
      artwork_key: artworkKey,
      ask_count: 1,
      sample_quotes_json: JSON.stringify(quotes),
      merged_into_id: null,
      created_at: now,
      updated_at: now,
    };
    this.db.prepare(
      `INSERT INTO focus_areas (id, title, description, status, artwork_key, ask_count, sample_quotes_json, merged_into_id, created_at, updated_at)
       VALUES (@id, @title, @description, @status, @artwork_key, @ask_count, @sample_quotes_json, @merged_into_id, @created_at, @updated_at)`
    ).run(fa);
    return fa;
  }

  curateFocusArea(
    focusId: string,
    action: 'keep' | 'rename' | 'merge' | 'dismiss' | 'done',
    payload: { title?: string; description?: string; targetId?: string } = {}
  ): FocusArea | null {
    const existing = this.db.prepare(`SELECT * FROM focus_areas WHERE id = ?`).get(focusId) as FocusArea | undefined;
    if (!existing) return null;
    const now = Date.now();
    if (action === 'keep') {
      this.db.prepare(`UPDATE focus_areas SET status = 'kept', updated_at = ? WHERE id = ?`).run(now, focusId);
    } else if (action === 'dismiss') {
      this.db.prepare(`UPDATE focus_areas SET status = 'dismissed', updated_at = ? WHERE id = ?`).run(now, focusId);
    } else if (action === 'done') {
      this.db.prepare(`UPDATE focus_areas SET status = 'done', updated_at = ? WHERE id = ?`).run(now, focusId);
    } else if (action === 'rename') {
      const nextTitle = (payload.title || existing.title).trim();
      const nextDesc = payload.description !== undefined ? payload.description.trim() : existing.description;
      this.db.prepare(`UPDATE focus_areas SET title = ?, description = ?, updated_at = ? WHERE id = ?`).run(nextTitle, nextDesc, now, focusId);
    } else if (action === 'merge' && payload.targetId && payload.targetId !== focusId) {
      const target = this.db.prepare(`SELECT * FROM focus_areas WHERE id = ?`).get(payload.targetId) as FocusArea | undefined;
      if (!target) return null;
      this.db.prepare(`UPDATE work_requests SET focus_area_id = ?, updated_at = ? WHERE focus_area_id = ?`).run(target.id, now, focusId);
      this.db.prepare(`UPDATE focus_areas SET ask_count = ask_count + ?, updated_at = ? WHERE id = ?`).run(existing.ask_count, now, target.id);
      this.db.prepare(`UPDATE focus_areas SET status = 'dismissed', merged_into_id = ?, updated_at = ? WHERE id = ?`).run(target.id, now, focusId);
    }
    return this.db.prepare(`SELECT * FROM focus_areas WHERE id = ?`).get(focusId) as FocusArea | null;
  }

  listFocusAreas(): FocusArea[] {
    return this.db.prepare(
      `SELECT * FROM focus_areas WHERE status != 'dismissed' ORDER BY CASE status WHEN 'kept' THEN 0 WHEN 'suggested' THEN 1 ELSE 2 END, ask_count DESC, updated_at DESC`
    ).all() as FocusArea[];
  }

  addBuildStoryEntry(
    sessionId: string,
    projectPath: string,
    title: string,
    narrative: string,
    requestId?: string,
    milestone?: string,
    filesCount = 0
  ): BuildStoryEntry {
    const existing = this.db.prepare(
      `SELECT * FROM build_story_entries WHERE session_id = ? LIMIT 1`
    ).get(sessionId) as BuildStoryEntry | undefined;
    const now = Date.now();
    const cleanMilestone = milestone?.trim() ? milestone.trim().slice(0, 80) : null;
    if (existing) {
      this.db.prepare(
        `UPDATE build_story_entries
         SET title = ?, narrative = ?, request_id = COALESCE(?, request_id),
             milestone = COALESCE(?, milestone), files_count = MAX(COALESCE(files_count, 0), ?), entry_date = ?
         WHERE id = ?`
      ).run(title, narrative, requestId ?? null, cleanMilestone, filesCount, now, existing.id);
      return {
        ...existing,
        title,
        narrative,
        request_id: requestId ?? existing.request_id,
        milestone: cleanMilestone ?? existing.milestone ?? null,
        files_count: Math.max(Number(existing.files_count || 0), filesCount),
        entry_date: now,
      };
    }
    const entry: BuildStoryEntry = {
      id: `story_${randomUUID().slice(0, 12)}`,
      session_id: sessionId,
      request_id: requestId ?? null,
      project_path: MemoryDatabase.normalizeProjectPath(projectPath || ''),
      title: title.slice(0, 140),
      narrative,
      milestone: cleanMilestone,
      files_count: filesCount,
      entry_date: now,
    };
    this.db.prepare(
      `INSERT INTO build_story_entries (id, session_id, request_id, project_path, title, narrative, milestone, files_count, entry_date)
       VALUES (@id, @session_id, @request_id, @project_path, @title, @narrative, @milestone, @files_count, @entry_date)`
    ).run(entry);
    return entry;
  }

  getBuildStoryOverview(projectPath?: string): {
    entries: Array<BuildStoryEntry & { focus_area_id?: string | null; focus_area_title?: string | null }>;
    groupedByFocus: Array<{ focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>;
    velocity: BuildStoryVelocity;
  } {
    const pf = this.projectFilter('b.project_path', projectPath);
    const whereClause = pf.clause ? `WHERE ${pf.clause}` : '';
    const entries = this.db.prepare(
      `SELECT b.*, w.focus_area_id, f.title as focus_area_title
       FROM build_story_entries b
       LEFT JOIN work_requests w ON w.id = b.request_id OR w.session_id = b.session_id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       ${whereClause}
       ORDER BY b.entry_date DESC
       LIMIT 60`
    ).all(...pf.params) as Array<BuildStoryEntry & { focus_area_id?: string | null; focus_area_title?: string | null }>;

    const groupMap = new Map<string, { focusAreaId: string | null; focusTitle: string; entries: BuildStoryEntry[] }>();
    for (const e of entries) {
      const key = e.focus_area_id || '__other__';
      const existing = groupMap.get(key);
      if (existing) {
        existing.entries.push(e);
      } else {
        groupMap.set(key, {
          focusAreaId: e.focus_area_id || null,
          focusTitle: e.focus_area_title || 'General Milestones',
          entries: [e],
        });
      }
    }

    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const thisWeekStart = now - weekMs;
    const prevWeekStart = now - 2 * weekMs;

    const pfSess = this.projectFilter('project_path', projectPath);
    const andSess = pfSess.clause ? `AND ${pfSess.clause}` : '';
    const sessionsThisWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM sessions WHERE created_at >= ? ${andSess}`
    ).get(thisWeekStart, ...pfSess.params) as { c: number }).c;
    const sessionsPrevWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM sessions WHERE created_at >= ? AND created_at < ? ${andSess}`
    ).get(prevWeekStart, thisWeekStart, ...pfSess.params) as { c: number }).c;

    const pfReq = this.projectFilter('project_path', projectPath);
    const andReq = pfReq.clause ? `AND ${pfReq.clause}` : '';
    const shippedThisWeek = (this.db.prepare(
      `SELECT COUNT(*) as c FROM work_requests WHERE status = 'shipped' AND updated_at >= ? ${andReq}`
    ).get(thisWeekStart, ...pfReq.params) as { c: number }).c;

    const filesTouchedThisWeek = entries
      .filter((e) => e.entry_date >= thisWeekStart)
      .reduce((sum, e) => sum + Number(e.files_count || 0), 0);

    const weeklyTrendPct = sessionsPrevWeek > 0
      ? Math.round(((sessionsThisWeek - sessionsPrevWeek) / sessionsPrevWeek) * 100)
      : (sessionsThisWeek > 0 ? 100 : 0);

    return {
      entries,
      groupedByFocus: Array.from(groupMap.values()),
      velocity: {
        sessionsThisWeek,
        sessionsPrevWeek,
        filesTouchedThisWeek,
        shippedThisWeek,
        weeklyTrendPct,
      },
    };
  }

  /**
   * Hydrates unlinked historical sessions into work_requests / build_story_entries
   * deterministically so upgraded databases immediately populate Work View.
   */
  private hydrateLegacySessionsIntoWorkView(projectPath?: string): void {
    const recent = this.getRecentSessions(projectPath, 40, true);
    for (const s of recent) {
      if (s.total_observations === 0 && !s.summary && (!s.user_prompt || /^Session for\s+/i.test(s.user_prompt))) {
        continue;
      }
      const hasReq = this.db.prepare(`SELECT 1 FROM work_requests WHERE session_id = ? LIMIT 1`).get(s.id);
      if (hasReq) continue;
      let structured: StructuredSummary | null = null;
      if (s.summary_json) {
        try { structured = JSON.parse(s.summary_json); } catch { }
      }
      const isStaleActive = s.status === 'active' && (Date.now() - s.created_at > MemoryDatabase.STALE_SESSION_MS);
      const isDone = s.status !== 'active' && (!structured?.openItems || structured.openItems.length === 0);
      const status: WorkRequestStatus = (s.status === 'active' && !isStaleActive) ? 'working' : (isDone ? 'shipped' : 'idle');
      const agentMove = structured?.openItems?.[0] || (s.status === 'active' ? 'Session active — awaiting next tool/user turn' : 'Ready for review or follow-up');
      const req = this.ensureWorkRequestForSession(s, {
        status,
        stage: status === 'shipped' ? 'shipped' : status === 'working' ? 'building' : 'verifying',
        progress_pct: status === 'shipped' ? 100 : status === 'working' ? 50 : 80,
        agent_move: agentMove,
        summary: s.summary || undefined,
      });
      if (s.summary) {
        this.addBuildStoryEntry(s.id, s.project_path, req.title, s.summary, req.id);
      }
    }
  }

  /**
   * Reconciles stale 'working' work_requests whose session ended or has had no
   * observation/checkpoint activity within staleWorkingMs, and backfills
   * generic fallback titles ("Session in ...") with meaningful titles.
   */
  reconcileWorkViewState(
    projectPath?: string,
    staleWorkingMs = MemoryDatabase.STALE_WORKING_REQUEST_MS
  ): void {
    const now = Date.now();
    const pf = this.projectFilter('w.project_path', projectPath);
    const andFilter = pf.clause ? `AND ${pf.clause}` : '';

    const workingRows = this.db.prepare(
      `SELECT w.id, w.session_id, w.updated_at as req_updated_at, s.status as session_status, s.summary, s.summary_json, s.created_at as session_created_at,
              COALESCE((SELECT MAX(o.timestamp) FROM observations o WHERE o.session_id = s.id), 0) as last_obs_at,
              COALESCE((SELECT MAX(c.created_at) FROM session_summary_checkpoints c WHERE c.session_id = s.id), 0) as last_chkpt_at
       FROM work_requests w
       JOIN sessions s ON s.id = w.session_id
       WHERE w.status = 'working' ${andFilter}`
    ).all(...pf.params) as Array<{
      id: string;
      session_id: string;
      req_updated_at: number;
      session_status: SessionStatus;
      summary: string | null;
      summary_json: string | null;
      session_created_at: number;
      last_obs_at: number;
      last_chkpt_at: number;
    }>;

    const updateStatusStmt = this.db.prepare(
      `UPDATE work_requests SET status = ?, stage = ?, progress_pct = ?, agent_move = ?, updated_at = ? WHERE id = ?`
    );

    for (const row of workingRows) {
      const lastActivity = Math.max(row.session_created_at, row.last_obs_at, row.last_chkpt_at);
      const isEnded = row.session_status !== 'active';
      const reqUntouched = now - row.req_updated_at > staleWorkingMs;
      const isStale = now - lastActivity > staleWorkingMs && reqUntouched;
      if (!(isEnded && reqUntouched) && !isStale) continue;

      let openItems: string[] = [];
      if (row.summary_json) {
        try {
          const parsed = JSON.parse(row.summary_json) as StructuredSummary;
          if (Array.isArray(parsed?.openItems)) openItems = parsed.openItems;
        } catch { }
      }
      const nextStatus: WorkRequestStatus = isEnded && openItems.length === 0 && row.summary ? 'shipped' : 'idle';
      const nextStage: WorkStage = nextStatus === 'shipped' ? 'shipped' : 'verifying';
      const nextProgress = nextStatus === 'shipped' ? 100 : 80;
      const nextMove = nextStatus === 'shipped'
        ? 'Completed'
        : (openItems[0] || 'Ready for review or follow-up');
      updateStatusStmt.run(nextStatus, nextStage, nextProgress, nextMove, now, row.id);
    }

    const genericRows = this.db.prepare(
      `SELECT w.id as req_id, w.title as req_title, w.summary as req_summary, s.*
       FROM work_requests w
       JOIN sessions s ON s.id = w.session_id
       WHERE (w.title LIKE 'Session in %' OR w.title LIKE 'Session for %'
              OR LOWER(w.title) IN ('continue', 'go inline', 'apply the changes')
              OR (w.summary IS NULL AND s.summary IS NOT NULL))
       ${andFilter}`
    ).all(...pf.params) as Array<Session & { req_id: string; req_title: string; req_summary: string | null }>;

    const updateTitleStmt = this.db.prepare(
      `UPDATE work_requests SET title = ?, summary = ?, updated_at = ? WHERE id = ?`
    );
    for (const row of genericRows) {
      const nextTitle = this.isGenericWorkTitle(row.req_title)
        ? this.deriveWorkRequestTitle(row, undefined, row.req_title)
        : row.req_title;
      const nextSummary = row.req_summary ?? row.summary ?? null;
      if (nextTitle !== row.req_title || nextSummary !== row.req_summary) {
        updateTitleStmt.run(nextTitle, nextSummary, now, row.req_id);
      }
    }
  }

  private getFocusRequestCounts(): Map<string, { total: number; working: number; shipped: number }> {
    const rows = this.prep(
      `SELECT focus_area_id, COUNT(*) as total,
              SUM(CASE WHEN status = 'working' THEN 1 ELSE 0 END) as working,
              SUM(CASE WHEN status = 'shipped' THEN 1 ELSE 0 END) as shipped
       FROM work_requests
       WHERE focus_area_id IS NOT NULL
       GROUP BY focus_area_id`
    ).all() as Array<{ focus_area_id: string; total: number; working: number | null; shipped: number | null }>;
    const map = new Map<string, { total: number; working: number; shipped: number }>();
    for (const r of rows) {
      map.set(r.focus_area_id, {
        total: r.total || 0,
        working: r.working || 0,
        shipped: r.shipped || 0,
      });
    }
    return map;
  }

  getWorkViewOverview(projectPath?: string) {
    const hydrateKey = projectPath ? MemoryDatabase.normalizeProjectPath(projectPath) : '__all__';
    if (!this.hydratedWorkProjects.has(hydrateKey)) {
      this.hydrateLegacySessionsIntoWorkView(projectPath);
      this.hydratedWorkProjects.add(hydrateKey);
    }
    this.reconcileWorkViewState(projectPath);
    const pf = this.projectFilter('w.project_path', projectPath);
    const whereClause = pf.clause ? `WHERE ${pf.clause}` : '';
    const requests = this.prep(
      `SELECT w.*, f.title as focus_area_title, s.total_observations, s.conversation_id
       FROM work_requests w
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       LEFT JOIN sessions s ON s.id = w.session_id
       ${whereClause}
       ORDER BY CASE w.status WHEN 'needs_you' THEN 0 WHEN 'working' THEN 1 WHEN 'idle' THEN 2 ELSE 3 END, w.reviewed_at DESC
       LIMIT 120`
    ).all(...pf.params) as Array<WorkRequest & { focus_area_title?: string | null; total_observations?: number; conversation_id?: string | null }>;

    const countsMap = this.getFocusRequestCounts();
    const focusAreas = this.listFocusAreas().map((fa) => {
      const counts = countsMap.get(fa.id) || { total: 0, working: 0, shipped: 0 };
      let quotes: string[] = [];
      try { quotes = JSON.parse(fa.sample_quotes_json || '[]'); } catch { quotes = []; }
      quotes = quotes.map((q) => cleanFocusQuote(q)).filter((q): q is string => Boolean(q));
      return {
        ...fa,
        quotes,
        requestCount: counts.total,
        workingCount: counts.working,
        shippedCount: counts.shipped,
      };
    });

    const pfStory = this.projectFilter('project_path', projectPath);
    const storyWhere = pfStory.clause ? `WHERE ${pfStory.clause}` : '';
    const buildStory = this.db.prepare(
      `SELECT * FROM build_story_entries ${storyWhere} ORDER BY entry_date DESC LIMIT 30`
    ).all(...pfStory.params) as BuildStoryEntry[];

    const rules = this.listBehavioralRules();
    const pendingRulesCount = rules.filter((r) => r.status === 'pending').length;
    const approvedRulesCount = rules.filter((r) => r.status === 'approved').length;

    return {
      needsYou: requests.filter((r) => r.status === 'needs_you'),
      movingNow: requests.filter((r) => r.status === 'working'),
      allRequests: requests,
      focusAreas,
      suggestedFocusCount: focusAreas.filter((f) => f.status === 'suggested').length,
      otherRequestsCount: requests.filter((r) => !r.focus_area_id).length,
      buildStory,
      buildStoryOverview: this.getBuildStoryOverview(projectPath),
      pendingRulesCount,
      approvedRulesCount,
      monthlyActivity: this.getMonthlyPromptActivity(projectPath),
    };
  }

  getWorkRequestDetail(requestId: string) {
    const req = this.db.prepare(
      `SELECT w.*, f.title as focus_area_title
       FROM work_requests w
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE w.id = ?`
    ).get(requestId) as (WorkRequest & { focus_area_title?: string | null }) | undefined;
    if (!req) return null;

    const session = this.getSession(req.session_id);
    const observations = this.getObservationsForSession(req.session_id).slice(-20).reverse();
    const notes = this.getNotesForSession(req.session_id);
    const checkpoints = this.getCheckpointsForSession(req.session_id);
    const story = this.db.prepare(
      `SELECT * FROM build_story_entries WHERE request_id = ? OR session_id = ? ORDER BY entry_date DESC`
    ).all(req.id, req.session_id) as BuildStoryEntry[];

    let deliverables: string[] = [];
    let structured: StructuredSummary | null = null;
    if (session?.summary_json) {
      try {
        structured = JSON.parse(session.summary_json);
        deliverables = structured?.filesChanged || [];
      } catch { }
    }

    return {
      request: req,
      session,
      structured,
      deliverables,
      checkpoints,
      story,
      observations,
      notes,
    };
  }

  getReviewStackSnapshot(projectPath?: string): ReviewStackSnapshot {
    const pfSess = this.projectFilter('s.project_path', projectPath);
    const sessWhere = pfSess.clause ? `AND ${pfSess.clause}` : '';

    const sessions = this.db.prepare(
      `SELECT s.*, w.focus_area_id, f.title as focus_area_title
       FROM sessions s
       LEFT JOIN work_requests w ON w.session_id = s.id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE s.summary IS NOT NULL AND s.summary != '' ${sessWhere}
       ORDER BY s.created_at DESC
       LIMIT 80`
    ).all(...pfSess.params) as Array<Session & { focus_area_id?: string | null; focus_area_title?: string | null }>;

    const notes = this.db.prepare(
      `SELECT n.*, s.project_path, w.focus_area_id, f.title as focus_area_title
       FROM notes n
       JOIN sessions s ON s.id = n.session_id
       LEFT JOIN work_requests w ON w.session_id = s.id
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE 1=1 ${sessWhere}
       ORDER BY n.timestamp DESC
       LIMIT 80`
    ).all(...pfSess.params) as Array<Note & { project_path: string; focus_area_id?: string | null; focus_area_title?: string | null }>;

    const pfReq = this.projectFilter('w.project_path', projectPath);
    const reqWhere = pfReq.clause ? `AND ${pfReq.clause}` : '';
    const requests = this.db.prepare(
      `SELECT w.*, f.title as focus_area_title
       FROM work_requests w
       LEFT JOIN focus_areas f ON f.id = w.focus_area_id
       WHERE w.status IN ('needs_you', 'shipped') ${reqWhere}
       ORDER BY w.reviewed_at DESC
       LIMIT 60`
    ).all(...pfReq.params) as Array<WorkRequest & { focus_area_title?: string | null }>;

    const cards: ReviewStackCard[] = [];
    for (const s of sessions) {
      let structured: StructuredSummary | null = null;
      if (s.summary_json) {
        try { structured = JSON.parse(s.summary_json); } catch { }
      }
      const projName = path.basename(s.project_path || 'AntigravityMem');
      cards.push({
        id: `summary:${s.id}`,
        kind: 'summary',
        title: s.custom_title || s.user_prompt || `Session ${s.id.slice(0, 12)}`,
        excerpt: s.summary || '',
        projectPath: s.project_path,
        projectName: projName,
        focus: s.focus_area_title || projName,
        focusId: s.focus_area_id || null,
        sessionId: s.id,
        createdAt: s.ended_at || s.created_at,
        bullets: [
          ...(structured?.learned || []),
          ...(structured?.openItems || []).map((o) => `Next: ${o}`),
        ].slice(0, 5),
        files: (structured?.filesChanged || []).slice(0, 6),
      });
    }

    for (const n of notes) {
      const projName = path.basename(n.project_path || 'AntigravityMem');
      cards.push({
        id: `note:${n.id}`,
        kind: 'note',
        title: n.user_prompt || 'Saved Note',
        excerpt: [n.ai_response, n.annotation].filter(Boolean).join('\n\n'),
        projectPath: n.project_path,
        projectName: projName,
        focus: n.focus_area_title || projName,
        focusId: n.focus_area_id || null,
        sessionId: n.session_id,
        createdAt: n.timestamp,
      });
    }

    for (const r of requests) {
      const projName = path.basename(r.project_path || 'AntigravityMem');
      cards.push({
        id: `request:${r.id}`,
        kind: 'request',
        title: r.title,
        excerpt: [r.summary, r.agent_move ? `Next: ${r.agent_move}` : ''].filter(Boolean).join('\n\n'),
        projectPath: r.project_path,
        projectName: projName,
        focus: r.focus_area_title || projName,
        focusId: r.focus_area_id || null,
        sessionId: r.session_id,
        createdAt: r.reviewed_at || r.updated_at,
      });
    }

    cards.sort((a, b) => b.createdAt - a.createdAt);

    const events = this.db.prepare(
      `SELECT * FROM review_stack_events WHERE undone = 0 ORDER BY created_at DESC LIMIT 500`
    ).all() as ReviewStackEvent[];

    const decidedCards = new Set<string>();
    const bookmarks: Record<string, boolean> = {};
    const cardTitleMap = new Map(cards.map((c) => [c.id, c.title]));
    const followUps: ReviewStackSnapshot['followUps'] = [];

    for (const ev of events) {
      if (ev.action === 'seen' || ev.action === 'skip') {
        decidedCards.add(ev.card_id);
      } else if (ev.action === 'bookmark' && !(ev.card_id in bookmarks)) {
        bookmarks[ev.card_id] = ev.closed === 0;
      } else if (ev.action === 'follow-up') {
        followUps.push({
          id: ev.id,
          cardId: ev.card_id,
          cardTitle: cardTitleMap.get(ev.card_id) || ev.card_id,
          note: ev.note || '',
          closed: ev.closed === 1,
          createdAt: ev.created_at,
        });
      }
    }

    const pendingCardIds = cards.filter((c) => !decidedCards.has(c.id)).map((c) => c.id);
    return { cards, pendingCardIds, reviews: events, bookmarks, followUps };
  }

  private resolveCardFocus(cardId: string): string {
    const [kind, rawId] = cardId.split(':', 2);
    if (!rawId) return 'General';
    if (kind === 'summary') {
      const row = this.prep(
        `SELECT COALESCE(f.title, s.project_path) as focus
         FROM sessions s
         LEFT JOIN work_requests w ON w.session_id = s.id
         LEFT JOIN focus_areas f ON f.id = w.focus_area_id
         WHERE s.id = ? LIMIT 1`
      ).get(rawId) as { focus?: string } | undefined;
      return row?.focus ? (row.focus.includes('/') || row.focus.includes('\\') ? path.basename(row.focus) : row.focus) : 'General';
    }
    if (kind === 'note') {
      const row = this.prep(
        `SELECT COALESCE(f.title, s.project_path) as focus
         FROM notes n
         JOIN sessions s ON s.id = n.session_id
         LEFT JOIN work_requests w ON w.session_id = s.id
         LEFT JOIN focus_areas f ON f.id = w.focus_area_id
         WHERE n.id = ? LIMIT 1`
      ).get(rawId) as { focus?: string } | undefined;
      return row?.focus ? (row.focus.includes('/') || row.focus.includes('\\') ? path.basename(row.focus) : row.focus) : 'General';
    }
    if (kind === 'request') {
      const row = this.prep(
        `SELECT COALESCE(f.title, w.project_path) as focus
         FROM work_requests w
         LEFT JOIN focus_areas f ON f.id = w.focus_area_id
         WHERE w.id = ? LIMIT 1`
      ).get(rawId) as { focus?: string } | undefined;
      return row?.focus ? (row.focus.includes('/') || row.focus.includes('\\') ? path.basename(row.focus) : row.focus) : 'General';
    }
    return 'General';
  }

  applyReviewStackAction(input: ReviewStackActionInput): { saved: boolean; eventId?: string; snapshot: ReviewStackSnapshot } {
    const now = Date.now();
    if (input.action === 'seen' || input.action === 'skip') {
      const focus = this.resolveCardFocus(input.cardId);
      const id = `rse_${randomUUID()}`;
      this.prep(
        `INSERT INTO review_stack_events (id, card_id, focus, action, created_at) VALUES (?, ?, ?, ?, ?)`
      ).run(id, input.cardId, focus, input.action, now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'seen-group') {
      const snap = this.getReviewStackSnapshot(input.projectPath);
      const pendingSet = new Set(snap.pendingCardIds);
      const targets = snap.cards.filter((c) => pendingSet.has(c.id) && c.focus === input.focus);
      if (targets.length === 0) {
        return { saved: false, snapshot: snap };
      }
      const groupId = `rsg_${randomUUID()}`;
      const insert = this.prep(
        `INSERT INTO review_stack_events (id, card_id, focus, action, group_id, created_at) VALUES (?, ?, ?, 'seen', ?, ?)`
      );
      const tx = this.db.transaction(() => {
        for (const t of targets) {
          insert.run(`rse_${randomUUID()}`, t.id, t.focus, groupId, now);
        }
      });
      tx();
      return { saved: true, eventId: groupId, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'bookmark') {
      const focus = this.resolveCardFocus(input.cardId);
      const id = `rse_${randomUUID()}`;
      this.prep(
        `INSERT INTO review_stack_events (id, card_id, focus, action, closed, created_at) VALUES (?, ?, ?, 'bookmark', ?, ?)`
      ).run(id, input.cardId, focus, input.saved ? 0 : 1, now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'follow-up') {
      const focus = this.resolveCardFocus(input.cardId);
      const id = `rse_${randomUUID()}`;
      this.prep(
        `INSERT INTO review_stack_events (id, card_id, focus, action, note, closed, created_at) VALUES (?, ?, ?, 'follow-up', ?, 0, ?)`
      ).run(id, input.cardId, focus, input.note.trim(), now);
      return { saved: true, eventId: id, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'set-follow-up') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET closed = ? WHERE id = ? AND action = 'follow-up'`
      ).run(input.closed ? 1 : 0, input.eventId);
      return { saved: (res.changes as number) > 0, eventId: input.eventId, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'undo') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET undone = 1 WHERE id = ?`
      ).run(input.eventId);
      return { saved: (res.changes as number) > 0, eventId: input.eventId, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    if (input.action === 'undo-group') {
      const res = this.db.prepare(
        `UPDATE review_stack_events SET undone = 1 WHERE group_id = ?`
      ).run(input.groupId);
      return { saved: (res.changes as number) > 0, eventId: input.groupId, snapshot: this.getReviewStackSnapshot(input.projectPath) };
    }

    return { saved: false, snapshot: this.getReviewStackSnapshot(input.projectPath) };
  }

  getMonthlyPromptActivity(projectPath?: string): Array<{ month: string; count: number }> {
    const pf = this.projectFilter('project_path', projectPath);
    const whereClause = pf.clause ? `WHERE ${pf.clause}` : '';
    const rows = this.db.prepare(
      `SELECT strftime('%Y-%m', created_at / 1000, 'unixepoch', 'localtime') as month, COUNT(*) as count
       FROM sessions
       ${whereClause}
       GROUP BY month
       ORDER BY month DESC
       LIMIT 12`
    ).all(...pf.params) as Array<{ month: string | null; count: number }>;
    return rows.filter((r): r is { month: string; count: number } => !!r.month);
  }

  upsertRuleCandidate(
    whenCondition: string,
    thenBehavior: string,
    scope = 'everywhere',
    quote?: string,
    sessionId?: string,
    source: RuleSource = 'auto'
  ): BehavioralRule {
    const w = whenCondition.trim();
    const t = thenBehavior.trim();
    const existing = this.db.prepare(
      `SELECT * FROM behavioral_rules WHERE LOWER(when_condition) = LOWER(?) AND LOWER(then_behavior) = LOWER(?) LIMIT 1`
    ).get(w, t) as BehavioralRule | undefined;
    const now = Date.now();
    if (existing) {
      const nextCount = existing.repeat_count + 1;
      const strength: RuleStrength = nextCount >= 8 ? 'strong' : nextCount >= 3 ? 'steady' : 'light';
      let quotes: string[] = [];
      try { quotes = JSON.parse(existing.quotes_json || '[]'); } catch { quotes = []; }
      if (quote && quote.trim() && !quotes.includes(quote.trim())) {
        quotes = [quote.trim(), ...quotes].slice(0, 6);
      }
      this.db.prepare(
        `UPDATE behavioral_rules SET repeat_count = ?, strength = ?, quotes_json = ?, updated_at = ? WHERE id = ?`
      ).run(nextCount, strength, JSON.stringify(quotes), now, existing.id);
      return { ...existing, repeat_count: nextCount, strength, quotes_json: JSON.stringify(quotes), updated_at: now };
    }

    const rule: BehavioralRule = {
      id: `rule_${randomUUID().slice(0, 12)}`,
      when_condition: w,
      then_behavior: t,
      scope: scope || 'everywhere',
      strength: 'light',
      repeat_count: 1,
      status: 'pending',
      source,
      quotes_json: JSON.stringify(quote && quote.trim() ? [quote.trim()] : []),
      source_session_id: sessionId ?? null,
      created_at: now,
      updated_at: now,
    };
    this.db.prepare(
      `INSERT INTO behavioral_rules (id, when_condition, then_behavior, scope, strength, repeat_count, status, source, quotes_json, source_session_id, created_at, updated_at)
       VALUES (@id, @when_condition, @then_behavior, @scope, @strength, @repeat_count, @status, @source, @quotes_json, @source_session_id, @created_at, @updated_at)`
    ).run(rule);
    return rule;
  }

  listBehavioralRules(status?: RuleStatus): BehavioralRule[] {
    if (status) {
      return this.db.prepare(
        `SELECT * FROM behavioral_rules WHERE status = ? ORDER BY repeat_count DESC, updated_at DESC`
      ).all(status) as BehavioralRule[];
    }
    return this.db.prepare(
      `SELECT * FROM behavioral_rules ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, repeat_count DESC, updated_at DESC`
    ).all() as BehavioralRule[];
  }

  getApprovedBehavioralRules(projectPath?: string): BehavioralRule[] {
    const rows = this.listBehavioralRules('approved');
    if (!projectPath || projectPath === 'all') return rows;
    const norm = MemoryDatabase.normalizeProjectPath(projectPath).toLowerCase();
    return rows.filter((r) => !r.scope || r.scope === 'everywhere' || MemoryDatabase.normalizeProjectPath(r.scope).toLowerCase() === norm);
  }

  curateBehavioralRule(
    ruleId: string,
    action: 'approve' | 'edit' | 'reject',
    payload: { whenCondition?: string; thenBehavior?: string; scope?: string } = {}
  ): BehavioralRule | null {
    const existing = this.db.prepare(`SELECT * FROM behavioral_rules WHERE id = ?`).get(ruleId) as BehavioralRule | undefined;
    if (!existing) return null;
    const now = Date.now();
    if (action === 'approve') {
      this.db.prepare(`UPDATE behavioral_rules SET status = 'approved', updated_at = ? WHERE id = ?`).run(now, ruleId);
    } else if (action === 'reject') {
      this.db.prepare(`UPDATE behavioral_rules SET status = 'rejected', updated_at = ? WHERE id = ?`).run(now, ruleId);
    } else if (action === 'edit') {
      const nextWhen = (payload.whenCondition ?? existing.when_condition).trim();
      const nextThen = (payload.thenBehavior ?? existing.then_behavior).trim();
      const nextScope = (payload.scope ?? existing.scope).trim() || 'everywhere';
      this.db.prepare(
        `UPDATE behavioral_rules SET when_condition = ?, then_behavior = ?, scope = ?, status = 'approved', updated_at = ? WHERE id = ?`
      ).run(nextWhen, nextThen, nextScope, now, ruleId);
    }
    return this.db.prepare(`SELECT * FROM behavioral_rules WHERE id = ?`).get(ruleId) as BehavioralRule | null;
  }

  addManualBehavioralRule(whenCondition: string, thenBehavior: string, scope = 'everywhere'): BehavioralRule {
    const now = Date.now();
    const rule: BehavioralRule = {
      id: `rule_${randomUUID().slice(0, 12)}`,
      when_condition: whenCondition.trim(),
      then_behavior: thenBehavior.trim(),
      scope: scope.trim() || 'everywhere',
      strength: 'strong',
      repeat_count: 1,
      status: 'approved',
      source: 'manual',
      quotes_json: '[]',
      source_session_id: null,
      created_at: now,
      updated_at: now,
    };
    this.db.prepare(
      `INSERT INTO behavioral_rules (id, when_condition, then_behavior, scope, strength, repeat_count, status, source, quotes_json, source_session_id, created_at, updated_at)
       VALUES (@id, @when_condition, @then_behavior, @scope, @strength, @repeat_count, @status, @source, @quotes_json, @source_session_id, @created_at, @updated_at)`
    ).run(rule);
    return rule;
  }

  private buildSearchQuery(prompt: string): string {
    const tokens = prompt
      .toLowerCase()
      .replace(/[^\w\s*]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    const clauses: string[] = [];
    for (const token of tokens) {
      const hasWildcard = token.endsWith('*');
      const stem = token.replace(/\*/g, '');
      if (hasWildcard && stem.length >= 2) {
        clauses.push(`"${stem}"*`);
      } else if (!hasWildcard && stem.length >= 3) {
        clauses.push(`"${stem}"`);
      }
      if (clauses.length >= 10) break;
    }
    return clauses.join(' OR ');
  }

  private enablePragmas() {
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('temp_store = MEMORY');
    this.db.pragma('mmap_size = 67108864');
  }

  private ensureSchema() {
    const schema = `
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        project_path TEXT NOT NULL,
        user_prompt TEXT,
        summary TEXT,
        summary_json TEXT,
        created_at INTEGER NOT NULL,
        ended_at INTEGER,
        status TEXT DEFAULT 'active',
        total_observations INTEGER DEFAULT 0,
        tokens_saved INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS session_summary_checkpoints (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        summary_json TEXT,
        reason TEXT NOT NULL,
        prompt_number INTEGER DEFAULT 1,
        prompt_chars INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS observations (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        function_name TEXT NOT NULL,
        function_args TEXT,
        function_result TEXT,
        compressed_data TEXT,
        original_tokens INTEGER,
        compressed_tokens INTEGER,
        tokens_saved INTEGER,
        timestamp INTEGER NOT NULL,
        status TEXT DEFAULT 'pending',
        observation_type TEXT,
        content_hash TEXT
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(
        session_id UNINDEXED,
        user_prompt,
        summary
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        user_prompt TEXT,
        ai_response TEXT,
        annotation TEXT,
        source TEXT DEFAULT 'manual',
        timestamp INTEGER NOT NULL,
        note_type TEXT DEFAULT 'note'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS observations_fts USING fts5(
        observation_id UNINDEXED,
        function_name,
        compressed_data
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        note_id UNINDEXED,
        user_prompt,
        ai_response,
        annotation
      );

      DROP TRIGGER IF EXISTS sessions_fts_insert;
      CREATE TRIGGER sessions_fts_insert AFTER INSERT ON sessions BEGIN
        INSERT INTO sessions_fts(session_id, user_prompt, summary)
        VALUES (new.id, TRIM(COALESCE(new.custom_title, '') || ' ' || COALESCE(new.user_prompt, '')), new.summary);
      END;

      DROP TRIGGER IF EXISTS sessions_fts_update;
      CREATE TRIGGER sessions_fts_update AFTER UPDATE OF summary, user_prompt, custom_title ON sessions BEGIN
        DELETE FROM sessions_fts WHERE session_id = old.id;
        INSERT INTO sessions_fts(session_id, user_prompt, summary)
        VALUES (new.id, TRIM(COALESCE(new.custom_title, '') || ' ' || COALESCE(new.user_prompt, '')), new.summary);
      END;

      CREATE TRIGGER IF NOT EXISTS observations_fts_insert AFTER INSERT ON observations BEGIN
        INSERT INTO observations_fts(observation_id, function_name, compressed_data)
        VALUES (new.id, new.function_name, new.compressed_data);
      END;

      CREATE TRIGGER IF NOT EXISTS observations_fts_update AFTER UPDATE OF compressed_data, function_name ON observations BEGIN
        DELETE FROM observations_fts WHERE observation_id = old.id;
        INSERT INTO observations_fts(observation_id, function_name, compressed_data)
        VALUES (new.id, new.function_name, new.compressed_data);
      END;

      CREATE TRIGGER IF NOT EXISTS notes_fts_insert AFTER INSERT ON notes BEGIN
        INSERT INTO notes_fts(note_id, user_prompt, ai_response, annotation)
        VALUES (new.id, new.user_prompt, new.ai_response, new.annotation);
      END;

      CREATE TRIGGER IF NOT EXISTS sessions_fts_delete AFTER DELETE ON sessions BEGIN
        DELETE FROM sessions_fts WHERE session_id = old.id;
      END;

      CREATE TRIGGER IF NOT EXISTS observations_fts_delete AFTER DELETE ON observations BEGIN
        DELETE FROM observations_fts WHERE observation_id = old.id;
      END;

      CREATE TRIGGER IF NOT EXISTS notes_fts_delete AFTER DELETE ON notes BEGIN
        DELETE FROM notes_fts WHERE note_id = old.id;
      END;

      CREATE TABLE IF NOT EXISTS focus_areas (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT DEFAULT 'suggested',
        artwork_key TEXT DEFAULT 'workspace',
        ask_count INTEGER DEFAULT 1,
        sample_quotes_json TEXT DEFAULT '[]',
        merged_into_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS work_requests (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        focus_area_id TEXT REFERENCES focus_areas(id) ON DELETE SET NULL,
        project_path TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        agent_move TEXT,
        status TEXT DEFAULT 'working',
        stage TEXT DEFAULT 'building',
        progress_pct INTEGER DEFAULT 20,
        started_at INTEGER NOT NULL,
        reviewed_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS behavioral_rules (
        id TEXT PRIMARY KEY,
        when_condition TEXT NOT NULL,
        then_behavior TEXT NOT NULL,
        scope TEXT DEFAULT 'everywhere',
        strength TEXT DEFAULT 'light',
        repeat_count INTEGER DEFAULT 1,
        status TEXT DEFAULT 'pending',
        source TEXT DEFAULT 'auto',
        quotes_json TEXT DEFAULT '[]',
        source_session_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS build_story_entries (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        request_id TEXT REFERENCES work_requests(id) ON DELETE CASCADE,
        project_path TEXT NOT NULL,
        title TEXT NOT NULL,
        narrative TEXT NOT NULL,
        milestone TEXT,
        files_count INTEGER DEFAULT 0,
        entry_date INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_work_requests_session ON work_requests(session_id);
      CREATE INDEX IF NOT EXISTS idx_work_requests_focus ON work_requests(focus_area_id);
      CREATE INDEX IF NOT EXISTS idx_behavioral_rules_status ON behavioral_rules(status);
      CREATE INDEX IF NOT EXISTS idx_build_story_date ON build_story_entries(entry_date DESC);

      CREATE TABLE IF NOT EXISTS review_stack_events (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL,
        focus TEXT NOT NULL,
        action TEXT NOT NULL,
        group_id TEXT,
        note TEXT,
        closed INTEGER DEFAULT 0,
        undone INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_review_stack_card ON review_stack_events(card_id);
      CREATE INDEX IF NOT EXISTS idx_review_stack_created ON review_stack_events(created_at DESC);
    `;

    this.db.exec(schema);
    this.migrateSummaryJsonColumn();
    this.migrateNoteTypeColumn();
    this.migrateContentHashColumn();
    this.migrateEmbeddingColumns();
    this.migrateConceptsColumn();
    this.migrateCustomTitleColumn();
    this.migrateConversationIdColumn();
    this.migrateCheckpointColumns();
    this.migrateBehavioralRulesSourceColumn();
    this.migrateBuildStoryColumns();
    this.ensureIndexes();
    this.backfillFtsIndexes();
  }

  private ensureIndexes() {
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_observations_session_ts ON observations(session_id, timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_observations_ts ON observations(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_observations_content_hash ON observations(session_id, content_hash);
      CREATE INDEX IF NOT EXISTS idx_notes_session_ts ON notes(session_id, timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_notes_type_ts ON notes(note_type, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_conv_status_created ON sessions(conversation_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_status_created ON sessions(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_project_created ON sessions(project_path, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_checkpoints_session_created ON session_summary_checkpoints(session_id, created_at DESC);
    `);
  }

  private backfillFtsIndexes() {
    const needsObs = this.db.prepare(
      `SELECT EXISTS(
         SELECT 1 FROM observations o
         LEFT JOIN observations_fts f ON f.observation_id = o.id
         WHERE o.compressed_data IS NOT NULL AND (f.observation_id IS NULL OR f.compressed_data IS NULL)
       ) as needed`
    ).get() as { needed: number };
    if (needsObs.needed) {
      this.db.exec(`
        DELETE FROM observations_fts;
        INSERT INTO observations_fts(observation_id, function_name, compressed_data)
        SELECT id, function_name, compressed_data FROM observations;
      `);
    }

    const needsSess = this.db.prepare(
      `SELECT EXISTS(
         SELECT 1 FROM sessions s
         LEFT JOIN sessions_fts f ON f.session_id = s.id
         WHERE (s.custom_title IS NOT NULL AND f.session_id IS NOT NULL AND f.user_prompt NOT LIKE '%' || s.custom_title || '%')
            OR f.session_id IS NULL
       ) as needed`
    ).get() as { needed: number };
    if (needsSess.needed) {
      this.db.exec(`
        DELETE FROM sessions_fts;
        INSERT INTO sessions_fts(session_id, user_prompt, summary)
        SELECT id, TRIM(COALESCE(custom_title, '') || ' ' || COALESCE(user_prompt, '')), summary FROM sessions;
      `);
    }
  }

  private migrateConversationIdColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'conversation_id')) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN conversation_id TEXT`);
    }
  }

  private migrateCheckpointColumns() {
    const cols = this.db.prepare(`PRAGMA table_info(session_summary_checkpoints)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'prompt_number')) {
      this.db.exec(`ALTER TABLE session_summary_checkpoints ADD COLUMN prompt_number INTEGER DEFAULT 1`);
    }
    if (!cols.some((c) => c.name === 'prompt_chars')) {
      this.db.exec(`ALTER TABLE session_summary_checkpoints ADD COLUMN prompt_chars INTEGER DEFAULT 0`);
    }
  }

  private migrateBehavioralRulesSourceColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(behavioral_rules)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'source')) {
      this.db.exec(`ALTER TABLE behavioral_rules ADD COLUMN source TEXT DEFAULT 'auto'`);
    }
  }

  private migrateBuildStoryColumns() {
    const cols = this.db.prepare(`PRAGMA table_info(build_story_entries)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'milestone')) {
      this.db.exec(`ALTER TABLE build_story_entries ADD COLUMN milestone TEXT`);
    }
    if (!cols.some((c) => c.name === 'files_count')) {
      this.db.exec(`ALTER TABLE build_story_entries ADD COLUMN files_count INTEGER DEFAULT 0`);
    }
  }

  private migrateEmbeddingColumns() {
    for (const table of ['observations', 'notes', 'sessions']) {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      if (!cols.some((c) => c.name === 'embedding')) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN embedding BLOB`);
      }
    }
  }

  private migrateConceptsColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(observations)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'concepts')) {
      this.db.exec(`ALTER TABLE observations ADD COLUMN concepts TEXT`);
    }
  }

  private migrateCustomTitleColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'custom_title')) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN custom_title TEXT`);
    }
  }

  private migrateContentHashColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(observations)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'content_hash')) {
      this.db.exec(`ALTER TABLE observations ADD COLUMN content_hash TEXT`);
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_observations_content_hash ON observations(session_id, content_hash)`);
    }
  }

  private migrateSummaryJsonColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'summary_json')) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN summary_json TEXT`);
    }
  }

  private migrateNoteTypeColumn() {
    const cols = this.db.prepare(`PRAGMA table_info(notes)`).all() as { name: string }[];
    if (!cols.some((c) => c.name === 'note_type')) {
      this.db.exec(`ALTER TABLE notes ADD COLUMN note_type TEXT DEFAULT 'note'`);
    }
  }
}
