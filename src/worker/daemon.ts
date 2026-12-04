import http from 'http';
import { URL } from 'url';
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import { createHash } from 'node:crypto';
import dotenv from 'dotenv';
import { MemoryDatabase, Session, Observation, SummaryCheckpoint } from '../core/database';
import {
  ContextManager,
  normalizeDisplayPath,
  deriveObservationType,
  deriveObservationFiles,
  deriveObservationTitle
} from '../core/context-manager';
import { loadSettings, saveSettings, PersistedSettings } from '../core/settings-store';
import { GeminiClient, TurnToolCallInput } from '../gemini/client';
import { SessionSummarizer } from '../gemini/summarizer';
import { extractConcepts } from '../core/concepts';
import { classifyAndFastCompress, cleanFocusQuote, formatToolTitle, isLowSignalPrompt } from '../core/signal-filter';
import { syncApprovedRules } from '../core/rules-sync';

export { normalizeDisplayPath };

dotenv.config();

export interface DaemonConfig {
  port?: number;
  dbPath?: string;
  mockGemini?: boolean;
  stopDebounceMs?: number;
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

function toNumericId(id: string): number {
  const numMatch = id.match(/\d+/);
  return numMatch ? parseInt(numMatch[0], 10) : Math.abs(hashCode(id)) % 1000000;
}

export function deriveSessionTitle(session: Session, observations: Observation[] = []): string {
  const trimmedPrompt = (session.user_prompt || '').trim();
  const isGeneric = !trimmedPrompt || /^Session\s+(for|in)\s+/i.test(trimmedPrompt) || isLowSignalPrompt(trimmedPrompt);
  if (!isGeneric) return trimmedPrompt;

  if (session.summary_json) {
    try {
      const parsed = JSON.parse(session.summary_json);
      if (typeof parsed?.headline === 'string' && parsed.headline.trim()) {
        return parsed.headline.trim().slice(0, 140);
      }
    } catch { }
  }

  for (const obs of observations) {
    if (obs.function_name === 'turn_synthesis' && obs.compressed_data) {
      const firstLine = obs.compressed_data.split(/\r?\n/)[0]?.trim();
      if (firstLine) return firstLine.slice(0, 140);
    }
  }

  const actionWords: string[] = [];
  for (const obs of observations.slice(0, 5)) {
    const fn = obs.function_name.toLowerCase();
    if (fn.includes('write') || fn.includes('edit') || fn.includes('replace') || fn.includes('create')) {
      actionWords.push('Edit');
    } else if (fn.includes('read') || fn.includes('view') || fn.includes('search') || fn.includes('grep')) {
      actionWords.push('Investigate');
    } else if (fn.includes('run') || fn.includes('test')) {
      actionWords.push('Run');
    }
  }
  if (actionWords.length === 0) return `Session ${new Date(session.created_at).toISOString().split('T')[0]}`;

  const uniqueActions = Array.from(new Set(actionWords));
  const files = observations
    .slice(0, 5)
    .map((o) => {
      try {
        const args = o.function_args ? JSON.parse(o.function_args) : {};
        return args.path || args.TargetFile || args.filePath;
      } catch { return undefined; }
    })
    .filter((f): f is string => !!f);
  const fileHint = files[0] ? ` (${path.basename(files[0])})` : '';
  return `${uniqueActions.join(' + ')} session${fileHint}`;
}

function deriveFacts(obs: Observation): string[] {
  const facts: string[] = [];
  if (obs.compressed_data) {
    const lines = obs.compressed_data.split('\n');
    for (const line of lines) {
      const trimmed = line.replace(/^[#\-\*\s]+/, '').trim();
      if (trimmed.length > 10 && trimmed.length < 200) {
        facts.push(trimmed);
        if (facts.length >= 4) break;
      }
    }
  }
  if (facts.length === 0 && obs.function_args) {
    facts.push(`Executed ${obs.function_name} with parameters: ${obs.function_args.slice(0, 100)}`);
  }
  return facts;
}

export function formatObservationForViewer(obs: Observation & { project_path?: string }): any {
  const files = deriveObservationFiles(obs.function_args, obs.project_path, obs.function_name);
  const type = obs.observation_type || deriveObservationType(obs.function_name, obs.function_result, obs.function_args);
  let title = deriveObservationTitle(obs, files.modified, files.read);
  let facts = deriveFacts(obs);
  let narrative = obs.compressed_data || (obs.function_result ? String(obs.function_result).slice(0, 500) : `Captured call to ${obs.function_name}`);
  let subtitle = `Action: ${obs.function_name}`;
  let conceptsJson = obs.concepts || JSON.stringify(extractConcepts(obs.function_name, obs.function_args, obs.compressed_data));

  if (obs.function_name === 'turn_synthesis' && obs.function_args) {
    try {
      const parsed = JSON.parse(obs.function_args);
      if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title.trim();
      if (typeof parsed.narrative === 'string' && parsed.narrative.trim()) narrative = parsed.narrative.trim();
      if (Array.isArray(parsed.facts) && parsed.facts.length > 0) facts = parsed.facts.map(String);
      if (Array.isArray(parsed.concepts) && parsed.concepts.length > 0) conceptsJson = JSON.stringify(parsed.concepts.map(String));
      subtitle = 'Turn Summary';
    } catch { }
  }

  const projectName = obs.project_path ? path.basename(obs.project_path) : 'AntigravityMem';
  const numericId = toNumericId(obs.id);

  return {
    id: numericId,
    raw_id: obs.id,
    memory_session_id: obs.session_id,
    project: projectName,
    merged_into_project: null,
    platform_source: 'antigravity',
    type,
    title,
    subtitle,
    narrative,
    text: null,
    facts: JSON.stringify(facts),
    concepts: conceptsJson,
    files_read: JSON.stringify(files.read),
    files_modified: JSON.stringify(files.modified),
    prompt_number: 1,
    created_at: new Date(obs.timestamp).toISOString(),
    created_at_epoch: obs.timestamp
  };
}

export function formatSummaryForViewer(
  session: Session,
  observations: Observation[] = [],
  latestCheckpoint?: SummaryCheckpoint
): any {
  const rawStructured = session.summary_json || latestCheckpoint?.summary_json;
  let structured: any = null;
  if (rawStructured) {
    try {
      structured = JSON.parse(rawStructured);
    } catch { }
  }
  const projectName = session.project_path ? path.basename(session.project_path) : 'AntigravityMem';
  const numericId = toNumericId(session.id);
  const completedText = session.summary || latestCheckpoint?.summary || '';
  const displayEpoch = Math.max(session.ended_at || 0, latestCheckpoint?.created_at || 0) || session.created_at;

  return {
    id: numericId,
    session_id: session.id,
    platform_source: 'antigravity',
    request: session.custom_title || structured?.headline || deriveSessionTitle(session, observations),
    investigated: Array.isArray(structured?.investigated) ? structured.investigated.join('; ') : '',
    learned: Array.isArray(structured?.learned) ? structured.learned.join('; ') : '',
    completed: completedText,
    next_steps: Array.isArray(structured?.openItems) ? structured.openItems.join('; ') : '',
    notes: Array.isArray(structured?.notes) ? structured.notes.join('; ') : '',
    project: projectName,
    created_at: new Date(displayEpoch).toISOString(),
    created_at_epoch: displayEpoch
  };
}

export class MemoryDaemon {
  public port: number;
  public resolvedDbPath: string;
  public settings: PersistedSettings;
  private db: MemoryDatabase;
  private ctx: ContextManager;
  private gemini: GeminiClient;
  private summarizer: SessionSummarizer;
  private server: http.Server | null = null;
  private sseClients: Set<http.ServerResponse> = new Set();
  private compressionQueue: string[] = [];
  private isCompressing = false;
  private activeCompressions = 0;
  private static readonly MAX_COMPRESSION_CONCURRENCY = 2;
  private conversationToSession: Map<string, string> = new Map();
  private injectedContextForConversation: Set<string> = new Set();
  private lastInjectedByProject: Map<string, { conversationId: string; sessionId: string; at: number }> = new Map();
  private sessionCharBudget: Map<string, number> = new Map();
  private lastPendingToolCall: Map<string, { name: string; args: any; timestamp: number }> = new Map();
  private turnToolBuffer: Map<string, TurnToolCallInput[]> = new Map();
  private turnPromptBuffer: Map<string, string> = new Map();
  private pendingTurnFlush: Map<string, NodeJS.Timeout> = new Map();
  private turnFlushInFlight: Map<string, Promise<void>> = new Map();
  private activeAgents: Map<string, { conversationId: string; sessionId: string; project: string; machineId: string; status: 'working' | 'idle'; lastActiveAt: number }> = new Map();
  // Antigravity IDE fires the Stop hook after every single AI turn, not once
  // per real coding session — summarizing immediately on Stop was chopping
  // one task into dozens of near-empty "sessions". Debounce: only actually
  // close+summarize after this much idle time with no new PreInvocation.
  private pendingFinalize: Map<string, NodeJS.Timeout> = new Map();
  public stopDebounceMs: number;
  private static readonly DEFAULT_STOP_DEBOUNCE_MS = 5 * 60 * 1000;
  private compressionInterval: NodeJS.Timeout | null = null;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private startTime = Date.now();
  private logBuffer: string[] = [];
  private staticDir: string;
  private staticCache: Map<string, { mtimeMs: number; etag: string; raw: Buffer; gz?: Buffer; contentType: string }> = new Map();

  constructor(config: DaemonConfig = {}) {
    this.port = config.port || Number(process.env.ANTIGRAVITY_MEM_PORT || process.env.PORT || 37788);
    this.resolvedDbPath = config.dbPath || process.env.ANTIGRAVITY_MEM_DB || path.join(os.homedir(), '.antigravity-mem', 'memory.db');
    this.stopDebounceMs = config.stopDebounceMs ?? Number(process.env.ANTIGRAVITY_MEM_STOP_DEBOUNCE_MS || MemoryDaemon.DEFAULT_STOP_DEBOUNCE_MS);
    this.settings = loadSettings(path.dirname(this.resolvedDbPath));
    this.db = new MemoryDatabase(this.resolvedDbPath);
    this.ctx = new ContextManager(this.db);
    this.gemini = new GeminiClient();
    this.summarizer = new SessionSummarizer(this.db, this.gemini);
    this.staticDir = path.resolve(__dirname, '../../web');

    // Keepalive ping for SSE clients
    this.heartbeatInterval = setInterval(() => {
      for (const client of this.sseClients) {
        try {
          client.write(': ping\n\n');
        } catch {
          this.sseClients.delete(client);
        }
      }
    }, 15000);
    if (this.heartbeatInterval && typeof this.heartbeatInterval.unref === 'function') {
      this.heartbeatInterval.unref();
    }
  }

  public log(component: string, message: string, data?: any, level = 'INFO') {
    const now = new Date();
    const timestamp = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    const lvl = (level || 'INFO').toUpperCase().trim();
    const compClean = (component || 'SYSTEM').toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'SYSTEM';
    const correlationId = (data && (data.conversationId || data.sessionId)) || '-';
    const line = `[${timestamp}] [${lvl}] [${compClean}] [${correlationId}] ${message}${data ? ' ' + JSON.stringify(data) : ''}`;
    this.logBuffer.push(line);
    if (this.logBuffer.length > 500) {
      this.logBuffer = this.logBuffer.slice(-400);
    }
    console.error(line);
  }

  private sendSse(payload: string) {
    for (const client of this.sseClients) {
      try {
        client.write(payload);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  public broadcastMessage(payload: any) {
    this.sendSse(`data: ${JSON.stringify(payload)}\n\n`);
  }

  public broadcast(type: string, data: any) {
    this.sendSse(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private touchAgentStatus(
    conversationId: string,
    sessionId: string,
    projectPath: string,
    status: 'working' | 'idle',
    machineId?: string
  ): void {
    const existing = this.activeAgents.get(conversationId);
    const resolvedMachine = (machineId || existing?.machineId || os.hostname() || 'local').trim();
    this.activeAgents.set(conversationId, {
      conversationId,
      sessionId,
      project: projectPath ? path.basename(projectPath) : 'workspace',
      machineId: resolvedMachine,
      status,
      lastActiveAt: Date.now(),
    });
    this.broadcastMessage({ type: 'agent_status', liveStatus: this.getLiveAgentStatus(), timestamp: Date.now() });
  }

  public getLiveAgentStatus() {
    const now = Date.now();
    for (const [convId, info] of this.activeAgents.entries()) {
      if (now - info.lastActiveAt > 6 * 60 * 60 * 1000) {
        this.activeAgents.delete(convId);
      }
    }
    for (const [convId, pending] of this.lastPendingToolCall.entries()) {
      if (now - pending.timestamp > 10 * 60 * 1000) {
        this.lastPendingToolCall.delete(convId);
      }
    }
    const agents = Array.from(this.activeAgents.values()).sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    const machines = new Set(agents.map((a) => a.machineId));
    return {
      machinesCount: machines.size,
      connectedAgents: agents.length,
      activeAgents: agents.filter((a) => a.status === 'working').length,
      agents,
    };
  }

  public enqueueCompression(observationId: string): void {
    if (!this.compressionQueue.includes(observationId)) {
      this.compressionQueue.push(observationId);
    }
    this.scheduleCompressionDrain();
  }

  private scheduleCompressionDrain(): void {
    while (this.activeCompressions < MemoryDaemon.MAX_COMPRESSION_CONCURRENCY && this.compressionQueue.length > 0) {
      const observationId = this.compressionQueue.shift();
      if (!observationId) break;
      this.activeCompressions++;
      this.isCompressing = true;
      this.broadcastMessage({
        type: 'processing_status',
        isProcessing: true,
        queueDepth: this.compressionQueue.length,
        liveStatus: this.getLiveAgentStatus(),
      });
      void this.compressOneObservation(observationId).finally(() => {
        this.activeCompressions--;
        this.isCompressing = this.activeCompressions > 0;
        if (this.compressionQueue.length > 0) {
          this.scheduleCompressionDrain();
        } else if (!this.isCompressing) {
          this.broadcastMessage({
            type: 'processing_status',
            isProcessing: false,
            queueDepth: 0,
            liveStatus: this.getLiveAgentStatus(),
          });
        }
      });
    }
  }

  private async compressOneObservation(observationId: string) {
    try {
      const obs = this.db.getObservation(observationId);
      if (obs && obs.status !== 'compressed') {
        const session = this.db.getSession(obs.session_id);
        const fast = classifyAndFastCompress(obs.function_name, obs.function_args, obs.function_result, session?.project_path);
        const originalTokens = Math.max(1, Math.ceil(((obs.function_args || '').length + (obs.function_result || '').length) / 4));

        let compressed: string;
        if (fast.skipLlm && fast.deterministicSummary) {
          compressed = fast.deterministicSummary;
        } else {
          compressed = await this.gemini.compressObservation({
            functionName: obs.function_name,
            functionArgs: obs.function_args,
            functionResult: obs.function_result
          });
          // Guard against LLM essays expanding tiny payloads beyond original size.
          if (Math.ceil(compressed.length / 4) > originalTokens && fast.title) {
            compressed = `${fast.title}: ${compressed.slice(0, Math.max(60, originalTokens * 3))}`.trim();
          }
        }
        const compressedTokens = Math.ceil(compressed.length / 4);
        this.db.markObservationCompressed(obs.id, compressed, originalTokens, compressedTokens);

        this.gemini.embedText(`${obs.function_name} ${compressed}`)
          .then((vec) => { if (vec) this.db.saveObservationEmbedding(obs.id, vec); })
          .catch(() => { });

        const updatedObs = this.db.getObservation(obs.id);
        if (updatedObs) {
          const formatted = formatObservationForViewer({
            ...updatedObs,
            project_path: session?.project_path
          });
          this.broadcastMessage({
            type: 'new_observation',
            observation: formatted
          });
        }
        this.broadcast('observation_compressed', {
          observationId,
          compressed,
          tokensSaved: Math.max(0, originalTokens - compressedTokens)
        });
      }
    } catch (err: any) {
      this.log('Daemon Queue', 'Compression error', { error: err.message });
    }
  }

  private extractUserPrompt(body: any): string {
    return String(body.lastUserInput ?? body.prompt ?? body.userPrompt ?? '').trim();
  }

  private resolveConversationId(body: any): string {
    return body.conversationId ?? body.session_id ?? process.env.GEMINI_SESSION_ID ?? 'default';
  }

  private resolveProjectPath(body: any): string {
    return (
      body.workspacePaths?.[0] ??
      body.cwd ??
      process.env.GEMINI_CWD ??
      process.env.GEMINI_PROJECT_DIR ??
      process.env.CLAUDE_PROJECT_DIR ??
      process.cwd()
    );
  }

  private maybeUpgradeGenericPrompt(session: Session, userPrompt?: string): Session {
    const trimmed = (userPrompt || '').trim();
    if (!trimmed || /^Session for\s+/i.test(trimmed)) return session;
    const current = (session.user_prompt || '').trim();
    if (!current || /^Session for\s+/i.test(current)) {
      this.db.updateSessionPrompt(session.id, trimmed);
      session.user_prompt = trimmed;
    }
    return session;
  }

  public getOrCreateSessionForConversation(conversationId: string, projectPath: string, userPrompt?: string): Session {
    const cachedSessionId = this.conversationToSession.get(conversationId);
    if (cachedSessionId) {
      const cached = this.db.getSession(cachedSessionId);
      if (cached && cached.status === 'active') {
        return this.maybeUpgradeGenericPrompt(cached, userPrompt);
      }
    }

    // In-memory map missed (first call for this conversation, or the daemon
    // restarted mid-conversation) — check the DB by conversation_id, never by
    // project alone. Falling back to "any active session for this project"
    // here is the bug this fix removes: it silently merged two concurrent
    // Antigravity conversations on the same project into one session.
    const persisted = this.db.getActiveSessionForConversation(conversationId);
    if (persisted) {
      this.conversationToSession.set(conversationId, persisted.id);
      return this.maybeUpgradeGenericPrompt(persisted, userPrompt);
    }

    const newSession = this.db.createSession(projectPath, userPrompt || `Session for ${path.basename(projectPath)}`, conversationId);
    this.conversationToSession.set(conversationId, newSession.id);
    this.broadcast('session_start', { session: newSession });
    this.broadcastMessage({
      type: 'new_prompt',
      prompt: {
        id: Math.abs(hashCode(newSession.id)) % 1000000,
        content_session_id: newSession.id,
        project: path.basename(projectPath),
        platform_source: 'antigravity',
        prompt_number: 1,
        prompt_text: newSession.user_prompt || '',
        created_at_epoch: newSession.created_at
      }
    });
    return newSession;
  }

  public start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handleRequest(req, res));
      this.server.listen(this.port, '127.0.0.1', () => {
        this.log('Server', `Running on http://127.0.0.1:${this.port} (PID: ${process.pid})`);
        resolve(this.port);
      });
      this.server.on('error', (err) => reject(err));
    });
  }

  public stop(): Promise<void> {
    for (const timer of this.pendingTurnFlush.values()) {
      clearTimeout(timer);
    }
    this.pendingTurnFlush.clear();
    for (const timer of this.pendingFinalize.values()) {
      clearTimeout(timer);
    }
    this.pendingFinalize.clear();
    if (this.compressionInterval) {
      clearInterval(this.compressionInterval);
      this.compressionInterval = null;
    }
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    return new Promise((resolve) => {
      for (const client of this.sseClients) {
        client.end();
      }
      this.sseClients.clear();
      if (this.server) {
        this.server.close(() => {
          this.db.close();
          resolve();
        });
      } else {
        this.db.close();
        resolve();
      }
    });
  }

  private async parseBody(req: http.IncomingMessage, maxBytes = 1_048_576): Promise<any> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let total = 0;
      let exceeded = false;
      req.on('data', (chunk: Buffer | string) => {
        if (exceeded) return;
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buf.length;
        if (total > maxBytes) {
          exceeded = true;
          chunks.length = 0;
          req.destroy();
          resolve({});
          return;
        }
        chunks.push(buf);
      });
      req.on('end', () => {
        if (exceeded || chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });
  }

  private sendJson(res: http.ServerResponse, status: number, body: any) {
    const json = JSON.stringify(body);
    const req = (res as any)._req as http.IncomingMessage | undefined;
    const acceptEnc = String(req?.headers['accept-encoding'] || '');
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, DELETE',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Accept-Encoding',
    };
    if (json.length > 1024 && /\bgzip\b/i.test(acceptEnc)) {
      const gz = zlib.gzipSync(json);
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = gz.length;
      res.writeHead(status, headers);
      res.end(gz);
      return;
    }
    res.writeHead(status, headers);
    res.end(json);
  }

  private async serveStaticFile(res: http.ServerResponse, filePath: string, defaultContentType = 'text/plain') {
    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.ico': 'image/x-icon'
    };
    const contentType = mimeTypes[ext] || defaultContentType;
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) {
        return this.sendJson(res, 404, { error: 'Static file not found' });
      }
      let entry = this.staticCache.get(filePath);
      if (!entry || entry.mtimeMs !== stat.mtimeMs) {
        const raw = await fs.promises.readFile(filePath);
        const etag = `"${createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`;
        const compressible = contentType.startsWith('text/') || contentType.includes('javascript') || contentType.includes('json') || contentType.includes('svg');
        const gz = compressible && raw.length > 1024 ? zlib.gzipSync(raw) : undefined;
        entry = { mtimeMs: stat.mtimeMs, etag, raw, gz, contentType };
        this.staticCache.set(filePath, entry);
      }

      const req = (res as any)._req as http.IncomingMessage | undefined;
      if (req?.headers['if-none-match'] === entry.etag) {
        res.writeHead(304, {
          'ETag': entry.etag,
          'Cache-Control': 'public, max-age=300',
          'Access-Control-Allow-Origin': '*',
        });
        res.end();
        return;
      }

      const acceptEnc = String(req?.headers['accept-encoding'] || '');
      if (entry.gz && /\bgzip\b/i.test(acceptEnc)) {
        res.writeHead(200, {
          'Content-Type': entry.contentType,
          'Content-Encoding': 'gzip',
          'Content-Length': entry.gz.length,
          'ETag': entry.etag,
          'Cache-Control': 'public, max-age=300',
          'Vary': 'Accept-Encoding',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(entry.gz);
        return;
      }

      res.writeHead(200, {
        'Content-Type': entry.contentType,
        'Content-Length': entry.raw.length,
        'ETag': entry.etag,
        'Cache-Control': 'public, max-age=300',
        'Vary': 'Accept-Encoding',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(entry.raw);
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        return this.sendJson(res, 404, { error: 'Static file not found' });
      }
      console.error('[Serve Static Error]', err);
      this.sendJson(res, 500, { error: err.message });
    }
  }

  /**
   * The dashboard only ever knows basenames (from getProjectList, for
   * display), but sessions.project_path stores the real full path — an
   * exact-match query with a basename like "AntigravityMem" never matches
   * "E:/AntigravityMem", producing a false "no prior memory" even when real
   * data exists. Resolves a basename back to its real stored path.
   */
  private resolveFullProjectPath(displayName: string): string {
    if (!displayName || displayName === 'all') return displayName;
    const rawPaths = this.db.getAllProjectPaths();
    const match = rawPaths.find((p) => path.basename(p) === displayName);
    return match || displayName;
  }

  private getProjectList(): string[] {
    const rawPaths = this.db.getAllProjectPaths();
    const names = [...new Set(rawPaths.map((p) => path.basename(p)).filter(Boolean))];
    if (names.length === 0) {
      names.push('AntigravityMem');
    }
    return names;
  }

  private async finalizeWorkViewForSession(sessionId: string, allowLlm = false): Promise<void> {
    const session = this.db.getSession(sessionId);
    if (!session) return;
    const observations = this.db.getObservationsForSession(sessionId);
    let structured: { filesChanged?: string[]; openItems?: string[]; learned?: string[] } | null = null;
    if (session.summary_json) {
      try { structured = JSON.parse(session.summary_json); } catch { }
    }

    const obsSnippets = observations
      .map((o) => o.compressed_data || o.function_name)
      .filter(Boolean);
    const existingFocusTitles = this.db.listFocusAreas().map((f) => f.title);

    let insights = null;
    if (allowLlm && (observations.length >= 1 || !isLowSignalPrompt(session.user_prompt)) && process.env.MOCK_GEMINI !== '1') {
      insights = await this.gemini.extractSessionInsights(
        session.user_prompt || '',
        session.summary || '',
        obsSnippets,
        existingFocusTitles
      );
    }

    let focusAreaId: string | null = null;
    if (insights?.focusAreaTitle && (!isLowSignalPrompt(session.user_prompt) || observations.length >= 2 || Boolean(session.summary))) {
      const fa = this.db.upsertFocusAreaSuggestion(
        insights.focusAreaTitle,
        insights.focusAreaDescription,
        cleanFocusQuote(session.user_prompt) || undefined
      );
      focusAreaId = fa.id;
    }

    const openItems = structured?.openItems || [];
    const hasOpen = openItems.length > 0;
    const status = insights?.workStage === 'shipped' || (!hasOpen && session.status !== 'active')
      ? 'shipped'
      : (hasOpen ? 'idle' : 'shipped');
    const title = session.custom_title || deriveSessionTitle(session, observations);
    const agentMove = insights?.agentMove || openItems[0] || 'Ready for review or next task';

    const req = this.db.ensureWorkRequestForSession(session, {
      focus_area_id: focusAreaId,
      title,
      summary: insights?.requestSummary || session.summary || undefined,
      agent_move: agentMove,
      status,
      stage: insights?.workStage || (status === 'shipped' ? 'shipped' : 'verifying'),
      progress_pct: insights?.progressPct ?? (status === 'shipped' ? 100 : 85),
    });

    const filesCount = structured?.filesChanged?.length ?? 0;
    const storyNarrative = insights?.storyNarrative || session.summary || '';
    if (storyNarrative) {
      this.db.addBuildStoryEntry(
        session.id,
        session.project_path,
        req.title,
        storyNarrative,
        req.id,
        insights?.milestone,
        filesCount
      );
    }

    if (insights?.ruleCandidates?.length) {
      for (const rc of insights.ruleCandidates) {
        const scope = rc.scope === 'project' ? session.project_path : 'everywhere';
        this.db.upsertRuleCandidate(rc.whenCondition, rc.thenBehavior, scope, rc.evidenceQuote, session.id, 'auto');
        this.db.saveNote(
          session.id,
          rc.evidenceQuote || session.user_prompt,
          `Auto-extracted rule: When ${rc.whenCondition} → Then ${rc.thenBehavior}`,
          'decision: auto-extracted behavioral rule candidate',
          'auto'
        );
      }
      this.broadcastMessage({ type: 'rules_updated', timestamp: Date.now() });
    }
    this.broadcastMessage({ type: 'work_updated', sessionId, requestId: req.id, timestamp: Date.now() });
  }

  private async finalizeConversationSession(
    conversationId: string,
    sessionId: string,
    targetStatus: 'summarized' | 'completed'
  ): Promise<string | undefined> {
    const pendingTurn = this.pendingTurnFlush.get(conversationId);
    if (pendingTurn) {
      clearTimeout(pendingTurn);
      this.pendingTurnFlush.delete(conversationId);
    }
    const pendingTimer = this.pendingFinalize.get(conversationId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.pendingFinalize.delete(conversationId);
    }

    await this.flushTurnForConversation(conversationId, sessionId);

    // Session may already have been finalized concurrently — avoid re-summarizing.
    const stillActive = this.db.getSession(sessionId);
    if (!stillActive || stillActive.status !== 'active') {
      if (stillActive && targetStatus === 'completed' && stillActive.status === 'summarized') {
        this.db.endSession(sessionId, stillActive.summary || '', 'completed');
      }
      this.conversationToSession.delete(conversationId);
      this.injectedContextForConversation.delete(conversationId);
      this.sessionCharBudget.delete(sessionId);
      this.turnPromptBuffer.delete(conversationId);
      if (this.activeAgents.delete(conversationId)) {
        this.broadcastMessage({ type: 'agent_status', liveStatus: this.getLiveAgentStatus(), timestamp: Date.now() });
      }
      return stillActive?.summary;
    }

    try {
      const summary = await this.summarizer.summarize(sessionId);
      if (targetStatus === 'completed') {
        this.db.endSession(sessionId, summary, 'completed');
      }
      const session = this.db.getSession(sessionId);
      if (session) {
        const formattedSummary = formatSummaryForViewer(
          session,
          this.db.getObservationsForSession(sessionId),
          this.db.getLatestCheckpoint(sessionId)
        );
        this.broadcastMessage({ type: 'new_summary', summary: formattedSummary });
        await this.finalizeWorkViewForSession(sessionId, true);
      }
      this.broadcast('session_summarized', { sessionId, summary });
      return summary;
    } finally {
      this.conversationToSession.delete(conversationId);
      this.injectedContextForConversation.delete(conversationId);
      this.sessionCharBudget.delete(sessionId);
      this.turnPromptBuffer.delete(conversationId);
      if (this.activeAgents.delete(conversationId)) {
        this.broadcastMessage({ type: 'agent_status', liveStatus: this.getLiveAgentStatus(), timestamp: Date.now() });
      }
    }
  }

  public async flushTurnForConversation(conversationId: string, sessionId: string): Promise<void> {
    const existing = this.turnFlushInFlight.get(conversationId);
    if (existing) {
      await existing;
    }

    const buffered = this.turnToolBuffer.get(conversationId) || [];
    if (buffered.length === 0) return;

    this.turnToolBuffer.delete(conversationId);
    const run = (async () => {
      const session = this.db.getSession(sessionId);
      if (!session) return;
      const turnPrompt = this.turnPromptBuffer.get(conversationId) || session.user_prompt || 'Coding session';

      const synth = this.gemini.synthesizeTurnObservation
        ? await this.gemini.synthesizeTurnObservation(turnPrompt, buffered, session.project_path)
        : GeminiClient.deterministicTurnSynthesis(turnPrompt, buffered);

      const filesRead = Array.from(new Set(buffered.flatMap((b) => b.filesRead || [])));
      const filesModified = Array.from(new Set(buffered.flatMap((b) => b.filesModified || [])));
      const toolNames = Array.from(new Set(buffered.map((b) => b.toolName)));

      const turnSnippets: string[] = [];
      if (turnPrompt) turnSnippets.push(`Turn goal: ${turnPrompt}`);

      if (!synth.skip && synth.title) {
        const obsArgs = {
          title: synth.title,
          narrative: synth.narrative,
          facts: synth.facts,
          concepts: synth.concepts,
          filesRead,
          filesModified,
          toolNames,
        };
        const obs = this.db.saveObservation(session.id, 'turn_synthesis', obsArgs, synth.type);
        const compressedText = [synth.title, synth.narrative, ...synth.facts.map((f) => `- ${f}`)].filter(Boolean).join('\n');
        const rawCharLen = buffered.reduce((acc, b) => acc + (b.argsSummary?.length || 0) + (b.title?.length || 0) + 40, 0);
        const originalTokens = Math.max(1, Math.ceil(rawCharLen / 4));
        const compressedTokens = Math.max(1, Math.ceil(compressedText.length / 4));
        this.db.markObservationCompressed(obs.id, compressedText, originalTokens, compressedTokens);

        this.gemini.embedText(`${synth.title} ${synth.narrative}`)
          .then((vec) => { if (vec) this.db.saveObservationEmbedding(obs.id, vec); })
          .catch(() => { });

        const updatedObs = this.db.getObservation(obs.id);
        if (updatedObs) {
          const formatted = formatObservationForViewer({
            ...updatedObs,
            project_path: session.project_path
          });
          this.broadcastMessage({
            type: 'new_observation',
            observation: formatted
          });
        }
        this.broadcast('observation_captured', {
          sessionId: session.id,
          observationId: obs.id,
          toolName: 'turn_synthesis'
        });
        turnSnippets.push(`[${synth.type}] ${synth.title}: ${synth.narrative}`);
      } else {
        const inspected = filesRead.slice(0, 6).join(', ');
        const actionSummary = buffered.slice(0, 5).map((b) => b.title).join('; ');
        turnSnippets.push(
          inspected
            ? `Inspected (${buffered.length} checks/reads): ${inspected}`
            : `Checked (${buffered.length} steps): ${actionSummary}`
        );
      }

      try {
        await this.summarizer.checkpoint(session.id, 'incremental', turnSnippets);
        const updatedSession = this.db.getSession(session.id);
        const latestCheckpoint = this.db.getLatestCheckpoint(session.id);
        if (updatedSession && latestCheckpoint) {
          const formattedSummary = formatSummaryForViewer(
            updatedSession,
            this.db.getObservationsForSession(session.id),
            latestCheckpoint
          );
          this.broadcastMessage({
            type: 'new_summary',
            summary: formattedSummary
          });
          this.broadcast('session_checkpoint', { sessionId: session.id, summary: latestCheckpoint.summary });
        }
      } catch (err: any) {
        this.log('Daemon', 'Turn checkpoint summarization failed', { sessionId: session.id, error: err?.message });
      }
    })();

    this.turnFlushInFlight.set(conversationId, run);
    try {
      await run;
    } finally {
      if (this.turnFlushInFlight.get(conversationId) === run) {
        this.turnFlushInFlight.delete(conversationId);
      }
    }
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    (res as any)._req = req;
    if (!req.url || !req.method) {
      return this.sendJson(res, 400, { error: 'Bad request' });
    }

    let url: URL;
    try {
      const cleanPath = (req.url || '/').replace(/^\/+/, '/');
      url = new URL(cleanPath, `http://127.0.0.1:${this.port}`);
    } catch {
      return this.sendJson(res, 400, { error: 'Invalid URL' });
    }

    // CORS preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, DELETE',
        'Access-Control-Allow-Headers': 'Content-Type'
      });
      return res.end();
    }

    // ─── Health check ──────────────────────────────────────────────────────────
    if (url.pathname === '/health') {
      return this.sendJson(res, 200, {
        ok: true,
        service: 'antigravity-memory-daemon',
        port: this.port,
        pid: process.pid,
        queueLength: this.compressionQueue.length,
        version: '0.2.0'
      });
    }

    // ─── SSE Stream (/stream, /api/stream, and /api/work-view/events) ──────────
    if (url.pathname === '/stream' || url.pathname === '/api/stream' || url.pathname === '/api/work-view/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });

      const projects = this.getProjectList();
      res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: Date.now() })}\n\n`);
      res.write(`data: ${JSON.stringify({
        type: 'initial_load',
        projects,
        sources: ['antigravity'],
        projectsBySource: { antigravity: projects },
        liveStatus: this.getLiveAgentStatus(),
        timestamp: Date.now()
      })}\n\n`);
      res.write(`data: ${JSON.stringify({
        type: 'processing_status',
        isProcessing: this.isCompressing,
        queueDepth: this.compressionQueue.length,
        liveStatus: this.getLiveAgentStatus(),
        timestamp: Date.now()
      })}\n\n`);

      this.sseClients.add(res);
      req.on('close', () => this.sseClients.delete(res));
      return;
    }

    // ─── Viewer Static Assets ──────────────────────────────────────────────────
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/work-view') {
        const workViewPath = path.join(this.staticDir, 'work-view.html');
        const targetPath = fs.existsSync(workViewPath) ? workViewPath : path.join(this.staticDir, 'viewer.html');
        return this.serveStaticFile(res, targetPath, 'text/html; charset=utf-8');
      }

      if (url.pathname === '/viewer' || url.pathname === '/ui') {
        const viewerPath = path.join(this.staticDir, 'viewer.html');
        return this.serveStaticFile(res, viewerPath, 'text/html; charset=utf-8');
      }

      // Check if file exists under web/ directory
      const relativePath = url.pathname.replace(/^\/+/, '').replace(/^(\.\.[\/\\])+/, '');
      const potentialStatic = path.join(this.staticDir, relativePath);
      if (fs.existsSync(potentialStatic) && fs.statSync(potentialStatic).isFile()) {
        return this.serveStaticFile(res, potentialStatic);
      }
    }

    // ─── Claude-Mem Viewer API Compatibility ────────────────────────────────────

    // 1. Projects
    if (req.method === 'GET' && url.pathname === '/api/projects') {
      const projects = this.getProjectList();
      return this.sendJson(res, 200, {
        projects,
        sources: ['antigravity'],
        projectsBySource: { antigravity: projects }
      });
    }

    // 2. Observations
    if (req.method === 'GET' && url.pathname === '/api/observations') {
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Math.min(Number(url.searchParams.get('limit') || 20), 100);
      const project = url.searchParams.get('project') || undefined;

      const { items: rawItems, total } = this.db.getPaginatedObservations(offset, limit, project);
      const items = rawItems.map((obs) => formatObservationForViewer(obs));
      return this.sendJson(res, 200, {
        items,
        hasMore: offset + items.length < total,
        offset,
        limit
      });
    }

    // 3. Summaries
    if (req.method === 'GET' && url.pathname === '/api/summaries') {
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Math.min(Number(url.searchParams.get('limit') || 20), 100);
      const project = url.searchParams.get('project') || undefined;

      const { items: rawRows, total } = this.db.getPaginatedSummariesWithMeta(offset, limit, project);
      const items = rawRows.map((row) =>
        formatSummaryForViewer(row.session, row.observations, row.latestCheckpoint)
      );
      return this.sendJson(res, 200, {
        items,
        hasMore: offset + items.length < total,
        offset,
        limit
      });
    }

    // 4. Prompts
    if (req.method === 'GET' && url.pathname === '/api/prompts') {
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Math.min(Number(url.searchParams.get('limit') || 20), 100);
      const project = url.searchParams.get('project') || undefined;

      const { items: rawSessions, total } = this.db.getPaginatedPrompts(offset, limit, project);
      const items = rawSessions.map((s) => ({
        id: toNumericId(s.id),
        content_session_id: s.id,
        project: path.basename(s.project_path),
        platform_source: 'antigravity',
        prompt_number: 1,
        prompt_text: s.user_prompt || '',
        created_at_epoch: s.created_at
      }));
      return this.sendJson(res, 200, {
        items,
        hasMore: offset + items.length < total,
        offset,
        limit
      });
    }

    // 4b. Sessions (for /viewer#/sessions)
    if (req.method === 'GET' && url.pathname === '/api/sessions') {
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Math.min(Number(url.searchParams.get('limit') || 50), 100);
      const project = url.searchParams.get('project') || undefined;
      const query = url.searchParams.get('q') || undefined;

      const { items: rawSessions, total } = this.db.getPaginatedSessionsWithMeta(offset, limit, project, query);
      const items = rawSessions.map((s) => ({
        id: s.id,
        short_id: s.short_id,
        title: s.custom_title || deriveSessionTitle(s, s.observations),
        user_prompt: s.user_prompt || '',
        summary: s.summary || '',
        project: s.project_path ? path.basename(s.project_path) : 'AntigravityMem',
        project_path: s.project_path,
        platform_source: 'antigravity',
        status: s.status,
        total_observations: s.total_observations,
        notes_count: s.notes_count,
        memory_count: s.total_observations + s.notes_count,
        tokens_saved: s.tokens_saved,
        created_at: new Date(s.created_at).toISOString(),
        created_at_epoch: s.created_at,
        ended_at_epoch: s.ended_at || null,
      }));
      return this.sendJson(res, 200, {
        items,
        total,
        hasMore: offset + items.length < total,
        offset,
        limit,
      });
    }

    // 4b-1. Session Checkpoints Ledger
    const sessionCheckpointsMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/checkpoints$/);
    if (req.method === 'GET' && sessionCheckpointsMatch) {
      const sessionId = decodeURIComponent(sessionCheckpointsMatch[1]);
      const session = this.db.getSession(sessionId);
      if (!session) return this.sendJson(res, 404, { error: 'Session not found' });
      const checkpoints = this.db.getCheckpointsForSession(sessionId);
      return this.sendJson(res, 200, { sessionId, checkpoints });
    }

    // 4b-2. Single Session Detail & Delete
    const sessionIdMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (sessionIdMatch) {
      const sessionId = decodeURIComponent(sessionIdMatch[1]);
      if (req.method === 'GET') {
        const detail = this.db.getSessionDetail(sessionId);
        if (!detail) return this.sendJson(res, 404, { error: 'Session not found' });
        const obsWithProject = detail.observations.map((o) =>
          formatObservationForViewer({ ...o, project_path: detail.session.project_path })
        );
        return this.sendJson(res, 200, {
          session: {
            ...detail.session,
            title: detail.session.custom_title || deriveSessionTitle(detail.session, detail.observations),
            project: detail.session.project_path ? path.basename(detail.session.project_path) : 'AntigravityMem',
          },
          summary: formatSummaryForViewer(detail.session, detail.observations, detail.checkpoints[detail.checkpoints.length - 1]),
          observations: obsWithProject,
          notes: detail.notes,
          checkpoints: detail.checkpoints,
        });
      }
      if (req.method === 'DELETE') {
        const session = this.db.getSession(sessionId);
        if (!session) return this.sendJson(res, 404, { error: 'Session not found' });
        const force = url.searchParams.get('force') === 'true';
        if (session.status === 'active' && !force) {
          return this.sendJson(res, 409, { error: 'Active session cannot be deleted without force=true' });
        }
        const ok = this.db.deleteSession(sessionId);
        if (!ok) return this.sendJson(res, 404, { error: 'Session not found' });
        if (session.conversation_id) {
          this.conversationToSession.delete(session.conversation_id);
          this.pendingFinalize.delete(session.conversation_id);
        }
        this.broadcastMessage({ type: 'item_deleted', itemType: 'session', id: sessionId, timestamp: Date.now() });
        this.broadcastMessage({ type: 'work_updated', timestamp: Date.now() });
        return this.sendJson(res, 200, { ok: true, id: sessionId });
      }
    }

    const obsIdMatch = url.pathname.match(/^\/api\/observations\/([^/]+)$/);
    if (req.method === 'DELETE' && obsIdMatch) {
      const obsId = decodeURIComponent(obsIdMatch[1]);
      const result = this.db.deleteObservation(obsId);
      if (!result.deleted) return this.sendJson(res, 404, { error: 'Observation not found' });
      this.broadcastMessage({
        type: 'item_deleted',
        itemType: 'observation',
        id: obsId,
        sessionId: result.sessionId,
        timestamp: Date.now(),
      });
      return this.sendJson(res, 200, { ok: true, id: obsId, sessionId: result.sessionId });
    }

    // 4c. Timeline kind counts
    if (req.method === 'GET' && url.pathname === '/api/timeline/counts') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      return this.sendJson(res, 200, { counts: this.db.getObservationTypeCounts(resolved) });
    }

    // 4d. Hybrid Search (FTS5 + Semantic Embeddings)
    if (req.method === 'GET' && url.pathname === '/api/search/hybrid') {
      const q = (url.searchParams.get('q') || '').trim();
      const project = url.searchParams.get('project') || undefined;
      const limit = Math.min(Number(url.searchParams.get('limit') || 25), 100);
      if (!q) return this.sendJson(res, 200, { items: [], mode: 'empty' });
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      const vec = await this.gemini.embedText(q);
      const items = this.db.searchHybrid(resolved, q, vec, limit);
      return this.sendJson(res, 200, {
        items,
        mode: vec ? 'hybrid' : 'fts5',
      });
    }

    // 4e. Work View & My Rules APIs
    if (req.method === 'GET' && url.pathname === '/api/build-story') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      return this.sendJson(res, 200, this.db.getBuildStoryOverview(resolved));
    }

    if (req.method === 'GET' && url.pathname === '/api/work-view/overview') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      const overview = this.db.getWorkViewOverview(resolved);
      const stats = this.db.getStats(resolved);
      return this.sendJson(res, 200, { ...overview, stats });
    }

    const reqDetailMatch = url.pathname.match(/^\/api\/work-view\/requests\/([^/]+)$/);
    if (req.method === 'GET' && reqDetailMatch) {
      const detail = this.db.getWorkRequestDetail(decodeURIComponent(reqDetailMatch[1]));
      if (!detail) return this.sendJson(res, 404, { error: 'Request not found' });
      return this.sendJson(res, 200, detail);
    }

    const reqMoveMatch = url.pathname.match(/^\/api\/work-view\/requests\/([^/]+)\/move$/);
    if (req.method === 'POST' && reqMoveMatch) {
      const body = await this.parseBody(req);
      const ok = this.db.moveWorkRequestFocus(decodeURIComponent(reqMoveMatch[1]), body.focusAreaId || null);
      if (!ok) return this.sendJson(res, 404, { error: 'Request not found' });
      this.broadcastMessage({ type: 'work_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true });
    }

    const reqTransitionMatch = url.pathname.match(/^\/api\/(?:work-requests|work-view\/requests)\/([^/]+)\/transition$/);
    if (req.method === 'POST' && reqTransitionMatch) {
      const body = await this.parseBody(req);
      const aliasMap: Record<string, 'working' | 'needs_you' | 'shipped' | 'idle'> = {
        active: 'working',
        working: 'working',
        human_handoff: 'needs_you',
        handoff: 'needs_you',
        needs_you: 'needs_you',
        shipped: 'shipped',
        idle: 'idle',
      };
      const rawStatus = String(body.status || '').toLowerCase();
      const normalizedStatus = aliasMap[rawStatus];
      if (!normalizedStatus) {
        return this.sendJson(res, 400, { error: 'Invalid target status' });
      }
      const result = this.db.transitionWorkRequest(decodeURIComponent(reqTransitionMatch[1]), normalizedStatus, {
        agentMove: typeof body.agentMove === 'string' ? body.agentMove : undefined,
        progressPct: typeof body.progressPct === 'number' ? body.progressPct : undefined,
        stage: body.stage,
      });
      if (!result.ok) {
        return this.sendJson(res, result.code || 400, { error: result.error });
      }
      this.broadcastMessage({ type: 'work_updated', requestId: result.request?.id, timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true, request: result.request });
    }

    const reqStatusMatch = url.pathname.match(/^\/api\/work-view\/requests\/([^/]+)\/status$/);
    if (req.method === 'POST' && reqStatusMatch) {
      const body = await this.parseBody(req);
      const valid = new Set(['needs_you', 'working', 'idle', 'shipped']);
      if (!valid.has(body.status)) return this.sendJson(res, 400, { error: 'Invalid status' });
      const ok = this.db.updateWorkRequestStatus(decodeURIComponent(reqStatusMatch[1]), body.status);
      if (!ok) return this.sendJson(res, 404, { error: 'Request not found' });
      this.broadcastMessage({ type: 'work_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true });
    }

    const focusActionMatch = url.pathname.match(/^\/api\/work-view\/focus\/([^/]+)\/action$/);
    if (req.method === 'POST' && focusActionMatch) {
      const body = await this.parseBody(req);
      const validActions = new Set(['keep', 'rename', 'merge', 'dismiss', 'done']);
      if (!validActions.has(body.action)) return this.sendJson(res, 400, { error: 'Invalid focus action' });
      const updated = this.db.curateFocusArea(decodeURIComponent(focusActionMatch[1]), body.action, {
        title: body.title,
        description: body.description,
        targetId: body.targetId,
      });
      if (!updated) return this.sendJson(res, 404, { error: 'Focus area not found' });
      this.broadcastMessage({ type: 'focus_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true, focusArea: updated });
    }

    if (url.pathname === '/api/work-view/rules') {
      if (req.method === 'GET') {
        const rules = this.db.listBehavioralRules();
        const syncInfo = url.searchParams.get('sync') === '1'
          ? syncApprovedRules(this.db, path.dirname(this.resolvedDbPath))
          : null;
        return this.sendJson(res, 200, { rules, syncInfo });
      }
      if (req.method === 'POST') {
        const body = await this.parseBody(req);
        if (!body.whenCondition || !body.thenBehavior) {
          return this.sendJson(res, 400, { error: 'whenCondition and thenBehavior are required' });
        }
        const rule = this.db.addManualBehavioralRule(body.whenCondition, body.thenBehavior, body.scope || 'everywhere');
        const syncInfo = syncApprovedRules(this.db, path.dirname(this.resolvedDbPath));
        this.broadcastMessage({ type: 'rules_updated', timestamp: Date.now() });
        return this.sendJson(res, 200, { ok: true, rule, syncInfo });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/work-view/rules/sync') {
      const syncInfo = syncApprovedRules(this.db, path.dirname(this.resolvedDbPath));
      return this.sendJson(res, 200, { ok: true, syncInfo });
    }

    const ruleActionMatch = url.pathname.match(/^\/api\/work-view\/rules\/([^/]+)\/action$/);
    if (req.method === 'POST' && ruleActionMatch) {
      const body = await this.parseBody(req);
      const validActions = new Set(['approve', 'edit', 'reject']);
      if (!validActions.has(body.action)) return this.sendJson(res, 400, { error: 'Invalid rule action' });
      const rule = this.db.curateBehavioralRule(decodeURIComponent(ruleActionMatch[1]), body.action, {
        whenCondition: body.whenCondition,
        thenBehavior: body.thenBehavior,
        scope: body.scope,
      });
      if (!rule) return this.sendJson(res, 404, { error: 'Rule not found' });
      const syncInfo = syncApprovedRules(this.db, path.dirname(this.resolvedDbPath));
      this.broadcastMessage({ type: 'rules_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true, rule, syncInfo });
    }

    if (req.method === 'POST' && url.pathname === '/api/work-view/refresh') {
      const recent = this.db.getRecentSessions(undefined, 5, false);
      let processed = 0;
      for (const s of recent) {
        if (!s.summary) continue;
        await this.finalizeWorkViewForSession(s.id, true);
        processed++;
      }
      this.broadcastMessage({ type: 'work_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, { ok: true, processed });
    }

    if (req.method === 'GET' && url.pathname === '/api/work-view/review-stack') {
      const project = url.searchParams.get('project') || undefined;
      const resolved = project && project !== 'all' ? this.resolveFullProjectPath(project) : undefined;
      return this.sendJson(res, 200, this.db.getReviewStackSnapshot(resolved));
    }

    if (req.method === 'POST' && url.pathname === '/api/work-view/review-stack/action') {
      const body = await this.parseBody(req);
      const validActions = new Set(['seen', 'skip', 'seen-group', 'bookmark', 'follow-up', 'set-follow-up', 'undo', 'undo-group']);
      if (!validActions.has(body.action)) {
        return this.sendJson(res, 400, { error: 'Invalid review-stack action' });
      }
      const project = typeof body.project === 'string' && body.project !== 'all'
        ? this.resolveFullProjectPath(body.project)
        : undefined;
      const result = this.db.applyReviewStackAction({ ...body, projectPath: project });
      this.broadcastMessage({ type: 'review_stack_updated', timestamp: Date.now() });
      return this.sendJson(res, 200, result);
    }

    // 5. Stats
    if (req.method === 'GET' && (url.pathname === '/api/stats' || url.pathname === '/stats')) {
      const stats = this.db.getStats();
      const uptimeSec = Math.floor((Date.now() - this.startTime) / 1000);
      const hours = Math.floor(uptimeSec / 3600);
      const minutes = Math.floor((uptimeSec % 3600) / 60);
      const uptimeStr = `${hours}h ${minutes}m`;

      let dbSize = 0;
      if (fs.existsSync(this.resolvedDbPath)) {
        try {
          dbSize = fs.statSync(this.resolvedDbPath).size;
        } catch { }
      }

      return this.sendJson(res, 200, {
        sessions: stats.sessions,
        observations: stats.observations,
        notes: stats.notes,
        tokensSaved: stats.tokensSaved,
        originalTokens: stats.originalTokens,
        averageCompressionPct: stats.averageCompressionPct,
        queueLength: this.compressionQueue.length,
        worker: {
          version: '0.2.0',
          uptime: uptimeStr,
          activeSessions: stats.sessions,
          sseClients: this.sseClients.size,
          port: this.port
        },
        database: {
          path: this.resolvedDbPath,
          size: dbSize,
          observations: stats.observations,
          sessions: stats.sessions,
          summaries: stats.sessions,
          firstObservationAt: stats.lastSessionAt
            ? new Date(stats.lastSessionAt).toISOString()
            : new Date().toISOString()
        }
      });
    }

    // 6. Processing Status
    if (req.method === 'GET' && url.pathname === '/api/processing-status') {
      return this.sendJson(res, 200, {
        isProcessing: this.isCompressing,
        queueDepth: this.compressionQueue.length,
        parkedSessions: [],
        liveStatus: this.getLiveAgentStatus(),
      });
    }

    // 7. Context Preview
    if (req.method === 'GET' && (url.pathname === '/api/context/preview' || url.pathname === '/context')) {
      const project = this.resolveFullProjectPath(url.searchParams.get('project') || process.cwd());
      const prompt = url.searchParams.get('prompt') || '';
      const context = this.ctx.buildContext({
        projectPath: project,
        currentPrompt: prompt,
        recentLimit: this.settings.recentLimit,
        injectApprovedRules: this.settings.injectApprovedRules,
      });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return res.end(context);
    }

    // 8. Settings
    if (url.pathname === '/api/settings') {
      if (req.method === 'GET') {
        return this.sendJson(res, 200, {
          recentLimit: this.settings.recentLimit,
          summaryBudgetChars: this.settings.summaryBudgetChars,
          injectApprovedRules: this.settings.injectApprovedRules,
          autoFilterNoise: this.settings.autoFilterNoise,
          model: this.gemini.getModelName(),
          port: this.port,
          stopDebounceMs: this.stopDebounceMs
        });
      }
      if (req.method === 'POST') {
        const body = await this.parseBody(req);
        const recentLimit = Number(body.recentLimit);
        const budget = Number(body.summaryBudgetChars);
        const newRecentLimit = Number.isFinite(recentLimit) && recentLimit >= 1 ? recentLimit : this.settings.recentLimit;
        const newBudget = Number.isFinite(budget) && budget >= 1000 ? budget : this.settings.summaryBudgetChars;
        const injectApprovedRules = typeof body.injectApprovedRules === 'boolean' ? body.injectApprovedRules : this.settings.injectApprovedRules;
        const autoFilterNoise = typeof body.autoFilterNoise === 'boolean' ? body.autoFilterNoise : this.settings.autoFilterNoise;
        this.settings = { recentLimit: newRecentLimit, summaryBudgetChars: newBudget, injectApprovedRules, autoFilterNoise };
        saveSettings(path.dirname(this.resolvedDbPath), this.settings);
        this.log('Settings', 'Updated settings', this.settings);
        return this.sendJson(res, 200, { success: true, settings: this.settings });
      }
    }

    // 9. Logs
    if (url.pathname === '/api/logs') {
      if (req.method === 'GET') {
        return this.sendJson(res, 200, {
          logs: this.logBuffer.join('\n'),
          count: this.logBuffer.length
        });
      }
    }

    if (url.pathname === '/api/logs/clear' && req.method === 'POST') {
      this.logBuffer = [];
      return this.sendJson(res, 200, { success: true });
    }

    // 10. Onboarding Explainer
    if (req.method === 'GET' && url.pathname === '/api/onboarding/explainer') {
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return res.end(`# Antigravity Memory

