#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import os from 'os';

// MCP SDK imports
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// Direct imports of our modules
import { MemoryDatabase, Observation, Session } from '../core/database';
import { ContextManager, deriveObservationFiles, deriveObservationType } from '../core/context-manager';
import { loadSettings, saveSettings } from '../core/settings-store';
import { GeminiClient } from '../gemini/client';
import { SessionSummarizer } from '../gemini/summarizer';
import { syncApprovedRules } from '../core/rules-sync';
import { formatToolTitle } from '../core/signal-filter';

const APP_RESOURCE_URI = 'ui://antigravity-memory/viewer.html';
const APP_MIME_TYPE = 'text/html;profile=mcp-app';
const DAEMON_PORT = Number(process.env.ANTIGRAVITY_MEM_PORT || process.env.PORT || 37788);
const MCP_SYNC_TIMEOUT_MS = 25_000;

// DB path: prefer env var (set by MCP config), fallback to ~/.antigravity-mem/memory.db
const dbPath = process.env.ANTIGRAVITY_MEM_DB || path.join(os.homedir(), '.antigravity-mem', 'memory.db');
const dataDir = path.dirname(dbPath);
console.error('[MCP] Initializing with DB:', dbPath);
console.error('[MCP] Gemini model:', process.env.GEMINI_MODEL || 'default');

let db: MemoryDatabase;
let contextBuilder: ContextManager;
let gemini: GeminiClient;
let summarizer: SessionSummarizer;

try {
  db = new MemoryDatabase(dbPath);
  contextBuilder = new ContextManager(db);
  gemini = new GeminiClient();
  summarizer = new SessionSummarizer(db, gemini);
  console.error('[MCP] All modules initialized successfully');
} catch (err: any) {
  console.error('[MCP] FATAL: Failed to initialize modules:', err.message);
  process.exit(1);
}

