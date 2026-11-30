#!/usr/bin/env node

/**
 * antigravity-mem init
 *
 * One-command onboarding for end users.
 * Detects installed IDEs and writes MCP configs for each selected one.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import { execSync } from 'child_process';

const HOME = os.homedir();
const DATA_DIR = path.join(HOME, '.antigravity-mem');
const DB_PATH = path.join(DATA_DIR, 'memory.db');
const GEMINI_CONFIG_ROOT = path.join(HOME, '.gemini', 'config');
const PLUGIN_ROOT = path.join(GEMINI_CONFIG_ROOT, 'plugins', 'antigravity-memory');
const SKILLS_ROOT = path.join(GEMINI_CONFIG_ROOT, 'skills');
const RULES_ROOT = path.join(GEMINI_CONFIG_ROOT, 'rules');

// ─── Supported IDEs ───────────────────────────────────────────────────────────

interface IdeTarget {
  key: string;
  name: string;
  configPath: string;
  /** When true, merge mcpServers into the existing JSON instead of overwriting. */
  merge: boolean;
}

const SUPPORTED_IDES: IdeTarget[] = [
  {
    key: 'antigravity-ide',
    name: 'Antigravity IDE',
    configPath: path.join(HOME, '.gemini', 'antigravity-ide', 'mcp_config.json'),
    merge: true,
  },
  {
    key: 'antigravity',
    name: 'Antigravity Legacy / Gemini CLI',
    configPath: path.join(HOME, '.gemini', 'antigravity', 'mcp_config.json'),
    merge: true,
  },
  {
    key: 'claude',
    name: 'Claude Code',
    configPath: path.join(HOME, '.claude', 'claude.json'),
    merge: true,
  },
  {
    key: 'cursor',
    name: 'Cursor',
    configPath: path.join(HOME, '.cursor', 'mcp.json'),
    merge: true,
  },
  {
    key: 'windsurf',
    name: 'Windsurf',
    configPath: path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json'),
    merge: true,
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function log(msg: string) { console.log(`  ${msg}`); }
function success(msg: string) { console.log(`  ✅ ${msg}`); }
function info(msg: string) { console.log(`  ℹ️  ${msg}`); }
function warn(msg: string) { console.log(`  ⚠️  ${msg}`); }

function writeIdeConfig(ide: IdeTarget, serverEntry: object): void {
  const dir = path.dirname(ide.configPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  let config: any = {};
  if (ide.merge && fs.existsSync(ide.configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(ide.configPath, 'utf-8'));
    } catch {
      // Corrupt file — start fresh for our key only
    }
  }

  config.mcpServers = config.mcpServers ?? {};
  config.mcpServers['antigravity-memory'] = serverEntry;

  fs.writeFileSync(ide.configPath, JSON.stringify(config, null, 2) + '\n');
  // Best-effort: restrict to owner-only, since this file holds a plaintext API key.
  // No-op on Windows (no POSIX mode bits), harmless either way.
  try { fs.chmodSync(ide.configPath, 0o600); } catch { /* platform doesn't support it */ }
}

/**
 * Absolute path to the compiled CLI entry, regardless of whether init.ts is
 * running as compiled dist/cli/init.js or via ts-node from src/cli/init.ts —
 * both are two directories below the package root.
 */
function resolveHookCommand(event: string): string {
  const pkgRoot = path.resolve(__dirname, '..', '..');
  const compiledRunner = path.join(pkgRoot, 'dist', 'cli', 'hook-runner.js');
  if (fs.existsSync(compiledRunner)) {
    const nodeExec = process.execPath.replace(/\\/g, '/');
    return `"${nodeExec}" "${compiledRunner.replace(/\\/g, '/')}" ${event}`;
  }
  const compiledCli = path.join(pkgRoot, 'dist', 'cli', 'index.js');
  const cliEntry = (fs.existsSync(compiledCli) ? compiledCli : path.resolve(__dirname, 'index.js')).replace(/\\/g, '/');
  const nodeExec = process.execPath.replace(/\\/g, '/');
  return `"${nodeExec}" "${cliEntry}" hook ${event}`;
}

export function writeHooksConfig(hooksPath: string): void {
  const dir = path.dirname(hooksPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  let config: Record<string, any> = {};
  if (fs.existsSync(hooksPath)) {
    try {
      config = JSON.parse(fs.readFileSync(hooksPath, 'utf-8'));
    } catch {
      config = {};
    }
  }

  // Antigravity hook format: top-level keys are hook names (e.g. "antigravity-memory")
  // Clean up legacy flat events if they exist at top-level
  if (Array.isArray(config.PreInvocation) || Array.isArray(config.PreToolUse)) {
    const legacyEvents = ['PreInvocation', 'PreToolUse', 'PostToolUse', 'PostInvocation', 'Stop'] as const;
    for (const ev of legacyEvents) {
      if (Array.isArray(config[ev])) {
        for (const item of config[ev]) {
          const hooksList = Array.isArray(item.hooks) ? item.hooks : [item];
          for (const h of hooksList) {
            if (h.name && h.name !== 'antigravity-memory') {
              if (!config[h.name]) config[h.name] = {};
              const timeoutSec = typeof h.timeout === 'number' && h.timeout > 60 ? Math.round(h.timeout / 1000) : (h.timeout || 10);
              if (ev === 'PreToolUse' || ev === 'PostToolUse') {
                if (!config[h.name][ev]) config[h.name][ev] = [];
                config[h.name][ev].push({
                  matcher: item.matcher || '*',
                  hooks: [{ type: h.type || 'command', command: h.command, timeout: timeoutSec }]
                });
              } else {
                if (!config[h.name][ev]) config[h.name][ev] = [];
                config[h.name][ev].push({
                  type: h.type || 'command',
                  command: h.command,
                  timeout: timeoutSec
                });
              }
            }
          }
        }
        delete config[ev];
      }
    }
  }

  config['antigravity-memory'] = {
    SessionStart: [
      {
        type: 'command',
        command: resolveHookCommand('SessionStart'),
        timeout: 10
      }
    ],
    PreInvocation: [
      {
        type: 'command',
        command: resolveHookCommand('PreInvocation'),
        timeout: 10
      }
    ],
    PreToolUse: [
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command: resolveHookCommand('PreToolUse'),
            timeout: 5
          }
        ]
      }
    ],
    PostToolUse: [
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command: resolveHookCommand('PostToolUse'),
            timeout: 5
          }
        ]
      }
    ],
    PostInvocation: [
      {
        type: 'command',
        command: resolveHookCommand('PostInvocation'),
        timeout: 5
      }
    ],
    Stop: [
      {
        type: 'command',
        command: resolveHookCommand('Stop'),
        timeout: 15
      }
    ],
    SessionEnd: [
      {
        type: 'command',
        command: resolveHookCommand('SessionEnd'),
        timeout: 20
      }
    ],
    Notification: [
      {
        matcher: 'compact',
        hooks: [
          {
            type: 'command',
            command: resolveHookCommand('Compact'),
            timeout: 10
          }
        ]
      }
    ]
  };

  fs.writeFileSync(hooksPath, JSON.stringify(config, null, 2) + '\n');
}

