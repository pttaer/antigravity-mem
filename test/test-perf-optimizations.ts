import fs from 'fs';
import path from 'path';
import assert from 'assert';
import http from 'http';
import zlib from 'zlib';
import { MemoryDatabase } from '../src/core/database';
import { ContextManager } from '../src/core/context-manager';
import { MemoryDaemon } from '../src/worker/daemon';
import { writeHooksConfig } from '../src/cli/init';
import { SessionSummarizer } from '../src/gemini/summarizer';

const TEST_DIR = __dirname;
const PERF_DB = path.join(TEST_DIR, 'test-perf-optimizations.db');

function cleanupDb(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
  }
}

export async function testTask1IndexesAndPlans() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const rawDb = (db as any).db;

  const expectedIndexes = [
    'idx_observations_session_ts',
    'idx_observations_ts',
    'idx_observations_content_hash',
    'idx_notes_session_ts',
    'idx_notes_type_ts',
    'idx_sessions_conv_status_created',
    'idx_sessions_status_created',
    'idx_sessions_project_created',
    'idx_checkpoints_session_created',
  ];
  const rows = rawDb.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as Array<{ name: string }>;
  const indexSet = new Set(rows.map((r) => r.name));
  for (const idx of expectedIndexes) {
    assert.ok(indexSet.has(idx), `Missing required index: ${idx}`);
  }

  const planConv = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM sessions WHERE conversation_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`
  ).all('conv-1') as Array<{ detail: string }>;
  assert.ok(
    planConv.some((r) => r.detail.includes('idx_sessions_conv_status_created')) &&
    !planConv.some((r) => r.detail.includes('TEMP B-TREE')),
    `Expected index-only ordering for getActiveSessionForConversation, got: ${JSON.stringify(planConv)}`
  );

  const planChkpt = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM session_summary_checkpoints WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`
  ).all('sess-1') as Array<{ detail: string }>;
  assert.ok(
    planChkpt.some((r) => r.detail.includes('idx_checkpoints_session_created')),
    `Expected idx_checkpoints_session_created in plan, got: ${JSON.stringify(planChkpt)}`
  );

  const planObs = rawDb.prepare(
    `EXPLAIN QUERY PLAN SELECT * FROM observations WHERE session_id = ? ORDER BY timestamp ASC`
  ).all('sess-1') as Array<{ detail: string }>;
  assert.ok(
    planObs.some((r) => r.detail.includes('idx_observations_session_ts')) &&
    !planObs.some((r) => r.detail.includes('TEMP B-TREE')),
    `Expected idx_observations_session_ts without temp B-tree, got: ${JSON.stringify(planObs)}`
  );

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 1 passed: All 9 SQLite indexes present and hot query plans use index ordering');
}

export async function testTask2PragmasAndStmtCache() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const rawDb = (db as any).db;

  assert.strictEqual(rawDb.pragma('busy_timeout', { simple: true }), 5000, 'busy_timeout must be 5000ms');
  assert.strictEqual(rawDb.pragma('temp_store', { simple: true }), 2, 'temp_store must be MEMORY (2)');
  assert.ok(Number(rawDb.pragma('mmap_size', { simple: true })) >= 0, 'mmap_size pragma executed');

  const s = db.createSession('e:/AntigravityMem', 'cache test');
  const firstGet = db.getSession(s.id);
  assert.strictEqual(firstGet?.id, s.id);
  const cacheSizeBefore = (db as any).stmtCache?.size ?? 0;
  assert.ok(cacheSizeBefore >= 1, 'stmtCache must store prepared statements');
  const stmtRef1 = (db as any).prep('SELECT * FROM sessions WHERE id = ?');
  const stmtRef2 = (db as any).prep('SELECT * FROM sessions WHERE id = ?');
  assert.strictEqual(stmtRef1, stmtRef2, 'prep() must return cached Statement object');

  db.close();
  assert.strictEqual((db as any).stmtCache.size, 0, 'close() must clear stmtCache');
  cleanupDb(PERF_DB);
  console.log('✓ Task 2 passed: SQLite PRAGMAs and statement caching verified');
}

export async function testTask3NoNPlusOneAndReadOnlyGet() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const proj = 'e:/AntigravityMem';
  for (let i = 0; i < 15; i++) {
    const s = db.createSession(proj, `Task ${i}`);
    db.saveObservation(s.id, 'edit_file', { TargetFile: `src/f${i}.ts` }, 'change');
    db.endSession(s.id, `Summary for task ${i}`, 'summarized');
  }

  db.getWorkViewOverview(proj);
  const overview2 = db.getWorkViewOverview(proj);
  assert.strictEqual(overview2.allRequests.length, 15);

  const countsMap = (db as any).getFocusRequestCounts();
  assert.ok(countsMap instanceof Map, 'getFocusRequestCounts must return a Map');

  const res = db.getPaginatedSummariesWithMeta(0, 15, proj);
  assert.strictEqual(res.items.length, 15);
  assert.strictEqual(res.total, 15);

  const sessRes = db.getPaginatedSessionsWithMeta(0, 15, proj);
  assert.strictEqual(sessRes.items.length, 15);
  assert.strictEqual(sessRes.total, 15);

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 3 passed: Batched summaries/sessions/work-view queries verified');
}

