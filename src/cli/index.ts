#!/usr/bin/env node
import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';
import dotenv from 'dotenv';

// Load optional global ~/.antigravity-mem/.env only (never CWD .env, which
// belongs to whichever project the user is currently working in).
const globalEnvPath = path.join(os.homedir(), '.antigravity-mem', '.env');
if (fs.existsSync(globalEnvPath)) {
  dotenv.config({ path: globalEnvPath });
}

const program = new Command();

program
  .name('antigravity-mem')
  .description('Persistent memory layer for Antigravity IDE / Gemini CLI')
  .version('0.2.0');

// ─── Init command (no DB needed) ─────────────────────────────────────────────

program
  .command('init')
  .description('Set up antigravity-mem for your IDE')
  .option('-y, --yes', 'Non-interactive mode: skip prompts, use defaults (all IDEs, no API key)')
  .action(async (opts) => {
    const { runInit } = await import('./init');
    await runInit({ yes: opts.yes });
  });

// ─── Hook command (called by Antigravity lifecycle hooks) ────────────────────

program
  .command('hook <event>')
  .description('Execute a lifecycle hook via local worker daemon')
  .action(async (event: string) => {
    const { runHook } = await import('./hook-runner');
    await runHook(event);
  });

// ─── Daemon command (starts persistent worker daemon) ────────────────────────

program
  .command('daemon')
  .description('Start the background memory daemon and web dashboard')
  .option('-p, --port <number>', 'port to listen on', '37788')
  .action(async (opts) => {
    const { MemoryDaemon } = await import('../worker/daemon');
    const daemon = new MemoryDaemon({ port: Number(opts.port) });
    await daemon.start();
  });

// ─── MCP server command (called by Antigravity IDE) ─────────────────────────

program
  .command('mcp-serve')
  .description('Start the MCP server (called by Antigravity IDE via MCP config)')
  .action(async () => {
    await import('../mcp/server');
  });

// ─── Verify command ─────────────────────────────────────────────────────────

program
  .command('verify')
  .description('Check that antigravity-mem is set up correctly')
  .action(async () => {
    const HOME = os.homedir();
    const pluginRoot = path.join(HOME, '.gemini', 'config', 'plugins', 'antigravity-memory');
    const pluginManifest = path.join(pluginRoot, 'plugin.json');
    const pluginMcpPath = path.join(pluginRoot, 'mcp_config.json');
    const pluginHooksPath = path.join(pluginRoot, 'hooks.json');
    const legacyConfigPath = path.join(HOME, '.gemini', 'antigravity', 'mcp_config.json');
    const ideConfigPath = path.join(HOME, '.gemini', 'antigravity-ide', 'mcp_config.json');
    const globalMcpPath = path.join(HOME, '.gemini', 'config', 'mcp_config.json');
    const dataDir = path.join(HOME, '.antigravity-mem');
    let ok = true;

    // Check 1: Antigravity plugin or standalone MCP config exists
    let configuredMcpPath: string | null = null;
    if (fs.existsSync(pluginManifest) && fs.existsSync(pluginMcpPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(pluginMcpPath, 'utf-8'));
        const srv = cfg?.mcpServers?.['memory'] || cfg?.mcpServers?.['antigravity-memory'];
        if (srv?.command && Array.isArray(srv?.args)) {
          console.log('  ✅ Antigravity plugin found at', pluginRoot);
          configuredMcpPath = pluginMcpPath;
        } else {
          console.log('  ❌ Plugin mcp_config.json missing memory server entry');
          ok = false;
        }
      } catch {
        console.log('  ❌ Plugin mcp_config.json is invalid JSON:', pluginMcpPath);
        ok = false;
      }
    } else {
      for (const candidate of [globalMcpPath, ideConfigPath, legacyConfigPath]) {
        if (!fs.existsSync(candidate)) continue;
        try {
          const cfg = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
          const srv = cfg?.mcpServers?.['antigravity-memory'];
          if (srv?.command && Array.isArray(srv?.args)) {
            console.log('  ✅ MCP config found at', candidate);
            configuredMcpPath = candidate;
            break;
          }
        } catch { /* keep checking */ }
      }
      if (!configuredMcpPath) {
        console.log('  ❌ Neither Antigravity plugin nor valid MCP config found. Run: antigravity-mem init');
        ok = false;
      }
    }

    // Check 1b: MCP App viewer HTML bundle built
    const mcpAppHtml = path.resolve(__dirname, '..', 'mcp-app', 'viewer.html');
    if (fs.existsSync(mcpAppHtml)) {
      console.log('  ✅ MCP App viewer bundle present:', mcpAppHtml);
    } else {
      console.log('  ❌ MCP App viewer bundle missing. Run: npm run build');
      ok = false;
    }

    // Check 2: Data directory
    if (fs.existsSync(dataDir)) {
      console.log('  ✅ Data directory exists:', dataDir);
    } else {
      console.log('  ⚠️  Data directory not found (will be created on first use):', dataDir);
    }

    // Check 3: Gemini API key
    const envKey = process.env.GEMINI_API_KEY;
    if (envKey) {
      console.log('  ✅ GEMINI_API_KEY set in environment');
    } else if (configuredMcpPath) {
      try {
        const config = JSON.parse(fs.readFileSync(configuredMcpPath, 'utf-8'));
        const key =
          config?.mcpServers?.['memory']?.env?.GEMINI_API_KEY ||
          config?.mcpServers?.['antigravity-memory']?.env?.GEMINI_API_KEY;
        if (key) {
          console.log('  ✅ GEMINI_API_KEY set in MCP config');
        } else if (process.env.MOCK_GEMINI === '1') {
          console.log('  ℹ️  MOCK_GEMINI=1 enabled — running in local mock mode');
        } else {
          console.log('  ℹ️  GEMINI_API_KEY not set (using local agy CLI fallback)');
        }
      } catch {
        console.log('  ⚠️  Could not read MCP config for GEMINI_API_KEY');
      }
    }

    // Check 4: Database connectivity
    try {
      const db = getDb();
      db.close();
      console.log('  ✅ Database is accessible');
    } catch {
      console.log('  ⚠️  Database not yet initialized (normal before first session)');
    }

    // Check 5: hooks.json has our lifecycle hooks, and the round trip is real
    const globalHooksPath = path.join(HOME, '.gemini', 'config', 'hooks.json');
    const activeHooksPath = fs.existsSync(pluginHooksPath) ? pluginHooksPath : globalHooksPath;
    const hookOk = await verifyHooksRoundTrip(activeHooksPath);
    if (!hookOk) ok = false;

    console.log('');
    if (ok) {
      console.log('  All checks passed! Antigravity plugin, hooks, and MCP App tools are ready.');
    } else {
      console.log('  Some checks failed. Run "antigravity-mem init" to fix.');
    }
  });

