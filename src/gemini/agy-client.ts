/**
 * AgyClient — wraps the local `agy` CLI via stream-json mode.
 * Used as a real-AI fallback when GEMINI_API_KEY is not set.
 *
 * Format confirmed: NDJSON line { event: "user", message: { content: string } }
 * Response: NDJSON lines, result event contains { result: { status, response } }
 */
import { spawn, execFile, execSync } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';

const execFileAsync = promisify(execFile);

const AGY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
let cachedAutoAgyModel: string | null | undefined;

function findAgy(): string | null {
  const candidates = [
    process.env.ANTIGRAVITY_AGENTAPI_EXE,
    path.join(os.homedir(), '.gemini', 'bin', 'agy.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe')
  ].filter((p): p is string => !!p);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  const whichCmd = process.platform === 'win32' ? 'where agy' : 'which agy';
  try {
    const which = execSync(whichCmd, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, windowsHide: true });
    const p = which.toString().trim().split(/\r?\n/)[0].trim();
    if (p && fs.existsSync(p)) return p;
  } catch { }
  return null;
}

/**
 * Selects the newest Gemini model exposed by `agy models`, preferring fast
 * summarization tiers (flash-medium > flash-low > low > medium) on the
 * highest available version. Returns null if discovery fails so callers can
 * omit `--model` and let `agy` fall back to its own configured default.
 */
export function selectNewestGeminiModel(modelsOutput: string): string | null {
  const candidates: Array<{ id: string; version: number; tierRank: number }> = [];
  for (const line of modelsOutput.split(/\r?\n/)) {
    const id = line.trim().split(/\s+/)[0]?.toLowerCase();
    if (!id || !id.startsWith('gemini-')) continue;
    const verMatch = id.match(/^gemini-(\d+(?:\.\d+)?)/);
    if (!verMatch) continue;
    const version = parseFloat(verMatch[1]);
    let tierRank = 1;
    if (id.includes('flash') && id.includes('medium')) tierRank = 6;
    else if (id.includes('flash') && id.includes('low')) tierRank = 5;
    else if (id.includes('flash')) tierRank = 4;
    else if (id.endsWith('-low')) tierRank = 3;
    else if (id.endsWith('-medium')) tierRank = 2;
    candidates.push({ id, version, tierRank });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.version - a.version) || (b.tierRank - a.tierRank));
  return candidates[0].id;
}

export function resolveAgyModel(): string | null {
  const explicit = (process.env.AGY_MODEL || process.env.GEMINI_MODEL || '').trim();
  if (explicit && explicit.toLowerCase() !== 'auto') {
    return explicit;
  }
  return cachedAutoAgyModel ?? null;
}

export async function resolveAgyModelAsync(): Promise<string | null> {
  const explicit = (process.env.AGY_MODEL || process.env.GEMINI_MODEL || '').trim();
  if (explicit && explicit.toLowerCase() !== 'auto') {
    return explicit;
  }
  if (cachedAutoAgyModel !== undefined) return cachedAutoAgyModel;

  const agyPath = findAgy();
  if (!agyPath) {
    cachedAutoAgyModel = null;
    return null;
  }
  try {
    const { stdout } = await execFileAsync(agyPath, ['models'], {
      timeout: 5000,
      windowsHide: true,
      env: { ...process.env, ANTIGRAVITY_MEM_SKIP_HOOKS: '1' }
    });
    cachedAutoAgyModel = selectNewestGeminiModel(stdout.toString());
  } catch {
    cachedAutoAgyModel = null;
  }
  return cachedAutoAgyModel;
}

export async function callAgy(prompt: string, timeoutMs = AGY_TIMEOUT_MS): Promise<string> {
  const agyPath = findAgy();
  if (!agyPath) throw new Error('agy CLI not found');

  const model = await resolveAgyModelAsync();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`agy timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);

    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
    if (model) {
      args.push('--model', model);
    }
    args.push('--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`, '--disable-slash-commands', '--dangerously-skip-permissions');
    if (process.env.AGY_EFFORT) {
      args.push('--effort', process.env.AGY_EFFORT);
    }
    console.error('[Agy] spawning', { model: model || 'agy-default', args, promptChars: prompt.length, promptPreview: prompt.slice(0, 300) });
    const child = spawn(agyPath, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // Run in temp dir so agy doesn't ingest workspace AGENTS.md / run repo tools,
      // and disable antigravity-memory hooks to prevent recursive sessions.
      cwd: os.tmpdir(),
      env: { ...process.env, ANTIGRAVITY_MEM_SKIP_HOOKS: '1' }
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });

    child.on('close', (code: number) => {
      clearTimeout(timer);
      // Parse NDJSON lines for result event
      let response = '';
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.event === 'result' && obj.result?.response) {
            response = obj.result.response.trim();
            break;
          }
        } catch { }
      }
      console.error('[Agy] closed', { model: model || 'agy-default', exitCode: code, responseChars: response.length, responsePreview: response.slice(0, 300), stderrPreview: stderr.slice(0, 500) });
      if (response) {
        resolve(response);
      } else {
        reject(new Error(`agy returned no response (exit code ${code}): ${stderr.slice(0, 500)}`));
      }
    });

    child.on('error', (err: Error) => {
      clearTimeout(timer);
      reject(new Error(`agy spawn failed: ${err.message}`));
    });

    // Send prompt as NDJSON
    const msg = JSON.stringify({ event: 'user', message: { content: prompt } });
    child.stdin.write(msg + '\n');
    child.stdin.end();
  });
}

export function agyAvailable(): boolean {
  return findAgy() !== null;
}
