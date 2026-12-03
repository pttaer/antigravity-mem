import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import net from 'net';
import { spawnSync } from 'child_process';
import { isConnectionRefusedError } from '../src/cli/hook-runner';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function testFetchConnectionRefusedDetection() {
  const closedPort = await getFreePort();
  let caught: unknown;
  try {
    await fetch(`http://127.0.0.1:${closedPort}/health`);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, 'fetch to closed port must throw');
  assert.strictEqual(
    isConnectionRefusedError(caught),
    true,
    'isConnectionRefusedError must detect ECONNREFUSED nested inside fetch TypeError.cause'
  );

  // AggregateError-shaped cause (Node dual-stack / happy eyeballs)
  const aggErr = Object.assign(new TypeError('fetch failed'), {
    cause: {
      name: 'AggregateError',
      errors: [Object.assign(new Error('connect ECONNREFUSED 127.0.0.1'), { code: 'ECONNREFUSED' })],
    },
  });
  assert.strictEqual(isConnectionRefusedError(aggErr), true, 'must detect ECONNREFUSED inside AggregateError cause');

  // Negative cases
  assert.strictEqual(isConnectionRefusedError(new Error('TimeoutError')), false);
  assert.strictEqual(isConnectionRefusedError(null), false);
  assert.strictEqual(isConnectionRefusedError(undefined), false);
  console.log('✓ Connection refused detection passed (fetch cause + AggregateError + negatives)');
}

async function testEndToEndAutoStart() {
  const testPort = await getFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agmem-hook-test-'));
  const runnerPath = path.resolve(__dirname, '..', 'dist', 'cli', 'hook-runner.js');
  assert.ok(fs.existsSync(runnerPath), `Built hook-runner must exist at ${runnerPath}`);

  const payload = JSON.stringify({
    conversationId: 'test-hook-autostart-' + Date.now(),
    workspacePaths: [tmpDir],
    userPrompt: 'test auto start',
  });

  let daemonPid: number | undefined;
  try {
    const res = spawnSync(process.execPath, [runnerPath, 'SessionStart'], {
      input: payload,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...process.env,
        ANTIGRAVITY_MEM_PORT: String(testPort),
        ANTIGRAVITY_MEM_DB: path.join(tmpDir, 'test-memory.db'),
      },
    });

    assert.strictEqual(res.status, 0, `hook-runner exited with ${res.status}: ${res.stderr}`);
    const parsed = JSON.parse(res.stdout.trim());
    assert.ok(Array.isArray(parsed.injectSteps), 'SessionStart response must include injectSteps array');

    // Verify the daemon actually auto-started on testPort
    const healthRes = await fetch(`http://127.0.0.1:${testPort}/health`, {
      signal: AbortSignal.timeout(2000),
    });
    assert.strictEqual(healthRes.ok, true, 'Daemon must be reachable on /health after hook-runner auto-start');
    const healthJson: any = await healthRes.json();
    assert.strictEqual(healthJson.ok, true);
    daemonPid = Number(healthJson.pid) || undefined;

    if (process.platform === 'win32' && daemonPid) {
      const winCheck = spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `(Get-Process -Id ${daemonPid} -ErrorAction SilentlyContinue).MainWindowHandle`,
        ],
        { encoding: 'utf8', windowsHide: true }
      );
      assert.strictEqual(
        winCheck.stdout.trim(),
        '0',
        `Auto-started daemon must have no visible window (MainWindowHandle=0), got ${winCheck.stdout.trim()}`
      );
    }
    console.log(`✓ End-to-end hook-runner auto-start passed on port ${testPort} (pid=${daemonPid})`);
  } finally {
    if (daemonPid) {
      try { process.kill(daemonPid); } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    const testVbs = path.join(os.homedir(), '.antigravity-mem', `launch-daemon-${testPort}.vbs`);
    try { fs.rmSync(testVbs, { force: true }); } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {}
  }
}

(async () => {
  await testFetchConnectionRefusedDetection();
  await testEndToEndAutoStart();
  console.log('=== ALL HOOK-RUNNER TESTS PASSED ===');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