Persistent Context Across Sessions for Antigravity IDE & CLI.

Antigravity Memory automatically captures what your agent does during sessions, compresses the tool calls using Gemini Flash, stores observations in SQLite with FTS5, and injects relevant context into future sessions using fast lifecycle hooks.

- **Port**: ${this.port}
- **Database**: ${this.resolvedDbPath}
- **Status**: Active & Watching
`);
    }

    // ─── Lifecycle Hooks ───────────────────────────────────────────────────────

    // 0. SessionStart Hook (fires once when conversation begins)
    if (req.method === 'POST' && url.pathname === '/hook/SessionStart') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const projectPath = this.resolveProjectPath(body);
      const userPrompt = this.extractUserPrompt(body);

      const session = this.getOrCreateSessionForConversation(conversationId, projectPath, userPrompt || undefined);
      this.touchAgentStatus(conversationId, session.id, projectPath, 'working', body.machineId);
      const context = this.ctx.buildContext({
        projectPath,
        currentPrompt: userPrompt,
        recentLimit: this.settings.recentLimit,
        injectApprovedRules: this.settings.injectApprovedRules,
        excludeSessionId: session.id,
        currentSessionId: session.id,
        mode: 'start',
      });

      this.log('HOOK', `SessionStart: prompt="${userPrompt.replace(/\s+/g, ' ').slice(0, 80) || '(empty)'}"`, { conversationId, projectPath });
      this.broadcast('hook_session_start', { conversationId, projectPath, sessionId: session.id });

      if (!context || context.includes('No prior memory for this project.')) {
        return this.sendJson(res, 200, { injectSteps: [] });
      }

      this.injectedContextForConversation.add(conversationId);
      this.lastInjectedByProject.set(path.normalize(projectPath).toLowerCase(), {
        conversationId,
        sessionId: session.id,
        at: Date.now(),
      });
      this.log('HOOK', `[ALIGNMENT] SessionStart injected ${context.length} chars memory context`, { conversationId });

      return this.sendJson(res, 200, {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: context
            }
          }
        ]
      });
    }

    // 1. PreInvocation Hook
    if (req.method === 'POST' && url.pathname === '/hook/PreInvocation') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const projectPath = this.resolveProjectPath(body);
      const userPrompt = this.extractUserPrompt(body);

      const pendingTurn = this.pendingTurnFlush.get(conversationId);
      if (pendingTurn) {
        clearTimeout(pendingTurn);
        this.pendingTurnFlush.delete(conversationId);
        const prevSessionId = this.conversationToSession.get(conversationId);
        if (prevSessionId) {
          await this.flushTurnForConversation(conversationId, prevSessionId);
        }
      }

      const pendingFinalize = this.pendingFinalize.get(conversationId);
      if (pendingFinalize) {
        clearTimeout(pendingFinalize);
        this.pendingFinalize.delete(conversationId);
        this.log('Daemon', 'Cancelled pending Stop-finalize — conversation continued', { conversationId });
      }

      if (userPrompt) {
        this.turnPromptBuffer.set(conversationId, userPrompt);
      }

      const session = this.getOrCreateSessionForConversation(conversationId, projectPath, userPrompt || undefined);
      this.touchAgentStatus(conversationId, session.id, projectPath, 'working', body.machineId);
      this.db.ensureWorkRequestForSession(session, { status: 'working', stage: 'building' });
      const promptPreview = userPrompt.replace(/\s+/g, ' ').slice(0, 80);
      this.log('HOOK', `PreInvocation: received prompt "${promptPreview || '(empty)'}"`, { conversationId, projectPath });
      this.broadcast('hook_pre_invocation', { conversationId, projectPath, sessionId: session.id });

      if (this.injectedContextForConversation.has(conversationId)) {
        return this.sendJson(res, 200, { injectSteps: [] });
      }

      const context = this.ctx.buildContext({
        projectPath,
        currentPrompt: userPrompt,
        recentLimit: this.settings.recentLimit,
        injectApprovedRules: this.settings.injectApprovedRules,
        excludeSessionId: session.id,
        currentSessionId: session.id,
        mode: 'start',
      });

      if (!context || context.includes('No prior memory for this project.')) {
        return this.sendJson(res, 200, { injectSteps: [] });
      }

      this.injectedContextForConversation.add(conversationId);
      this.lastInjectedByProject.set(path.normalize(projectPath).toLowerCase(), {
        conversationId,
        sessionId: session.id,
        at: Date.now(),
      });
      this.log('HOOK', `[ALIGNMENT] Injected ${context.length} chars memory context into prompt`, { conversationId });

      return this.sendJson(res, 200, {
        injectSteps: [
          {
            ephemeralMessage: context
          }
        ]
      });
    }

    // 2. PreToolUse Hook
    if (req.method === 'POST' && url.pathname === '/hook/PreToolUse') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const toolName = body.toolCall?.name ?? body.tool_name ?? 'unknown_tool';
      const toolArgs = body.toolCall?.args ?? body.tool_input;
      const toolCall = { name: toolName, args: toolArgs };

      if (toolName) {
        this.lastPendingToolCall.set(conversationId, {
          name: toolName,
          args: toolArgs,
          timestamp: Date.now()
        });
        this.log('HOOK', `PreToolUse: ${toolName}`, { conversationId });
      }

      this.broadcast('hook_pre_tool_use', { conversationId, toolCall });
      return this.sendJson(res, 200, { decision: 'allow' });
    }

    // 3. PostToolUse Hook
    if (req.method === 'POST' && url.pathname === '/hook/PostToolUse') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const projectPath = this.resolveProjectPath(body);
      const session = this.getOrCreateSessionForConversation(conversationId, projectPath);

      const pendingTool = this.lastPendingToolCall.get(conversationId);
      const toolName = body.toolCall?.name ?? body.tool_name ?? pendingTool?.name ?? 'tool_call';
      const toolArgs = body.toolCall?.args ?? body.tool_input ?? pendingTool?.args ?? {};
      // Verified against claude-mem's real antigravity-cli adapter: PostToolUse
      // carries no real result payload, so `body.result` never exists. The prior
      // `JSON.stringify(body.result || body)` fallback stringified the whole raw
      // hook body (conversationId, workspacePaths, ...) as if it were the tool's
      // output — confirmed by an actual end-to-end run producing that garbage.
      const toolResult = body.error ? `Error: ${body.error}` : JSON.stringify({ status: 'completed' });
      const argsStr = toolArgs ? JSON.stringify(toolArgs) : '';
      const fast = this.settings.autoFilterNoise
        ? classifyAndFastCompress(toolName, argsStr, toolResult, session.project_path)
        : null;

      if (fast?.skipCapture) {
        this.log('HOOK', `PostToolUse: skipped low-signal tool ${toolName}`, { conversationId }, 'DEBUG');
        return this.sendJson(res, 200, {});
      }

      const files = deriveObservationFiles(argsStr, session.project_path, toolName);
      const title = fast?.title || formatToolTitle(toolName, argsStr, files.modified, files.read);
      const bufferedItem: TurnToolCallInput = {
        toolName,
        title,
        argsSummary: argsStr.slice(0, 240),
        filesRead: files.read,
        filesModified: files.modified,
        error: body.error ? String(body.error) : undefined,
      };
      const existingBuf = this.turnToolBuffer.get(conversationId) || [];
      existingBuf.push(bufferedItem);
      this.turnToolBuffer.set(conversationId, existingBuf);

      const argsLen = argsStr.length;
      const accumulated = (this.sessionCharBudget.get(session.id) || 0) + argsLen + (body.error ? String(body.error).length : 0);
      if (accumulated >= this.settings.summaryBudgetChars) {
        this.sessionCharBudget.set(session.id, 0);
        this.flushTurnForConversation(conversationId, session.id)
          .catch((err) => this.log('Daemon', 'Budget turn flush failed', { error: err?.message }));
      } else {
        this.sessionCharBudget.set(session.id, accumulated);
      }

      this.db.ensureWorkRequestForSession(session, { status: 'working', stage: 'building' });
      this.touchAgentStatus(conversationId, session.id, projectPath, 'working', body.machineId);
      this.log('HOOK', `PostToolUse: ${toolName} -> buffered in turn (${existingBuf.length} steps)`, { conversationId });

      return this.sendJson(res, 200, {});
    }

    // 4. PostInvocation Hook
    if (req.method === 'POST' && url.pathname === '/hook/PostInvocation') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      this.log('HOOK', `PostInvocation: turn completed`, { conversationId });
      return this.sendJson(res, 200, { injectSteps: [] });
    }

    // 5. Stop Hook
    if (req.method === 'POST' && url.pathname === '/hook/Stop') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const sessionId = this.conversationToSession.get(conversationId);

      const currentSession = sessionId ? this.db.getSession(sessionId) : undefined;
      if (currentSession && currentSession.status === 'active') {
        this.touchAgentStatus(conversationId, currentSession.id, currentSession.project_path, 'idle', body.machineId);
        const existingTurnTimer = this.pendingTurnFlush.get(conversationId);
        if (existingTurnTimer) clearTimeout(existingTurnTimer);

        const turnFlushDelayMs = Math.min(1500, Math.max(50, Math.floor(this.stopDebounceMs / 5)));
        const turnTimer = setTimeout(() => {
          this.pendingTurnFlush.delete(conversationId);
          void this.flushTurnForConversation(conversationId, sessionId!);
        }, turnFlushDelayMs);
        this.pendingTurnFlush.set(conversationId, turnTimer);
        if (typeof turnTimer.unref === 'function') turnTimer.unref();

        const existingTimer = this.pendingFinalize.get(conversationId);
        if (existingTimer) clearTimeout(existingTimer);

        this.log('Daemon', `Stop hook received — synthesizing turn in ${turnFlushDelayMs}ms; keeping session ${sessionId} active until SessionEnd`, { conversationId });

        const timer = setTimeout(async () => {
          this.pendingFinalize.delete(conversationId);
          try {
            await this.flushTurnForConversation(conversationId, sessionId!);
            await this.finalizeWorkViewForSession(sessionId!, true);
          } catch (err: any) {
            this.log('Daemon', 'Stop idle work-view update failed', { error: err?.message });
          }
        }, this.stopDebounceMs);
        this.pendingFinalize.set(conversationId, timer);
        if (typeof timer.unref === 'function') timer.unref();
      }

      return this.sendJson(res, 200, { decision: 'allow' });
    }

    // 6. SessionEnd Hook (immediate session close & summarization without debounce)
    if (req.method === 'POST' && url.pathname === '/hook/SessionEnd') {
      const body = await this.parseBody(req);
      const conversationId = this.resolveConversationId(body);
      const mappedSessionId = this.conversationToSession.get(conversationId)
        || this.db.getActiveSessionForConversation(conversationId)?.id;

      if (!mappedSessionId) {
        this.log('HOOK', 'SessionEnd: no active session mapped', { conversationId });
        return this.sendJson(res, 200, { ok: true, sessionId: null });
      }

      try {
        const summary = await this.finalizeConversationSession(conversationId, mappedSessionId, 'completed');
        this.log('HOOK', `SessionEnd finalized session ${mappedSessionId}`, { conversationId });
        return this.sendJson(res, 200, { ok: true, sessionId: mappedSessionId, summary });
      } catch (err: any) {
        this.log('Daemon', 'SessionEnd summarization failed', { error: err?.message });
        return this.sendJson(res, 200, { ok: false, sessionId: mappedSessionId, error: err?.message });
      }
    }

    // 7. Compact & Notification(compact) Hook — mid-session context repair
    if (
      req.method === 'POST' &&
      (url.pathname === '/hook/Compact' || url.pathname === '/api/hook/compact' || url.pathname === '/hook/Notification')
    ) {
      const body = await this.parseBody(req);
      const isNotification = url.pathname === '/hook/Notification';
      const notifKind = String(body.event ?? body.type ?? body.matcher ?? body.notification_type ?? '').toLowerCase();
      if (isNotification && !notifKind.includes('compact')) {
        return this.sendJson(res, 200, { injectSteps: [], ignored: true });
      }

      const conversationId = this.resolveConversationId(body);
      const projectPath = this.resolveProjectPath(body);
      const userPrompt = this.extractUserPrompt(body) || this.turnPromptBuffer.get(conversationId) || '';
      const mappedId = this.conversationToSession.get(conversationId);
      const activeSession = this.db.getActiveSessionForConversation(conversationId)
        || (mappedId ? this.db.getSession(mappedId) : undefined);

      if (activeSession && activeSession.status === 'active') {
        await this.flushTurnForConversation(conversationId, activeSession.id);
      }

      // Reset injection dedup so context is freshly repaired after host compaction
      this.injectedContextForConversation.delete(conversationId);
      const context = this.ctx.buildContext({
        projectPath,
        currentPrompt: userPrompt,
        recentLimit: this.settings.recentLimit,
        injectApprovedRules: this.settings.injectApprovedRules,
        currentSessionId: activeSession?.id,
        mode: 'start',
      });

      if (!context || context.includes('No prior memory for this project.')) {
        return this.sendJson(res, 200, { injectSteps: [], repaired: false });
      }

      this.injectedContextForConversation.add(conversationId);
      this.log('HOOK', `[COMPACT_REPAIR] Re-injected ${context.length} chars memory context`, { conversationId });
      this.broadcast('hook_compact_repaired', { conversationId, projectPath, sessionId: activeSession?.id || null });

      return this.sendJson(res, 200, {
        repaired: true,
        sessionId: activeSession?.id || null,
        injectSteps: [{ ephemeralMessage: context }],
      });
    }

    // ─── MCP Sync & Offload Endpoints ──────────────────────────────────────────
    if (req.method === 'POST' && url.pathname === '/api/mcp/context-status') {
      const body = await this.parseBody(req);
      const conversationId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
      const projectPath = typeof body.projectPath === 'string' ? body.projectPath.trim() : '';
      if (conversationId) {
        const alreadyInjected = this.injectedContextForConversation.has(conversationId);
        if (body.markInjected === true) {
          this.injectedContextForConversation.add(conversationId);
        }
        return this.sendJson(res, 200, {
          injected: alreadyInjected,
          sessionId: this.conversationToSession.get(conversationId),
        });
      }
      if (projectPath) {
        const key = path.normalize(projectPath).toLowerCase();
        const recent = this.lastInjectedByProject.get(key);
        const isFresh = Boolean(recent && Date.now() - recent.at < 10 * 60 * 1000);
        if (isFresh && recent && this.injectedContextForConversation.has(recent.conversationId)) {
          const active = this.db.getSession(recent.sessionId);
          if (active && active.status === 'active') {
            return this.sendJson(res, 200, { injected: true, sessionId: active.id });
          }
        }
      }
      return this.sendJson(res, 200, { injected: false });
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/compress') {
      const body = await this.parseBody(req);
      const observationId = body.observationId as string | undefined;
      if (!observationId) {
        return this.sendJson(res, 400, { error: 'observationId is required' });
      }
      const obs = this.db.getObservation(observationId);
      if (!obs) {
        return this.sendJson(res, 404, { error: 'Observation not found' });
      }
      if (obs.status !== 'compressed') {
        this.enqueueCompression(observationId);
      }
      const session = this.db.getSession(obs.session_id);
      this.broadcastMessage({
        type: 'new_observation',
        observation: formatObservationForViewer({ ...obs, project_path: session?.project_path })
      });
      return this.sendJson(res, 200, { queued: true, queueDepth: this.compressionQueue.length });
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/summarize') {
      const body = await this.parseBody(req);
      const sessionId = body.sessionId as string | undefined;
      if (!sessionId) {
        return this.sendJson(res, 400, { error: 'sessionId is required' });
      }
      const session = this.db.getSession(sessionId);
      if (!session) {
        return this.sendJson(res, 404, { error: 'Session not found' });
      }
      if (session.conversation_id) {
        const pendingTurn = this.pendingTurnFlush.get(session.conversation_id);
        if (pendingTurn) {
          clearTimeout(pendingTurn);
          this.pendingTurnFlush.delete(session.conversation_id);
        }
        await this.flushTurnForConversation(session.conversation_id, sessionId);

        const timer = this.pendingFinalize.get(session.conversation_id);
        if (timer) {
          clearTimeout(timer);
          this.pendingFinalize.delete(session.conversation_id);
        }
        if (this.conversationToSession.get(session.conversation_id) === sessionId) {
          this.conversationToSession.delete(session.conversation_id);
        }
        this.turnPromptBuffer.delete(session.conversation_id);
      }
      this.sessionCharBudget.delete(sessionId);

      const summary = await this.summarizer.summarize(sessionId);
      this.db.endSession(sessionId, summary, 'completed');
      const updated = this.db.getSession(sessionId);
      if (updated) {
        const formattedSummary = formatSummaryForViewer(
          updated,
          this.db.getObservationsForSession(sessionId),
          this.db.getLatestCheckpoint(sessionId)
        );
        this.broadcastMessage({ type: 'new_summary', summary: formattedSummary });
        await this.finalizeWorkViewForSession(sessionId, true);
      }
      this.broadcast('session_summarized', { sessionId, summary });
      return this.sendJson(res, 200, { ok: true, summary });
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/event') {
      const body = await this.parseBody(req);
      if (body.type === 'new_observation' && body.observationId) {
        const obs = this.db.getObservation(body.observationId);
        if (obs) {
          const session = this.db.getSession(obs.session_id);
          this.broadcastMessage({
            type: 'new_observation',
            observation: formatObservationForViewer({ ...obs, project_path: session?.project_path })
          });
        }
      } else if (body.type === 'session_started' && body.sessionId) {
        const session = this.db.getSession(body.sessionId);
        if (session) {
          this.broadcast('session_start', { session });
          this.broadcastMessage({
            type: 'new_prompt',
            prompt: {
              id: Math.abs(hashCode(session.id)) % 1000000,
              content_session_id: session.id,
              project: path.basename(session.project_path),
              platform_source: 'antigravity',
              prompt_number: 1,
              prompt_text: session.user_prompt || '',
              created_at_epoch: session.created_at
            }
          });
        }
      } else if (body.type === 'session_ended' && body.sessionId) {
        const session = this.db.getSession(body.sessionId);
        if (session) {
          if (session.conversation_id) {
            const timer = this.pendingFinalize.get(session.conversation_id);
            if (timer) {
              clearTimeout(timer);
              this.pendingFinalize.delete(session.conversation_id);
            }
            if (this.conversationToSession.get(session.conversation_id) === session.id) {
              this.conversationToSession.delete(session.conversation_id);
            }
          }
          const formattedSummary = formatSummaryForViewer(session, this.db.getObservationsForSession(session.id));
          this.broadcastMessage({ type: 'new_summary', summary: formattedSummary });
        }
      }
      return this.sendJson(res, 200, { ok: true });
    }

    // ─── Legacy Search & Session Endpoints ─────────────────────────────────────
    if (req.method === 'GET' && url.pathname === '/session/list') {
      const projectParam = url.searchParams.get('project');
      const limit = Number(url.searchParams.get('limit') || 10);
      const active = this.db.getActiveSessions(projectParam || undefined);
      const recent = this.db.getRecentSessions(projectParam || undefined, limit);
      return this.sendJson(res, 200, { active, recent });
    }

    if (req.method === 'GET' && url.pathname === '/search') {
      const projectParam = url.searchParams.get('project');
      const query = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || 10);
      const results = this.db.searchSessionsRanked(projectParam || undefined, query, limit);
      return this.sendJson(res, 200, { results });
    }

    return this.sendJson(res, 404, { error: 'Not found' });
  }
}

if (require.main === module) {
  const logFile = process.env.ANTIGRAVITY_MEM_LOG;
  if (logFile) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      const stream = fs.createWriteStream(logFile, { flags: 'a' });
      stream.on('error', () => {});
      const origStderrWrite = process.stderr.write.bind(process.stderr);
      const origStdoutWrite = process.stdout.write.bind(process.stdout);
      process.stderr.write = ((chunk: any, ...rest: any[]) => {
        try { stream.write(chunk); } catch {}
        return origStderrWrite(chunk, ...rest);
      }) as any;
      process.stdout.write = ((chunk: any, ...rest: any[]) => {
        try { stream.write(chunk); } catch {}
        return origStdoutWrite(chunk, ...rest);
      }) as any;
    } catch {}
  }
  process.on('uncaughtException', (err) => {
    console.error('[Uncaught Exception]', err);
  });
  process.on('unhandledRejection', (err) => {
    console.error('[Unhandled Rejection]', err);
  });
  const daemon = new MemoryDaemon();
  daemon.start().catch((err) => {
    console.error('[Daemon Fatal]', err);
    process.exit(1);
  });
}