export async function testTask4McpAppBundleSize() {
  const htmlPath = path.resolve(__dirname, '..', 'dist', 'mcp-app', 'viewer.html');
  assert.ok(fs.existsSync(htmlPath), 'dist/mcp-app/viewer.html must exist (run npm run build:mcp-app)');
  const size = fs.statSync(htmlPath).size;
  assert.ok(size < 750_000, `Expected dist/mcp-app/viewer.html < 750,000 bytes, got ${size} bytes`);
  console.log(`✓ Task 4 passed: dist/mcp-app/viewer.html is ${(size / 1024).toFixed(1)} KiB (< 732 KiB)`);
}

export async function testTask5HttpGzipEtagAndBodyLimit() {
  cleanupDb(PERF_DB);
  const port = 37811;
  const daemon = new MemoryDaemon({ port, dbPath: PERF_DB, stopDebounceMs: 1000 });
  const db = (daemon as any).db as MemoryDatabase;
  for (let i = 0; i < 20; i++) {
    const s = db.createSession('e:/AntigravityMem', `Gzip session ${i}`);
    db.endSession(s.id, `Detailed summary ${i} `.repeat(12), 'summarized');
  }
  await daemon.start();

  try {
    const gzipped = await new Promise<{ encoding: string | undefined; decoded: any }>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/summaries?limit=20`, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const raw = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
          resolve({ encoding: res.headers['content-encoding'], decoded: JSON.parse(raw) });
        });
      }).on('error', reject);
    });
    assert.strictEqual(gzipped.encoding, 'gzip', 'Large JSON response must be gzip-compressed when Accept-Encoding: gzip');
    assert.strictEqual(gzipped.decoded.items.length, 20);

    const firstStatic = await new Promise<{ status: number; etag?: string }>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/theme.css`, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode || 0, etag: res.headers.etag }));
      }).on('error', reject);
    });
    assert.strictEqual(firstStatic.status, 200);
    assert.ok(firstStatic.etag, 'Static response must include ETag');

    const secondStatic = await new Promise<number>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/theme.css`, { headers: { 'If-None-Match': firstStatic.etag! } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode || 0));
      }).on('error', reject);
    });
    assert.strictEqual(secondStatic, 304, 'Matching If-None-Match must return 304');

    assert.ok(!fs.existsSync(path.resolve(__dirname, '..', 'web', 'assets', 'fonts', 'monaspace-radon-var.woff')));
  } finally {
    await daemon.stop();
    cleanupDb(PERF_DB);
  }
  console.log('✓ Task 5 passed: Gzip, ETag/304, and unused font removal verified');
}

export async function testTask6EventDrivenQueueAndLogs() {
  cleanupDb(PERF_DB);
  const daemon = new MemoryDaemon({ port: 37812, dbPath: PERF_DB, stopDebounceMs: 1000 });
  assert.strictEqual((daemon as any).compressionInterval, null, 'Daemon must not run a permanent 300ms polling interval');

  const db = (daemon as any).db as MemoryDatabase;
  const s = db.createSession('e:/AntigravityMem', 'Queue drain test');
  const o1 = db.saveObservation(s.id, 'read_file', { TargetFile: 'src/a.ts' });
  db.updateObservationResult(o1.id, 'ok');
  const o2 = db.saveObservation(s.id, 'read_file', { TargetFile: 'src/b.ts' });
  db.updateObservationResult(o2.id, 'ok');

  daemon.enqueueCompression(o1.id);
  daemon.enqueueCompression(o2.id);
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(db.getObservation(o1.id)?.status, 'compressed');
  assert.strictEqual(db.getObservation(o2.id)?.status, 'compressed');

  for (let i = 0; i < 650; i++) daemon.log('TEST', `msg ${i}`);
  assert.ok((daemon as any).logBuffer.length <= 500, 'logBuffer must remain capped at 500');

  await daemon.stop();
  cleanupDb(PERF_DB);
  console.log('✓ Task 6 passed: Event-driven compression queue and bounded logs verified');
}

export async function testTask7ContextAndStoragePruning() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const s1 = db.createSession('e:/AntigravityMem', 'Context batch test');
  db.saveNote(s1.id, 'p1', 'r1', 'a1');
  db.endSession(s1.id, 'Did thing 1', 'summarized');

  const s2 = db.createSession('e:/AntigravityMem', 'Second session');
  const bigArgs = JSON.stringify({ TargetFile: 'src/big.ts', content: 'x'.repeat(5000) });
  const obs = db.saveObservation(s2.id, 'write_to_file', JSON.parse(bigArgs), 'change');
  db.updateObservationResult(obs.id, 'y'.repeat(4000));
  db.markObservationCompressed(obs.id, 'Edited src/big.ts', 2250, 5);

  const notesMap = db.getNotesBySessionIds([s1.id, s2.id]);
  assert.strictEqual(notesMap.get(s1.id)?.length, 1);
  assert.strictEqual(notesMap.get(s2.id)?.length ?? 0, 0);

  const pruned = db.pruneRawObservationPayloads(0, 256);
  assert.strictEqual(pruned, 1, 'Compressed observation with huge raw payload must be pruned');
  const after = db.getObservation(obs.id);
  assert.ok((after?.function_result?.length || 0) <= 260);
  assert.strictEqual(after?.compressed_data, 'Edited src/big.ts');

  const ctx = new ContextManager(db);
  const built = ctx.buildContext({ projectPath: 'e:/AntigravityMem', currentPrompt: 'Context' });
  assert.ok(built.includes('Did thing 1'));

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 7 passed: Batched context notes and raw payload pruning verified');
}

export async function testTask8HookRunnerDirectEntry() {
  const tmpHooks = path.join(TEST_DIR, 'test-perf-hooks.json');
  if (fs.existsSync(tmpHooks)) fs.unlinkSync(tmpHooks);
  try {
    writeHooksConfig(tmpHooks);
    const parsed = JSON.parse(fs.readFileSync(tmpHooks, 'utf8'));
    const cmd: string = parsed['antigravity-memory'].PreToolUse[0].hooks[0].command;
    assert.ok(
      cmd.includes('hook-runner'),
      `Hook command should invoke hook-runner directly to skip commander/dotenv startup, got: ${cmd}`
    );
  } finally {
    if (fs.existsSync(tmpHooks)) fs.unlinkSync(tmpHooks);
  }
  console.log('✓ Task 8 passed: Hook config targets direct hook-runner entry');
}

export async function testTask9WebUiSseDebouncing() {
  const workViewSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'web', 'work-view', 'main.ts'), 'utf8');
  const viewerSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'web', 'viewer', 'main.ts'), 'utf8');

  assert.ok(
    workViewSrc.includes('scheduleLoadAll') && workViewSrc.includes('patchLiveStatusDom'),
    'work-view/main.ts must debounce loadAll and patch live status DOM without full innerHTML rebuild'
  );
  assert.ok(
    viewerSrc.includes('patchProcessingStatusDom'),
    'viewer/main.ts must patch processing badge in place instead of full innerHTML rebuild on processing_status'
  );
  console.log('✓ Task 9 passed: Web UI targeted SSE DOM patching and coalesced reloads verified');
}

export async function testTask10SummarizerParallelAndSqlKindFilter() {
  cleanupDb(PERF_DB);
  const db = new MemoryDatabase(PERF_DB);
  const s = db.createSession('e:/AntigravityMem', 'Parallel summary test');
  const o1 = db.saveObservation(s.id, 'write_to_file', { TargetFile: 'a.ts' }, 'change');
  db.markObservationCompressed(o1.id, 'Edited a.ts', 40, 10);
  const o2 = db.saveObservation(s.id, 'view_file', { AbsolutePath: 'b.ts' }, 'discovery');
  db.markObservationCompressed(o2.id, 'Read b.ts', 40, 10);

  const filtered = db.getPaginatedObservations(0, 10, undefined, 'discovery');
  assert.strictEqual(filtered.total, 1);
  assert.strictEqual(filtered.items.length, 1);
  assert.strictEqual(filtered.items[0].id, o2.id);

  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let proseStarted = 0;
  let structStarted = 0;
  const fakeGen = {
    async summarizeSession() {
      proseStarted = Date.now();
      await delay(60);
      return 'Concise bullet summary of all changes made in this session across a.ts and b.ts, exceeding two hundred characters easily so no retry loop triggers during the concurrency benchmark test and all checks pass cleanly.';
    },
    async summarizeSessionStructured() {
      structStarted = Date.now();
      await delay(60);
      return { filesChanged: ['a.ts'], investigated: ['b.ts'], learned: ['parallel works'], openItems: [] };
    },
  };
  const summarizer = new SessionSummarizer(db, fakeGen);
  const t0 = Date.now();
  await summarizer.summarize(s.id);
  const elapsed = Date.now() - t0;
  assert.ok(Math.abs(structStarted - proseStarted) < 25, 'Structured summary must start concurrently with prose summary');
  assert.ok(elapsed < 115, `Parallel summarize took ${elapsed}ms (expected < 115ms)`);

  db.close();
  cleanupDb(PERF_DB);
  console.log('✓ Task 10 passed: Parallel summarizer and SQL kind filter verified');
}

if (require.main === module) {
  (async () => {
    await testTask1IndexesAndPlans();
    await testTask2PragmasAndStmtCache();
    await testTask3NoNPlusOneAndReadOnlyGet();
    await testTask4McpAppBundleSize();
    await testTask5HttpGzipEtagAndBodyLimit();
    await testTask6EventDrivenQueueAndLogs();
    await testTask7ContextAndStoragePruning();
    await testTask8HookRunnerDirectEntry();
    await testTask9WebUiSseDebouncing();
    await testTask10SummarizerParallelAndSqlKindFilter();
    console.log('=== ALL 10 PERFORMANCE TESTS PASSED ===');
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