// ─── Stats command ──────────────────────────────────────────────────────────

program
  .command('stats')
  .description('Show memory usage statistics')
  .action(() => {
    try {
      const db = getDb();
      const stats = db.getStats();

      console.log('');
      console.log('  ╔══════════════════════════════════════╗');
      console.log('  ║     Antigravity Memory Stats         ║');
      console.log('  ╚══════════════════════════════════════╝');
      console.log('');
      console.log(`  Sessions:      ${stats.sessions}`);
      console.log(`  Notes:         ${stats.notes}`);
      console.log(`  Observations:  ${stats.observations}`);
      console.log(`  Tokens saved:  ${stats.tokensSaved.toLocaleString()}`);
      if (stats.originalTokens > 0) {
        console.log(`  Compression:   ${stats.averageCompressionPct}% reduction`);
      }
      if (stats.lastSessionAt) {
        const date = new Date(stats.lastSessionAt).toISOString().split('T')[0];
        console.log(`  Last session:  ${date}`);
      }
      console.log('');

      db.close();
    } catch (err: any) {
      console.log('  No data yet. Start using antigravity-mem to see stats.');
    }
  });

// ─── Commands that need DB ───────────────────────────────────────────────────
// Lazy-load DB to avoid crashing on `init` (user might not have DB yet)

function getDb() {
  const { MemoryDatabase } = require('../core/database');
  return new MemoryDatabase();
}

function getContext(db: any) {
  const { ContextManager } = require('../core/context-manager');
  return new ContextManager(db);
}

/**
 * Actually invokes the PreInvocation hook command exactly as written in
 * hooks.json — not just checking the file exists — then confirms the
 * response came from a live daemon by tailing hook.log (a fallback and a
 * real-empty-context response are byte-identical on stdout; the log is the
 * only place "daemon alive" is distinguishable from "daemon dead, silent
 * fallback fired").
 */