/**
 * Resolves a reliable node + compiled dist/mcp/server.js invocation so GUI apps
 * on Windows never fail on bare `.cmd` shims or missing PATH entries.
 */
function resolveMcpCommand(): { command: string; args: string[] } {
  const pkgRoot = path.resolve(__dirname, '..', '..');
  const compiledServer = path.join(pkgRoot, 'dist', 'mcp', 'server.js');
  if (fs.existsSync(compiledServer)) {
    return {
      command: process.execPath.replace(/\\/g, '/'),
      args: [compiledServer.replace(/\\/g, '/')],
    };
  }
  try {
    execSync('antigravity-mem --version', { stdio: 'ignore' });
    return { command: 'antigravity-mem', args: ['mcp-serve'] };
  } catch {
    return { command: 'npx', args: ['-y', 'antigravity-memory', 'mcp-serve'] };
  }
}

/**
 * Installs the complete Antigravity plugin under ~/.gemini/config/plugins/antigravity-memory/
 * (plugin.json, assets/logo.svg, mcp_config.json, hooks.json, rules/AGENTS.md, skills/).
 * Also removes legacy loose duplicates from ~/.gemini/config/ so hooks/skills/rules/MCP
 * are never loaded twice.
 */
function installAntigravityPlugin(serverEntry: object): void {
  const pkgRoot = path.resolve(__dirname, '..', '..');
  fs.mkdirSync(PLUGIN_ROOT, { recursive: true });

  // 1. plugin.json
  const srcManifest = path.join(pkgRoot, 'plugin.json');
  const destManifest = path.join(PLUGIN_ROOT, 'plugin.json');
  if (fs.existsSync(srcManifest)) {
    fs.copyFileSync(srcManifest, destManifest);
  } else {
    fs.writeFileSync(
      destManifest,
      JSON.stringify(
        {
          name: 'antigravity-memory',
          displayName: 'Antigravity Memory',
          description: 'Persistent cross-session memory, layered FTS5 retrieval, and interactive Memory Viewer for Antigravity.',
          logo: 'assets/logo.svg',
        },
        null,
        2
      ) + '\n'
    );
  }

  // 2. assets/logo.svg
  const srcLogo = path.join(pkgRoot, 'assets', 'logo.svg');
  if (fs.existsSync(srcLogo)) {
    const destAssetsDir = path.join(PLUGIN_ROOT, 'assets');
    fs.mkdirSync(destAssetsDir, { recursive: true });
    fs.copyFileSync(srcLogo, path.join(destAssetsDir, 'logo.svg'));
  }

  // 3. mcp_config.json (namespaced by Antigravity as antigravity-memory_memory)
  const pluginMcpPath = path.join(PLUGIN_ROOT, 'mcp_config.json');
  fs.writeFileSync(
    pluginMcpPath,
    JSON.stringify({ mcpServers: { memory: serverEntry } }, null, 2) + '\n'
  );
  try { fs.chmodSync(pluginMcpPath, 0o600); } catch { /* noop on Windows */ }

  // 4. hooks.json (at plugin root per Antigravity plugin spec)
  writeHooksConfig(path.join(PLUGIN_ROOT, 'hooks.json'));

  // 5. rules/AGENTS.md (plain markdown without frontmatter per plugin spec)
  const srcPluginRule = path.join(pkgRoot, 'rules', 'AGENTS.md');
  const srcFallbackRule = path.join(pkgRoot, 'rules', 'antigravity-memory.md');
  const destRulesDir = path.join(PLUGIN_ROOT, 'rules');
  fs.mkdirSync(destRulesDir, { recursive: true });
  if (fs.existsSync(srcPluginRule)) {
    fs.copyFileSync(srcPluginRule, path.join(destRulesDir, 'AGENTS.md'));
  } else if (fs.existsSync(srcFallbackRule)) {
    const raw = fs.readFileSync(srcFallbackRule, 'utf-8').replace(/^---[\s\S]*?---\s*/, '');
    fs.writeFileSync(path.join(destRulesDir, 'AGENTS.md'), raw);
  }

  // 6. skills/<name>/SKILL.md
  const bundledSkillsDir = path.join(pkgRoot, 'skills');
  if (fs.existsSync(bundledSkillsDir)) {
    for (const skillName of fs.readdirSync(bundledSkillsDir)) {
      const srcFile = path.join(bundledSkillsDir, skillName, 'SKILL.md');
      if (!fs.existsSync(srcFile)) continue;
      const destSkillDir = path.join(PLUGIN_ROOT, 'skills', skillName);
      fs.mkdirSync(destSkillDir, { recursive: true });
      fs.copyFileSync(srcFile, path.join(destSkillDir, 'SKILL.md'));
    }
  }

  // 7. Clean up loose global customizations so Antigravity doesn't run hooks/skills/MCP twice
  const globalHooksPath = path.join(GEMINI_CONFIG_ROOT, 'hooks.json');
  if (fs.existsSync(globalHooksPath)) {
    try {
      const hooksCfg = JSON.parse(fs.readFileSync(globalHooksPath, 'utf-8'));
      if (hooksCfg && typeof hooksCfg === 'object' && 'antigravity-memory' in hooksCfg) {
        delete hooksCfg['antigravity-memory'];
        fs.writeFileSync(globalHooksPath, JSON.stringify(hooksCfg, null, 2) + '\n');
      }
    } catch { /* leave untouched if unreadable */ }
  }

  const globalMcpPath = path.join(GEMINI_CONFIG_ROOT, 'mcp_config.json');
  if (fs.existsSync(globalMcpPath)) {
    try {
      const raw = fs.readFileSync(globalMcpPath, 'utf-8').trim();
      const mcpCfg = raw ? JSON.parse(raw) : { mcpServers: {} };
      if (mcpCfg?.mcpServers && 'antigravity-memory' in mcpCfg.mcpServers) {
        delete mcpCfg.mcpServers['antigravity-memory'];
      }
      if (!raw || (mcpCfg?.mcpServers && Object.keys(mcpCfg.mcpServers).length === 0 && raw === '')) {
        fs.writeFileSync(globalMcpPath, JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
      } else {
        fs.writeFileSync(globalMcpPath, JSON.stringify(mcpCfg, null, 2) + '\n');
      }
    } catch {
      // Repair corrupt/empty global mcp_config.json to valid JSON
      fs.writeFileSync(globalMcpPath, JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
    }
  }

  const looseRule = path.join(RULES_ROOT, 'antigravity-memory.md');
  if (fs.existsSync(looseRule)) {
    try { fs.unlinkSync(looseRule); } catch { /* ignore */ }
  }
  const looseSkillDir = path.join(SKILLS_ROOT, 'mem-search');
  if (fs.existsSync(looseSkillDir)) {
    try { fs.rmSync(looseSkillDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

// ─── Main Init Flow ───────────────────────────────────────────────────────────

export async function runInit(opts: { yes?: boolean } = {}) {
  const nonInteractive = !!opts.yes;

  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║     🚀 Antigravity Memory — Setup Wizard     ║');
  console.log('  ╠══════════════════════════════════════════════╣');
  console.log('  ║  Persistent memory for your AI coding tools  ║');
  console.log('  ║  Never lose context across sessions again!   ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');

  // ─── Step 1: Gemini API key ─────────────────────────────────────────────────

  log('Step 1/3: Gemini API Key');
  log('────────────────────────');

  // Try to find an existing key from any already-configured IDE or environment
  let existingApiKey = process.env.GEMINI_API_KEY || '';
  if (!existingApiKey) {
    for (const ide of SUPPORTED_IDES) {
      if (fs.existsSync(ide.configPath)) {
        try {
          const c = JSON.parse(fs.readFileSync(ide.configPath, 'utf-8'));
          const k = c?.mcpServers?.['antigravity-memory']?.env?.GEMINI_API_KEY;
          if (k) { existingApiKey = k; break; }
        } catch { /* ignore */ }
      }
    }
  }

  let apiKey = '';
  if (nonInteractive) {
    apiKey = existingApiKey;
    if (apiKey) {
      success('Using existing API key');
    } else {
      info('No API key found — will use local agy CLI fallback');
    }
  } else {
    log('You need a Gemini API key for memory compression & summarization.');
    log('Get one free at: https://aistudio.google.com/apikey');
    log('');

    if (existingApiKey) {
      const masked = existingApiKey.slice(0, 8) + '...' + existingApiKey.slice(-4);
      const useExisting = await ask(`  Use existing key (${masked})? (Y/n): `);
      if (useExisting.toLowerCase() !== 'n') {
        apiKey = existingApiKey;
      }
    }

    if (!apiKey) {
      apiKey = await ask('  Enter your Gemini API key (or press Enter to skip): ');
      if (apiKey && !apiKey.startsWith('AIza')) {
        warn('That doesn\'t look like a valid Gemini API key (should start with "AIza").');
        const proceed = await ask('  Continue anyway? (y/N): ');
        if (proceed.toLowerCase() !== 'y') process.exit(1);
      }
    }
  }
  if (apiKey) {
    success('API key configured');
  } else {
    info('No API key — using local agy CLI fallback for summarization');
  }

  // ─── Step 2: Database directory ─────────────────────────────────────────────

  log('');
  log('Step 2/3: Database Setup');
  log('────────────────────────');

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    success(`Created data directory: ${DATA_DIR}`);
  } else {
    info(`Data directory already exists: ${DATA_DIR}`);
  }

  // ─── Step 3: IDE selection ───────────────────────────────────────────────────

  let selectedIdes: IdeTarget[];
  if (nonInteractive) {
    selectedIdes = SUPPORTED_IDES;
    info('Configuring all supported IDEs (default)');
  } else {
    log('');
    log('Step 3/3: IDE Configuration');
    log('───────────────────────────');
    log('Which IDEs should receive the MCP config?');
    log('');

    SUPPORTED_IDES.forEach((ide, i) => {
      const exists = fs.existsSync(ide.configPath);
      const already = exists ? ' (config exists)' : '';
      log(`  ${i + 1}. ${ide.name}${already}`);
      log(`     ${ide.configPath}`);
    });

    log('');
    const raw = await ask('  Enter numbers separated by commas, or "all" [default: all]: ');
    const input = raw.trim().toLowerCase();

    if (!input || input === 'all') {
      selectedIdes = SUPPORTED_IDES;
    } else {
      const indices = input
        .split(',')
        .map((s) => parseInt(s.trim(), 10) - 1)
        .filter((i) => i >= 0 && i < SUPPORTED_IDES.length);

      if (indices.length === 0) {
        warn('No valid selection. Exiting.');
        process.exit(1);
      }
      selectedIdes = indices.map((i) => SUPPORTED_IDES[i]);
    }
  }

  const { command, args } = resolveMcpCommand();
  const env: Record<string, string> = {
    ANTIGRAVITY_MEM_DB: DB_PATH,
  };
  // Never inject an empty GEMINI_API_KEY: "" — doing so overwrites a valid
  // OS-level GEMINI_API_KEY when the MCP host launches the server.
  if (apiKey) {
    env.GEMINI_API_KEY = apiKey;
  }

  const serverEntry = {
    command,
    args,
    env,
  };

  log('');
  for (const ide of selectedIdes) {
    try {
      writeIdeConfig(ide, serverEntry);
      success(`${ide.name} — config written to ${ide.configPath}`);
    } catch (err: any) {
      warn(`${ide.name} — failed to write config: ${err.message}`);
    }
  }

  // ─── Antigravity Plugin (MCP + MCP App + Hooks + Rules + Skills) ─────────
  try {
    installAntigravityPlugin(serverEntry);
    success(`Antigravity plugin installed at ${PLUGIN_ROOT}`);
  } catch (err: any) {
    warn(`Failed to install Antigravity plugin: ${err.message}`);
  }

  // ─── Done ───────────────────────────────────────────────────────────────────

  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║          ✅ Setup Complete!                  ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
  log('What happens now:');
  log('');
  log('  1. Run: antigravity-mem verify  (checks setup)');
  log('  2. Restart your IDE(s)');
  log('  3. Start coding — memory tools are auto-available');
  log('  4. Your AI assistant can now call:');
  log('     • memory_get_or_start_session — begin/resume tracking a task');
  log('     • memory_save_note           — capture prompt/response pairs');
  log('     • memory_observe             — record code changes');
  log('     • memory_end_session         — summarize & compress');
  log('     • memory_get_context         — load past session knowledge');
  log('     • memory_list_sessions       — browse session history');
  log('     • memory_cleanup_sessions    — prune stale/old sessions');
  log('     • memory_delete_session      — remove a specific session');
  log('');
  log(`  Memory database: ${DB_PATH}`);
  console.log('');
  log('🧠 Never lose coding context again!');
  console.log('');
}

if (require.main === module) {
  runInit().catch((err) => {
    console.error('Init failed:', err.message);
    process.exit(1);
  });
}
