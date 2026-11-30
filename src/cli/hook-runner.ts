
import path from 'path';
import os from 'os';
import fs from 'fs';
import { spawn } from 'child_process';

const PORT = Number(process.env.ANTIGRAVITY_MEM_PORT || process.env.PORT || 37788);
const LOG_PATH = path.join(os.homedir(), '.antigravity-mem', 'hook.log');

/**
 * Fallback output and a real (empty) daemon response can be byte-identical
 * on stdout (e.g. both PreInvocation paths emit {"injectSteps":[]}), so stdout
 * alone can never prove the daemon is alive vs dead. This log is the only
 * place that distinction is observable — a smoke test tails it, it is not
 * part of the hook contract and Antigravity never reads it.
 */
let logDirEnsured = false;
function logOutcome(event: string, outcome: 'daemon_ok' | 'fallback'): void {
  try {
    if (!logDirEnsured) {
      const dir = path.dirname(LOG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      logDirEnsured = true;
    }
    void fs.promises.appendFile(LOG_PATH, `${new Date().toISOString()} ${event} ${outcome}\n`).catch(() => {});
  } catch {
    /* logging must never break the hook */
  }
}

export async function runHook(event: string) {
  if (process.env.ANTIGRAVITY_MEM_SKIP_HOOKS === '1') {
    outputSafeFallback(event);
    return;
  }

  // 1. Read stdin
  let inputData = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    inputData += chunk;
  }

  let payload: any = {};
  if (inputData.trim()) {
    try {
      payload = JSON.parse(inputData);
    } catch {
      payload = { raw: inputData };
    }
  }

  // 2. Dispatch to daemon with automatic start on ECONNREFUSED
  try {
    let response = await sendToDaemon(event, payload);
    process.stdout.write(JSON.stringify(response) + '\n');
    logOutcome(event, 'daemon_ok');
  } catch (err: any) {
    if (err.code === 'ECONNREFUSED' || err.message?.includes('ECONNREFUSED')) {
      // Auto-spawn daemon detached, then poll for the socket instead of a
      // single fixed wait — cold Node start + better-sqlite3 native load +
      // schema init is not guaranteed to finish inside one fixed window.
      await spawnDaemonDetached();
      const connected = await pollForDaemon(3000, 200);
      if (connected) {
        try {
          const retryResponse = await sendToDaemon(event, payload);
          process.stdout.write(JSON.stringify(retryResponse) + '\n');
          logOutcome(event, 'daemon_ok');
          return;
        } catch { /* fall through to fallback below */ }
      }
    }
    outputSafeFallback(event);
    logOutcome(event, 'fallback');
  }
}

async function pollForDaemon(totalMs: number, maxIntervalMs: number): Promise<boolean> {
  const deadline = Date.now() + totalMs;
  let delayMs = 50;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(delayMs) });
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, delayMs));
    delayMs = Math.min(maxIntervalMs, delayMs * 2);
  }
  return false;
}

async function sendToDaemon(event: string, payload: any): Promise<any> {
  const res = await fetch(`http://127.0.0.1:${PORT}/hook/${encodeURIComponent(event)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000)
  });
  return res.json().catch(() => ({}));
}

const DAEMON_LOG_PATH = path.join(os.homedir(), '.antigravity-mem', 'daemon.log');

function spawnDaemonDetached(): Promise<void> {
  return new Promise((resolve) => {
    const daemonScript = path.resolve(__dirname, '../worker/daemon.js');
    const logDir = path.dirname(DAEMON_LOG_PATH);
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });

    // ponytail: on Windows, IDE/terminal processes usually run inside a job
    // object with kill-on-close. `detached: true` + `unref()` does not escape
    // that job, so the daemon dies the moment the IDE window closes even with
    // no active session. schtasks launches via the Task Scheduler service,
    // which sits outside any job object, so the daemon actually survives.
    if (process.platform === 'win32') {
      const taskName = `AntigravityMemDaemon_${process.pid}_${Date.now()}`;
      const cmd = `cmd /c "set ANTIGRAVITY_MEM_PORT=${PORT}&& \"${process.execPath}\" \"${daemonScript}\" >> \"${DAEMON_LOG_PATH}\" 2>&1"`;
      spawn('schtasks', ['/create', '/tn', taskName, '/tr', cmd, '/sc', 'once', '/st', '00:00', '/f'], { stdio: 'ignore', windowsHide: true })
        .on('close', () => {
          spawn('schtasks', ['/run', '/tn', taskName], { stdio: 'ignore', windowsHide: true })
            .on('close', () => {
              spawn('schtasks', ['/delete', '/tn', taskName, '/f'], { stdio: 'ignore', windowsHide: true });
              resolve();
            });
        });
      return;
    }

    const logFd = fs.openSync(DAEMON_LOG_PATH, 'a');
    const child = spawn(process.execPath, [daemonScript], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        ANTIGRAVITY_MEM_PORT: String(PORT)
      }
    });
    fs.closeSync(logFd);
    child.unref();
    resolve();
  });
}

function outputSafeFallback(event: string) {
  const fallbacks: Record<string, object> = {
    SessionStart: { injectSteps: [] },
    PreInvocation: { injectSteps: [] },
    PreToolUse: { decision: 'allow' },
    PostInvocation: { injectSteps: [] },
    Stop: { decision: 'allow' },
    SessionEnd: { ok: true },
    Compact: { injectSteps: [] },
    Notification: { injectSteps: [] },
  };
  process.stdout.write(JSON.stringify(fallbacks[event] ?? {}) + '\n');
}

if (require.main === module) {
  const event = process.argv[2] || 'PreInvocation';
  runHook(event).catch(() => outputSafeFallback(event));
}