async function verifyHooksRoundTrip(hooksPath: string): Promise<boolean> {
  if (!fs.existsSync(hooksPath)) {
    console.log('  ❌ hooks.json not found:', hooksPath, '— Run: antigravity-mem init');
    return false;
  }

  let hooksConfig: Record<string, any>;
  try {
    hooksConfig = JSON.parse(fs.readFileSync(hooksPath, 'utf-8'));
  } catch {
    console.log('  ❌ hooks.json is invalid JSON:', hooksPath);
    return false;
  }

  let hookCommand: string | undefined;
  if (hooksConfig['antigravity-memory']?.PreInvocation) {
    hookCommand = hooksConfig['antigravity-memory'].PreInvocation[0]?.command;
  } else {
    const group = (hooksConfig.PreInvocation || []).find((g: any) => Array.isArray(g.hooks));
    hookCommand = group?.hooks?.find((h: any) => h.name === 'antigravity-memory')?.command;
  }

  if (!hookCommand) {
    console.log('  ❌ No antigravity-memory PreInvocation hook in hooks.json — Run: antigravity-mem init');
    return false;
  }
  console.log('  ✅ Lifecycle hooks installed in', hooksPath);

  const logPath = path.join(os.homedir(), '.antigravity-mem', 'hook.log');
  const linesBefore = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf-8').trim().split('\n').length : 0;

  const { exec } = require('child_process');
  const payload = JSON.stringify({ conversationId: `verify_${Date.now()}`, workspacePaths: [process.cwd()] });

  const stdout: string = await new Promise((resolve) => {
    const child = exec(hookCommand, { cwd: path.dirname(hooksPath), timeout: 8000 }, (err: any, out: string) => {
      resolve(out || '');
    });
    child.stdin?.write(payload);
    child.stdin?.end();
  });

  let validJson = false;
  try { JSON.parse(stdout); validJson = true; } catch { /* not JSON */ }
  if (!validJson) {
    console.log('  ❌ Hook command ran but returned non-JSON output — check it resolves correctly (PATH/quoting)');
    return false;
  }

  const linesAfter = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf-8').trim().split('\n') : [];
  const newLines = linesAfter.slice(linesBefore);
  const daemonOk = newLines.some((l) => l.includes('daemon_ok'));
  const fellBack = newLines.some((l) => l.includes('fallback'));

  if (daemonOk) {
    console.log('  ✅ Hook round trip confirmed live: daemon responded (see hook.log)');
    return true;
  }
  if (fellBack) {
    console.log('  ⚠️  Hook command resolved and ran, but the daemon was unreachable — fell back to a safe empty response');
    console.log(`     Check: ${logPath}`);
    return false;
  }
  console.log('  ❌ Hook command produced no new hook.log entry — command likely failed to execute at all');
  console.log(`     Command: ${hookCommand}`);
  return false;
}

program
  .command('start')
  .requiredOption('-p, --project <path>', 'project path')
  .option('-u, --user-prompt <prompt>', 'initial user prompt')
  .action((opts) => {
    const db = getDb();
    const session = db.createSession(opts.project, opts.userPrompt);
    console.log(JSON.stringify(session, null, 2));
  });

program
  .command('record-call')
  .requiredOption('-s, --session <id>', 'session id')
  .requiredOption('-n, --name <function>', 'function name')
  .option('-a, --args <json>', 'function args JSON')
  .action((opts) => {
    const db = getDb();
    const args = opts.args ? JSON.parse(opts.args) : undefined;
    const obs = db.saveObservation(opts.session, opts.name, args);
    console.log(JSON.stringify(obs, null, 2));
  });

program
  .command('record-result')
  .requiredOption('-o, --observation <id>', 'observation id')
  .requiredOption('-r, --result <json>', 'result JSON')
  .action((opts) => {
    const db = getDb();
    const result = JSON.parse(opts.result);
    db.updateObservationResult(opts.observation, result);
    console.log('ok');
  });

program
  .command('compress')
  .requiredOption('-o, --observation <id>', 'observation id')
  .action(async (opts) => {
    const db = getDb();
    const obs = db.getObservation(opts.observation);
    if (!obs) throw new Error('observation not found');
    const { GeminiClient } = require('../gemini/client');
    const gemini = new GeminiClient();
    const compressed = await gemini.compressObservation({
      functionName: obs.function_name,
      functionArgs: obs.function_args,
      functionResult: obs.function_result
    });

    const originalTokens = estimateTokens(`${obs.function_args || ''}${obs.function_result || ''}`);
    const compressedTokens = estimateTokens(compressed);
    db.markObservationCompressed(obs.id, compressed, originalTokens, compressedTokens);
    console.log(compressed);
  });

program
  .command('context')
  .requiredOption('-p, --project <path>', 'project path')
  .option('-q, --prompt <prompt>', 'current prompt')
  .action((opts) => {
    const db = getDb();
    const context = getContext(db);
    const ctx = context.buildContext({ projectPath: opts.project, currentPrompt: opts.prompt });
    console.log(ctx);
  });

program
  .command('summarize')
  .requiredOption('-s, --session <id>', 'session id')
  .action(async (opts) => {
    const db = getDb();
    const { GeminiClient } = require('../gemini/client');
    const { SessionSummarizer } = require('../gemini/summarizer');
    const gemini = new GeminiClient();
    const summarizer = new SessionSummarizer(db, gemini);
    const summary = await summarizer.summarize(opts.session);
    console.log(summary);
  });

program.parse();

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