async function postToDaemon<T = any>(
  pathname: string,
  payload: unknown,
  timeoutMs = 1500
): Promise<{ ok: true; data: T } | { ok: false; timedOut: boolean; error: string }> {
  try {
    const res = await fetch(`http://127.0.0.1:${DAEMON_PORT}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json().catch(() => ({}))) as T;
    if (!res.ok) {
      return { ok: false, timedOut: false, error: `HTTP ${res.status}` };
    }
    return { ok: true, data };
  } catch (err: any) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return { ok: false, timedOut, error: err?.message || String(err) };
  }
}

function formatArgsPreview(argsStr?: string, maxLen = 2000): string {
  if (!argsStr) return '';
  return argsStr.length > maxLen ? argsStr.slice(0, maxLen) + '…' : argsStr;
}

let cachedViewerHtml: { path: string; mtimeMs: number; html: string } | null = null;

function readViewerHtmlCached(htmlPath: string): string {
  const stat = fs.statSync(htmlPath);
  if (cachedViewerHtml && cachedViewerHtml.path === htmlPath && cachedViewerHtml.mtimeMs === stat.mtimeMs) {
    return cachedViewerHtml.html;
  }
  const html = fs.readFileSync(htmlPath, 'utf-8');
  cachedViewerHtml = { path: htmlPath, mtimeMs: stat.mtimeMs, html };
  return html;
}

function resolveViewerHtmlPath(): string {
  if (process.env.ANTIGRAVITY_MEM_APP_HTML && fs.existsSync(process.env.ANTIGRAVITY_MEM_APP_HTML)) {
    return process.env.ANTIGRAVITY_MEM_APP_HTML;
  }
  const distPath = path.resolve(__dirname, '..', 'mcp-app', 'viewer.html');
  if (fs.existsSync(distPath)) return distPath;
  return path.resolve(__dirname, '..', '..', 'dist', 'mcp-app', 'viewer.html');
}

function buildOverview(projectPath?: string, tab?: string, query?: string) {
  const projects = db.getAllProjectPaths();
  const normalizedTarget = projectPath && projectPath !== 'all'
    ? MemoryDatabase.normalizeProjectPath(projectPath)
    : 'all';
  const stats = db.getStats(normalizedTarget === 'all' ? undefined : normalizedTarget);
  const settings = loadSettings(dataDir);
  return {
    activeProject: normalizedTarget,
    projects,
    stats,
    settings,
    ...(tab ? { tab } : {}),
    ...(query ? { query } : {}),
  };
}

function formatSessionSummaryLines(s: Session): string {
  const date = new Date(s.created_at).toISOString().split('T')[0];
  const title = s.custom_title || s.user_prompt || 'No prompt';
  const header = `[${date}] ${s.id} (${s.status}) - ${title} | ${s.total_observations} observations`;
  const detailParts: string[] = [];
  if (s.summary_json) {
    try {
      const parsed = JSON.parse(s.summary_json) as {
        filesChanged?: string[];
        investigated?: string[];
        learned?: string[];
        openItems?: string[];
      };
      if (parsed.filesChanged?.length) detailParts.push(`Files: ${parsed.filesChanged.join(', ')}`);
      if (parsed.investigated?.length) detailParts.push(`Investigated: ${parsed.investigated.join('; ')}`);
      if (parsed.learned?.length) detailParts.push(`Learned: ${parsed.learned.join('; ')}`);
      if (parsed.openItems?.length) detailParts.push(`Open: ${parsed.openItems.join('; ')}`);
    } catch {
      // fall back to prose summary below
    }
  }
  if (detailParts.length === 0 && s.summary) {
    detailParts.push(s.summary.trim());
  }
  return detailParts.length > 0 ? `${header}\n  ${detailParts.join(' | ')}` : header;
}

function formatObservationDetail(o: Observation, includeArgs = true): string {
  const ts = new Date(o.timestamp).toISOString();
  const lines = [`${o.id} [${o.function_name}] (${o.status}, ${ts})`];
  if (includeArgs && o.function_args) {
    lines.push(`Args: ${formatArgsPreview(o.function_args)}`);
  }
  if (o.compressed_data) {
    lines.push(`Summary: ${o.compressed_data}`);
  }
  if (o.function_result && o.function_result !== '{"status":"completed"}') {
    lines.push(`Result: ${formatArgsPreview(o.function_result)}`);
  }
  if (!o.compressed_data && (!o.function_result || o.function_result === '{"status":"completed"}') && !o.function_args) {
    lines.push('(no content)');
  }
  return lines.join('\n');
}

const server = new McpServer({
  name: 'antigravity-memory',
  version: '0.2.0',
});

// ─── MCP App Resource: Self-contained single-file Memory Viewer ──────────────

server.registerResource(
  'memory_viewer_ui',
  APP_RESOURCE_URI,
  {
    title: 'Antigravity Memory Viewer',
    description: 'Interactive cross-session memory viewer and search UI.',
    mimeType: APP_MIME_TYPE,
    _meta: { ui: { prefersBorder: false } },
  },
  async (uri) => {
    const htmlPath = resolveViewerHtmlPath();
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`MCP App bundle not found at ${htmlPath}. Run "npm run build" first.`);
    }
    const html = readViewerHtmlCached(htmlPath);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: APP_MIME_TYPE,
          text: html,
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    };
  }
);

// ─── MCP App Tool: Open interactive viewer (inline, side pane, or sidebar) ──

server.registerTool(
  'memory_open_viewer',
  {
    title: 'Memory Viewer',
    description: 'Open the interactive Antigravity Memory viewer to browse sessions, compressed observations, important notes, and search history.',
    inputSchema: {
      projectPath: z.string().optional().describe('Optional project path to preselect (omit or "all" for all projects)'),
      tab: z.enum(['feed', 'work', 'sessions', 'notes', 'rules', 'story', 'search']).optional().describe('Initial tab to display'),
      query: z.string().optional().describe('Optional search query when opening on the search tab'),
    },
    _meta: {
      ui: { resourceUri: APP_RESOURCE_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Memory' },
          { type: 'global', title: 'Memory' },
        ],
      },
    },
  },
  async ({ projectPath, tab, query }) => {
    try {
      const overview = buildOverview(projectPath, tab, query);
      const { stats, activeProject } = overview;
      return {
        content: [
          {
            type: 'text' as const,
            text: `Memory Viewer ready (${activeProject === 'all' ? 'All projects' : activeProject}): ${stats.sessions} sessions, ${stats.observations} observations, ${stats.notes} notes, ~${stats.tokensSaved} tokens saved.`,
          },
        ],
        structuredContent: overview,
      };
    } catch (err: any) {
      console.error('[MCP] memory_open_viewer error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── App-only UI Data Tools (hidden from model) ──────────────────────────────

server.registerTool(
  'memory_app_overview',
  {
    title: 'Memory App Overview',
    description: 'Fetch project list, summary stats, and settings for the Memory Viewer UI.',
    inputSchema: {
      projectPath: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ projectPath }) => {
    try {
      const overview = buildOverview(projectPath);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(overview) }],
        structuredContent: overview,
      };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.registerTool(
  'memory_app_feed',
  {
    title: 'Memory App Feed',
    description: 'Fetch paginated observations, work requests, sessions, important notes, behavioral rules, or hybrid search matches for the Memory Viewer UI.',
    inputSchema: {
      projectPath: z.string().optional(),
      tab: z.enum(['feed', 'work', 'sessions', 'notes', 'rules', 'story', 'search']).optional().default('feed'),
      kind: z.string().optional(),
      query: z.string().optional(),
      offset: z.number().int().min(0).optional().default(0),
      limit: z.number().int().min(1).max(50).optional().default(15),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ projectPath, tab, kind, query, offset, limit }) => {
    try {
      const scopedProject = projectPath && projectPath !== 'all'
        ? MemoryDatabase.normalizeProjectPath(projectPath)
        : undefined;

      if (tab === 'work') {
        const overview = db.getWorkViewOverview(scopedProject);
        const all = overview.allRequests;
        const page = all.slice(offset, offset + limit);
        const items = page.map((r) => ({
          id: r.id,
          kind: 'work',
          title: r.title,
          subtitle: `${r.project_path} · ${r.progress_pct}% · ${r.stage}`,
          body: [r.summary || '', r.agent_move ? `Agent's move: ${r.agent_move}` : ''].filter(Boolean).join('\n'),
          badges: [
            { label: r.status.replace('_', ' '), tone: r.status === 'shipped' ? 'success' : r.status === 'needs_you' ? 'danger' : 'info' },
            ...(r.focus_area_title ? [{ label: r.focus_area_title, tone: 'warning' as const }] : []),
          ],
          timestamp: r.reviewed_at,
          projectPath: r.project_path,
        }));
        const data = { items, total: all.length, hasMore: all.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${items.length} work items` }], structuredContent: data };
      }

      if (tab === 'story') {
        const story = db.getBuildStoryOverview(scopedProject);
        const v = story.velocity;
        const velocityCard = {
          id: 'story-velocity',
          kind: 'story',
          title: `Weekly Velocity: ${v.sessionsThisWeek} sessions · ${v.shippedThisWeek} shipped · ${v.filesTouchedThisWeek} files`,
          subtitle: `Previous week: ${v.sessionsPrevWeek} sessions (${v.weeklyTrendPct >= 0 ? '+' : ''}${v.weeklyTrendPct}%)`,
          body: story.groupedByFocus.slice(0, 4).map((g) => `• ${g.focusTitle}: ${g.entries.length} milestones`).join('\n') || 'No focus milestones yet.',
          badges: [{ label: 'Velocity', tone: 'info' as const }],
        };
        const page = story.entries.slice(offset, offset + limit);
        const entryItems = page.map((e) => ({
          id: e.id,
          kind: 'story',
          title: e.title,
          subtitle: [e.focus_area_title || 'General', e.files_count ? `${e.files_count} files` : ''].filter(Boolean).join(' · '),
          body: e.narrative,
          badges: [
            ...(e.milestone ? [{ label: e.milestone, tone: 'success' as const }] : []),
            ...(e.focus_area_title ? [{ label: e.focus_area_title, tone: 'warning' as const }] : []),
          ],
          timestamp: e.entry_date,
          projectPath: e.project_path,
        }));
        const items = offset === 0 ? [velocityCard, ...entryItems] : entryItems;
        const data = { items, total: story.entries.length + 1, hasMore: story.entries.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${entryItems.length} build story entries` }], structuredContent: data };
      }

      if (tab === 'rules') {
        const all = db.listBehavioralRules().filter((r) => r.status !== 'rejected');
        const page = all.slice(offset, offset + limit);
        const items = page.map((r) => ({
          id: r.id,
          kind: 'rule',
          ruleStatus: r.status,
          title: `When ${r.when_condition}`,
          subtitle: `${r.scope} · ${r.strength} · seen ${r.repeat_count}×`,
          body: `Then ${r.then_behavior}`,
          badges: [
            { label: r.status, tone: r.status === 'approved' ? 'success' : 'warning' },
            { label: r.source === 'manual' ? 'manual' : 'auto-learned', tone: r.source === 'manual' ? 'info' : 'warning' },
            { label: r.strength, tone: 'info' },
          ],
          timestamp: r.updated_at,
        }));
        const data = { items, total: all.length, hasMore: all.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${items.length} rules` }], structuredContent: data };
      }

      if (tab === 'sessions') {
        const all = db.getRecentSessions(scopedProject, offset + limit + 1, true);
        const page = all.slice(offset, offset + limit);
        const items = page.map((s) => {
          let files: string[] = [];
          let body = s.summary || '';
          if (s.summary_json) {
            try {
              const parsed = JSON.parse(s.summary_json) as {
                filesChanged?: string[];
                investigated?: string[];
                learned?: string[];
                openItems?: string[];
              };
              files = parsed.filesChanged || [];
              const parts: string[] = [];
              if (parsed.investigated?.length) parts.push(`Investigated: ${parsed.investigated.join('; ')}`);
              if (parsed.learned?.length) parts.push(`Learned: ${parsed.learned.join('; ')}`);
              if (parsed.openItems?.length) parts.push(`Open: ${parsed.openItems.join('; ')}`);
              if (parts.length > 0 && body) body = `${body}\n\n${parts.join('\n')}`;
              else if (parts.length > 0) body = parts.join('\n');
            } catch {
              // keep prose body
            }
          }
          const tone: 'info' | 'success' | 'warning' =
            s.status === 'active' ? 'info' : s.status === 'summarized' ? 'success' : 'warning';
          return {
            id: s.id,
            kind: 'session',
            title: s.custom_title || s.user_prompt || `Session ${new Date(s.created_at).toISOString().split('T')[0]}`,
            subtitle: `${s.project_path} · ${s.total_observations} observations`,
            body: body || '(No summary yet)',
            badges: [{ label: s.status, tone }],
            files,
            timestamp: s.created_at,
            projectPath: s.project_path,
          };
        });
        const data = { items, total: all.length, hasMore: all.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${items.length} sessions` }], structuredContent: data };
      }

      if (tab === 'notes') {
        const all = db.getImportantNotes(scopedProject, offset + limit + 1);
        const page = all.slice(offset, offset + limit);
        const items = page.map((n) => ({
          id: n.id,
          kind: 'note',
          title: n.session_user_prompt || `Session ${n.session_id}`,
          subtitle: `Session ${n.session_id}`,
          body: [n.user_prompt ? `Prompt: ${n.user_prompt}` : '', n.ai_response || '', n.annotation ? `Note: ${n.annotation}` : '']
            .filter(Boolean)
            .join('\n'),
          badges: [{ label: n.note_type, tone: n.note_type === 'security' ? 'danger' : n.note_type === 'bugfix' ? 'warning' : 'info' }],
          timestamp: n.timestamp,
        }));
        const data = { items, total: all.length, hasMore: all.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${items.length} notes` }], structuredContent: data };
      }

      if (tab === 'search') {
        const trimmed = (query || '').trim();
        if (!trimmed) {
          const empty = { items: [], total: 0, hasMore: false, tab, projectPath: scopedProject || 'all' };
          return { content: [{ type: 'text' as const, text: 'Enter a search query.' }], structuredContent: empty };
        }
        const isWildcardBrowse = /^[\s*]+$/.test(trimmed);
        const queryVector = isWildcardBrowse ? null : await gemini.embedText(trimmed);
        const merged = db.searchHybrid(scopedProject, trimmed, queryVector, offset + limit + 1);
        const page = merged.slice(offset, offset + limit);
        const items = page.map((r) => ({
          id: r.id,
          kind: 'index',
          title: r.title,
          subtitle: `score ${r.score.toFixed(2)}`,
          body: r.snippet || '(no snippet)',
          badges: [{ label: r.type, tone: r.type === 'session' ? 'success' : r.type === 'note' ? 'warning' : 'info' }],
          timestamp: r.date,
        }));
        const data = { items, total: merged.length, hasMore: merged.length > offset + limit, tab, projectPath: scopedProject || 'all' };
        return { content: [{ type: 'text' as const, text: `${items.length} matches` }], structuredContent: data };
      }

      // Default tab: 'feed' (paginated observations)
      const kindFilter = kind && kind !== 'all' ? kind.toLowerCase() : undefined;
      const { items: rawObs, total } = db.getPaginatedObservations(offset, limit, scopedProject, kindFilter);
      const items = rawObs.map((o) => {
        const files = deriveObservationFiles(o.function_args, o.project_path, o.function_name);
        const obsType = o.observation_type || deriveObservationType(o.function_name, o.function_result);
        return {
          id: o.id,
          kind: 'observation',
          obsType,
          title: formatToolTitle(o.function_name, o.function_args, files.modified, files.read),
          subtitle: o.project_path || undefined,
          body: o.compressed_data || formatArgsPreview(o.function_args, 600) || (o.function_result !== '{"status":"completed"}' ? formatArgsPreview(o.function_result, 600) : '') || '(captured)',
          badges: [
            { label: obsType, tone: o.status === 'compressed' ? 'success' : 'info' },
          ],
          files: [...files.modified, ...files.read],
          timestamp: o.timestamp,
          projectPath: o.project_path,
        };
      });
      const data = { items, total, hasMore: offset + rawObs.length < total, tab: 'feed', projectPath: scopedProject || 'all' };
      return { content: [{ type: 'text' as const, text: `${items.length} observations` }], structuredContent: data };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.registerTool(
  'memory_app_rule_action',
  {
    title: 'Memory App Rule Action',
    description: 'Approve or reject a behavioral rule from the Memory Viewer UI and sync MY-RULES.md.',
    inputSchema: {
      ruleId: z.string(),
      action: z.enum(['approve', 'reject']),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ ruleId, action }) => {
    try {
      const updated = db.curateBehavioralRule(ruleId, action);
      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Rule not found: ${ruleId}` }], isError: true };
      }
      const syncInfo = syncApprovedRules(db, dataDir);
      return {
        content: [{ type: 'text' as const, text: `Rule ${action}d (${syncInfo.count} active)` }],
        structuredContent: { ok: true, rule: updated, activeCount: syncInfo.count },
      };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.registerTool(
  'memory_app_session_checkpoints',
  {
    title: 'Memory App Session Checkpoints',
    description: 'Fetch turn-by-turn summary checkpoints for a session in the Memory Viewer UI.',
    inputSchema: {
      sessionId: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ sessionId }) => {
    try {
      const checkpoints = db.getCheckpointsForSession(sessionId);
      return {
        content: [{ type: 'text' as const, text: `${checkpoints.length} checkpoints` }],
        structuredContent: { sessionId, checkpoints },
      };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

server.registerTool(
  'memory_app_update_settings',
  {
    title: 'Update Memory App Settings',
    description: 'Persist recentLimit and summaryBudgetChars from the Memory Viewer UI.',
    inputSchema: {
      recentLimit: z.number().int().min(1).max(50).optional(),
      summaryBudgetChars: z.number().int().min(1000).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ recentLimit, summaryBudgetChars }) => {
    try {
      const current = loadSettings(dataDir);
      const next = {
        ...current,
        recentLimit: typeof recentLimit === 'number' && Number.isFinite(recentLimit) && recentLimit >= 1 ? recentLimit : current.recentLimit,
        summaryBudgetChars: typeof summaryBudgetChars === 'number' && Number.isFinite(summaryBudgetChars) && summaryBudgetChars >= 1000 ? summaryBudgetChars : current.summaryBudgetChars,
      };
      saveSettings(dataDir, next);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(next) }],
        structuredContent: { ok: true, settings: next },
      };
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Get or start active session ──────────────────────────────────────

server.registerTool(
  'memory_get_or_start_session',
  {
    description: 'Return the active session for a project, or start one if none exists. Automatically closes sessions that have been active for more than 24 hours.',
    inputSchema: {
      projectPath: z.string().describe('Absolute path to the project directory'),
      userPrompt: z.string().optional().describe('If creating, initial user prompt'),
      conversationId: z.string().optional().describe('This conversation\'s unique identifier, if known — ensures this session is not shared with a different concurrent conversation on the same project'),
    },
  },
  async ({ projectPath, userPrompt, conversationId }) => {
    try {
      const existing = conversationId
        ? db.getActiveSessionForConversation(conversationId)
        : db.getActiveSession(projectPath);
      if (existing) {
        const isStale = Date.now() - existing.created_at > MemoryDatabase.STALE_SESSION_MS;
        if (isStale) {
          db.closeStaleActiveSessions(existing.project_path || projectPath);
          const session = db.createSession(projectPath, userPrompt, conversationId);
          void postToDaemon('/api/mcp/event', { type: 'session_started', sessionId: session.id }, 500);
          return {
            content: [{ type: 'text' as const, text: `Previous session was stale (>24h old) — auto-closed. New session started: ${session.id}` }],
          };
        }
        return {
          content: [{ type: 'text' as const, text: `Active session found: ${existing.id}` }],
        };
      }
      const session = db.createSession(projectPath, userPrompt, conversationId);
      void postToDaemon('/api/mcp/event', { type: 'session_started', sessionId: session.id }, 500);
      return {
        content: [{ type: 'text' as const, text: `No active session found. Started new session: ${session.id}` }],
      };
    } catch (err: any) {
      console.error('[MCP] memory_get_or_start_session error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Save a note (prompt + response capture) ──────────────────────────

server.registerTool(
  'memory_save_note',
  {
    description: 'Save a note to the active session. Call this AFTER every significant action to record what happened. This is the PRIMARY way context is captured for future sessions. Be detailed — include file names, what changed, and why. The richer the note, the better the memory.',
    inputSchema: {
      sessionId: z.string().describe('The active session ID'),
      userPrompt: z.string().optional().describe('What the user asked or requested'),
      aiResponse: z.string().optional().describe('Detailed summary of what you did: files created/modified, components added, logic changes, validations added. Be specific with file paths and function names.'),
      annotation: z.string().optional().describe('Key decisions, trade-offs, gotchas, dependencies added, or things left incomplete for follow-up'),
    },
  },
  async ({ sessionId, userPrompt, aiResponse, annotation }) => {
    try {
      if (!userPrompt && !aiResponse && !annotation) {
        return { content: [{ type: 'text' as const, text: 'Error: provide at least one of userPrompt, aiResponse, or annotation' }], isError: true };
      }
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      const note = db.saveNote(sessionId, userPrompt, aiResponse, annotation, 'manual');
      const statusHint = session.status !== 'active'
        ? ` Note: session ${sessionId} already has status "${session.status}".`
        : '';
      return { content: [{ type: 'text' as const, text: `Note saved (${note.id}). Prompt/response recorded for future context.${statusHint}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_save_note error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Get memory context ────────────────────────────────────────────────

server.registerTool(
  'memory_get_context',
  {
    description: 'Retrieve past session context for a project. Use this at the START of a conversation to load historical knowledge about the codebase — what was done before, key decisions, files modified, etc.',
    inputSchema: {
      projectPath: z.string().describe('Absolute path to the project directory'),
      currentPrompt: z.string().optional().describe('The current user prompt, used to find relevant past sessions'),
    },
  },
  async ({ projectPath, currentPrompt }) => {
    try {
      const ctx = contextBuilder.buildContext({
        projectPath,
        currentPrompt: currentPrompt || '',
      });
      return { content: [{ type: 'text' as const, text: ctx }] };
    } catch (err: any) {
      console.error('[MCP] memory_get_context error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Session start — one-call bootstrap (session + context) ───────────

server.registerTool(
  'memory_session_start',
  {
    description: 'One-call session bootstrap: gets or starts the active session AND loads historical context for a project, in a single round trip. Prefer this over calling memory_get_or_start_session + memory_get_context separately at the start of a conversation.',
    inputSchema: {
      projectPath: z.string().describe('Absolute path to the project directory'),
      userPrompt: z.string().optional().describe('The current user prompt — used both to start a new session if needed, and to find relevant past context'),
      conversationId: z.string().optional().describe('This conversation\'s unique identifier, if known — ensures this session is not shared with a different concurrent conversation on the same project'),
    },
  },
  async ({ projectPath, userPrompt, conversationId }) => {
    try {
      let sessionLine: string;
      let activeSessionId: string;
      const existing = conversationId
        ? db.getActiveSessionForConversation(conversationId)
        : db.getActiveSession(projectPath);
      if (existing) {
        const isStale = Date.now() - existing.created_at > MemoryDatabase.STALE_SESSION_MS;
        if (isStale) {
          db.closeStaleActiveSessions(existing.project_path || projectPath);
          const session = db.createSession(projectPath, userPrompt, conversationId);
          activeSessionId = session.id;
          void postToDaemon('/api/mcp/event', { type: 'session_started', sessionId: session.id }, 500);
          sessionLine = `Previous session was stale (>24h old) — auto-closed. New session started: ${session.id}`;
        } else {
          activeSessionId = existing.id;
          sessionLine = `Active session found: ${existing.id}`;
        }
      } else {
        const session = db.createSession(projectPath, userPrompt, conversationId);
        activeSessionId = session.id;
        void postToDaemon('/api/mcp/event', { type: 'session_started', sessionId: session.id }, 500);
        sessionLine = `No active session found. Started new session: ${session.id}`;
      }

      let alreadyInjected = false;
      if (conversationId) {
        const statusRes = await postToDaemon<{ injected: boolean }>(
          '/api/mcp/context-status',
          { conversationId, markInjected: true },
          400
        );
        alreadyInjected = Boolean(statusRes.ok && statusRes.data?.injected);
      }

      const stats = db.getStats();
      const statsLine = stats.tokensSaved > 0
        ? `\n📊 Memory stats: ${stats.sessions} sessions, ${stats.observations} observations, ~${stats.tokensSaved} tokens saved (${stats.averageCompressionPct}% avg compression).`
        : '';

      if (alreadyInjected) {
        return {
          content: [
            {
              type: 'text' as const,
              text: `${sessionLine}${statsLine}\n\n(Memory context already injected by SessionStart hook; use memory_search_index or memory_get_context if you need older details.)`,
            },
          ],
        };
      }

      const settings = loadSettings(dataDir);
      const ctx = contextBuilder.buildContext({
        projectPath,
        currentPrompt: userPrompt || '',
        recentLimit: settings.recentLimit,
        injectApprovedRules: settings.injectApprovedRules,
        excludeSessionId: activeSessionId,
      });
      return { content: [{ type: 'text' as const, text: `${sessionLine}${statsLine}\n\n${ctx}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_session_start error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: End/summarize a session ───────────────────────────────────────────

server.registerTool(
  'memory_end_session',
  {
    description: 'End and summarize a coding session. This generates a rich summary using Gemini from all saved notes and observations. Call this when the user is done with a task. IMPORTANT: Make sure you called memory_save_note at least once BEFORE calling this, otherwise the summary will be empty.',
    inputSchema: {
      sessionId: z.string().describe('The session ID to finalize'),
    },
  },
  async ({ sessionId }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }

      // Prefer running summarization through the daemon so conversation maps,
      // pending Stop timers, and live SSE viewers stay in sync.
      const daemonRes = await postToDaemon<{ ok: boolean; summary?: string }>(
        '/api/mcp/summarize',
        { sessionId },
        MCP_SYNC_TIMEOUT_MS
      );
      if (daemonRes.ok && daemonRes.data?.summary) {
        return { content: [{ type: 'text' as const, text: `Session summarized and saved.\n\nSummary:\n${daemonRes.data.summary}` }] };
      }
      if (!daemonRes.ok && daemonRes.timedOut) {
        return {
          content: [{ type: 'text' as const, text: `Session ${sessionId} summarization is continuing in the background daemon.` }],
        };
      }

      // Daemon offline: summarize locally with a bounded wait so slow agy calls
      // don't exceed MCP client timeouts.
      const localTask = summarizer.summarize(sessionId).then((summary) => {
        db.endSession(sessionId, summary, 'completed');
        void postToDaemon('/api/mcp/event', { type: 'session_ended', sessionId }, 500);
        return summary;
      });
      localTask.catch((e) => console.error('[MCP] Background summarization error:', e?.message || e));

      const outcome = await Promise.race([
        localTask.then((summary) => ({ done: true as const, summary })),
        new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), MCP_SYNC_TIMEOUT_MS)),
      ]);
      if (!outcome.done) {
        return {
          content: [{ type: 'text' as const, text: `Session ${sessionId} summarization is running in background (will be stored in SQLite shortly).` }],
        };
      }
      return { content: [{ type: 'text' as const, text: `Session summarized and saved.\n\nSummary:\n${outcome.summary}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_end_session error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error summarizing: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Set session title ────────────────────────────────────────────────

server.registerTool(
  'memory_set_title',
  {
    description: 'Set a custom display title for a session, overriding the auto-derived one shown in search results and the viewer.',
    inputSchema: {
      sessionId: z.string().describe('The session ID to rename'),
      title: z.string().describe('The custom title to display for this session'),
    },
  },
  async ({ sessionId, title }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      db.setSessionTitle(sessionId, title);
      return { content: [{ type: 'text' as const, text: `Session ${sessionId} title set to: ${title}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_set_title error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Session status ───────────────────────────────────────────────────

server.registerTool(
  'memory_session_status',
  {
    description: 'Get the current status/counts for a session (observations per status, notes count, summary if present).',
    inputSchema: {
      sessionId: z.string().describe('The session ID to inspect'),
    },
  },
  async ({ sessionId }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      const counts = db.getObservationCounts(sessionId);
      const summary = session.summary || '(no summary yet)';
      const statusText = `Session ${sessionId}\nStatus: ${session.status}\nObservations: ${JSON.stringify(counts.observations)}\nNotes: ${counts.notes}\nSummary: ${summary}`;
      return { content: [{ type: 'text' as const, text: statusText }] };
    } catch (err: any) {
      console.error('[MCP] memory_session_status error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Record an observation ─────────────────────────────────────────────

server.registerTool(
  'memory_observe',
  {
    description: 'Record a coding action/observation in the current session. Use this when you make a significant change (create file, modify component, fix bug, etc.).',
    inputSchema: {
      sessionId: z.string().describe('The active session ID'),
      action: z.string().describe('What action was performed (e.g., "created file", "modified component", "fixed bug")'),
      details: z.string().describe('Details of the change — files affected, what changed, why'),
      compress: z.boolean().optional().default(true).describe('Whether to queue this for Gemini compression'),
    },
  },
  async ({ sessionId, action, details, compress }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      const obs = db.saveObservation(sessionId, action, { details });
      db.updateObservationResult(obs.id, details);

      if (compress) {
        const daemonQueued = await postToDaemon('/api/mcp/compress', { observationId: obs.id }, 1500);
        if (!daemonQueued.ok) {
          // Daemon offline: compress asynchronously so the MCP tool call never
          // blocks for minutes on agy CLI or rate-limit backoffs.
          void (async () => {
            try {
              const compressed = await gemini.compressObservation({
                functionName: action,
                functionArgs: JSON.stringify({ details }),
                functionResult: details,
              });
              const originalTokens = Math.ceil(details.length / 4);
              const compressedTokens = Math.ceil(compressed.length / 4);
              db.markObservationCompressed(obs.id, compressed, originalTokens, compressedTokens);
              const vec = await gemini.embedText(`${action} ${compressed}`);
              if (vec) db.saveObservationEmbedding(obs.id, vec);
            } catch (compErr: any) {
              console.error('[MCP] Background compression failed:', compErr.message);
            }
          })();
        }
        return { content: [{ type: 'text' as const, text: `Observation recorded (${obs.id}): ${action} (queued for compression)` }] };
      }

      void postToDaemon('/api/mcp/event', { type: 'new_observation', observationId: obs.id }, 500);
      return { content: [{ type: 'text' as const, text: `Observation recorded (${obs.id}): ${action}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_observe error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: List sessions for a project ───────────────────────────────────────

server.registerTool(
  'memory_list_sessions',
  {
    description: 'List recent coding sessions for a project (or all projects), including their status, summaries, and observation counts.',
    inputSchema: {
      projectPath: z.string().optional().describe('Absolute path to the project directory, or omit/"all" for all projects'),
      limit: z.number().optional().default(5).describe('Maximum number of sessions to return'),
      includeActive: z.boolean().optional().default(true).describe('Include still-active sessions in addition to completed/summarized ones'),
    },
  },
  async ({ projectPath, limit, includeActive }) => {
    try {
      const sessions = db.getRecentSessions(projectPath, limit, includeActive);
      if (sessions.length === 0) {
        return { content: [{ type: 'text' as const, text: `No sessions found for ${projectPath || 'all projects'}` }] };
      }
      const lines = sessions.map((s) => formatSessionSummaryLines(s));
      return { content: [{ type: 'text' as const, text: `Recent sessions:\n${lines.join('\n\n')}` }] };
    } catch (err: any) {
      console.error('[MCP] memory_list_sessions error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Get full session details by ID ────────────────────────────────────

server.registerTool(
  'memory_get_session',
  {
    description: 'Fetch full details for a specific session ID (custom title, user prompt, prose & structured summary, notes, and observation counts).',
    inputSchema: {
      sessionId: z.string().describe('Session ID (e.g. from memory_search_index or memory_list_sessions)'),
    },
  },
  async ({ sessionId }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Session not found: ${sessionId}` }], isError: true };
      }
      const counts = db.getObservationCounts(sessionId);
      const notes = db.getNotesForSession(sessionId);
      const parts = [
        formatSessionSummaryLines(session),
        `Project: ${session.project_path}`,
        `Counts: notes=${counts.notes}, observations=${JSON.stringify(counts.observations)}`,
      ];
      if (session.summary) {
        parts.push(`Full Summary:\n${session.summary}`);
      }
      if (notes.length > 0) {
        parts.push(
          'Notes:\n' +
            notes
              .map((n) => `- [${n.note_type}] ${n.id}: ${[n.user_prompt, n.ai_response, n.annotation].filter(Boolean).join(' | ')}`)
              .join('\n')
        );
      }
      return { content: [{ type: 'text' as const, text: parts.join('\n\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_get_session error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Delete a session ──────────────────────────────────────────────────

server.registerTool(
  'memory_delete_session',
  {
    description: 'Permanently delete a session and all its observations and notes. Use with caution — this cannot be undone.',
    inputSchema: {
      sessionId: z.string().describe('The session ID to delete'),
    },
  },
  async ({ sessionId }) => {
    try {
      const session = db.getSession(sessionId);
      if (!session) {
        return { content: [{ type: 'text' as const, text: `Error: session not found: ${sessionId}` }], isError: true };
      }
      const deleted = db.deleteSession(sessionId);
      return {
        content: [{ type: 'text' as const, text: deleted ? `Session ${sessionId} permanently deleted.` : `Failed to delete session ${sessionId}.` }],
      };
    } catch (err: any) {
      console.error('[MCP] memory_delete_session error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Cleanup sessions ──────────────────────────────────────────────────

server.registerTool(
  'memory_cleanup_sessions',
  {
    description: 'Prune old completed sessions and auto-close stale active sessions. Useful for reclaiming space or resetting leftover open sessions.',
    inputSchema: {
      projectPath: z.string().describe('Project path to clean up'),
      olderThanDays: z.number().optional().default(30).describe('Delete completed sessions older than this many days (default: 30)'),
      closeStaleAfterHours: z.number().optional().default(24).describe('Auto-close active sessions idle longer than this many hours (default: 24)'),
    },
  },
  async ({ projectPath, olderThanDays, closeStaleAfterHours }) => {
    try {
      const staleClosed = db.closeStaleActiveSessions(projectPath, closeStaleAfterHours * 60 * 60 * 1000);
      const pruned = db.pruneSessions(projectPath, olderThanDays);
      return {
        content: [
          {
            type: 'text' as const,
            text: `Cleanup complete.\nStale active sessions closed: ${staleClosed}\nOld sessions pruned (older than ${olderThanDays} days): ${pruned}`,
          },
        ],
      };
    } catch (err: any) {
      console.error('[MCP] memory_cleanup_sessions error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Layered retrieval — stage 1 (index) ───────────────────────────────

server.registerTool(
  'memory_search_index',
  {
    description: 'Step 1 of 3: cheap index search across sessions/notes/observations. Returns id+type+title+snippet only — no full content. Drill down with memory_timeline(anchorId), memory_get_observations(ids), memory_get_notes(ids), or memory_get_session(sessionId).',
    inputSchema: {
      projectPath: z.string().optional().describe('Project path to scope the search, or omit/"all" to search everything'),
      query: z.string().describe('Search query (supports prefix* wildcards or "*" to browse recent)'),
      limit: z.number().optional().default(10).describe('Maximum number of index entries to return'),
    },
  },
  async ({ projectPath, query, limit }) => {
    try {
      const keywordResults = db.searchIndex(projectPath, query, limit);
      let results = keywordResults;

      const isWildcardBrowse = /^[\s*]+$/.test(query);
      const queryVector = isWildcardBrowse ? null : await gemini.embedText(query);
      if (queryVector) {
        const semanticResults = db
          .semanticSearch(projectPath, queryVector, limit)
          .filter((r) => r.score >= 0.3)
          .map((r) => ({ ...r, score: r.score * 2 }));
        results = db.mergeIndexEntries([keywordResults, semanticResults], limit);
      }

      if (results.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No matches found.' }] };
      }
      const lines = results.map((r) => `[${r.type}] ${r.id} — ${r.title}\n  ${r.snippet}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_search_index error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Important workflow — high-signal notes only ──────────────────────

server.registerTool(
  'memory_important',
  {
    description: 'Return only high-signal notes (decisions, bug fixes, security) for a project (or all projects), newest first — skips generic discoveries/changes. Use this instead of memory_search_index when you want the handful of things that actually mattered, not everything.',
    inputSchema: {
      projectPath: z.string().optional().describe('Absolute path to the project directory, or omit/"all" for all projects'),
      limit: z.number().optional().default(20).describe('Maximum number of notes to return'),
    },
  },
  async ({ projectPath, limit }) => {
    try {
      const notes = db.getImportantNotes(projectPath, limit);
      if (notes.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No high-signal notes found for this project.' }] };
      }
      const lines = notes.map((n) => {
        const detail = [n.ai_response, n.annotation ? `Note: ${n.annotation}` : ''].filter(Boolean).join(' — ');
        return `[${n.note_type}] ${n.id} (${n.session_id}) ${new Date(n.timestamp).toISOString()} — ${detail}`;
      });
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_important error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Layered retrieval — stage 2 (timeline) ────────────────────────────

server.registerTool(
  'memory_timeline',
  {
    description: 'Step 2 of 3: get the observations immediately before/after one observation id (from memory_search_index), in the order they happened.',
    inputSchema: {
      anchorId: z.string().describe('An observation id from a prior memory_search_index result'),
      depthBefore: z.number().optional().default(3).describe('How many observations before the anchor to include'),
      depthAfter: z.number().optional().default(3).describe('How many observations after the anchor to include'),
    },
  },
  async ({ anchorId, depthBefore, depthAfter }) => {
    try {
      const window = db.getTimeline(anchorId, depthBefore, depthAfter);
      if (window.length === 0) {
        return { content: [{ type: 'text' as const, text: `Observation not found: ${anchorId}` }], isError: true };
      }
      const lines = window.map((o) => {
        const summary = o.compressed_data || (o.function_result !== '{"status":"completed"}' ? o.function_result : '') || '';
        const argsHint = o.function_args ? ` args=${formatArgsPreview(o.function_args, 250)}` : '';
        return `${o.id} [${o.function_name}]${argsHint} ${summary}`.trim();
      });
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_timeline error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Layered retrieval — stage 3 (full content) ────────────────────────

server.registerTool(
  'memory_get_observations',
  {
    description: 'Step 3 of 3: fetch full details (args, result, and compressed summary) for specific observation ids from memory_search_index or memory_timeline.',
    inputSchema: {
      ids: z.array(z.string()).describe('Observation ids to fetch in full'),
    },
  },
  async ({ ids }) => {
    try {
      const results = db.getObservationsByIds(ids);
      if (results.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No observations found for the given ids.' }] };
      }
      const lines = results.map((o) => formatObservationDetail(o));
      return { content: [{ type: 'text' as const, text: lines.join('\n\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_get_observations error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Tool: Fetch full note details by IDs or sessionId ───────────────────────

server.registerTool(
  'memory_get_notes',
  {
    description: 'Fetch full note contents (prompt, AI response, annotation, type) for specific note IDs or for a session.',
    inputSchema: {
      ids: z.array(z.string()).optional().describe('Note IDs from memory_search_index'),
      sessionId: z.string().optional().describe('Session ID to fetch all notes from'),
    },
  },
  async ({ ids, sessionId }) => {
    try {
      if ((!ids || ids.length === 0) && !sessionId) {
        return { content: [{ type: 'text' as const, text: 'Error: provide ids or sessionId' }], isError: true };
      }
      const notes = ids && ids.length > 0 ? db.getNotesByIds(ids) : db.getNotesForSession(sessionId!);
      if (notes.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No notes found.' }] };
      }
      const lines = notes.map((n) => {
        const parts = [`${n.id} [${n.note_type}] (session ${n.session_id}, ${new Date(n.timestamp).toISOString()})`];
        if (n.user_prompt) parts.push(`Prompt: ${n.user_prompt}`);
        if (n.ai_response) parts.push(`Response: ${n.ai_response}`);
        if (n.annotation) parts.push(`Annotation: ${n.annotation}`);
        return parts.join('\n');
      });
      return { content: [{ type: 'text' as const, text: lines.join('\n\n') }] };
    } catch (err: any) {
      console.error('[MCP] memory_get_notes error:', err.message);
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true };
    }
  }
);

// ─── Start the server ────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[MCP] antigravity-memory server running on stdio');
}

main().catch((err) => {
  console.error('[MCP] Fatal error:', err);
  process.exit(1);
});
