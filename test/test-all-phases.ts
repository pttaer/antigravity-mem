import fs from 'fs';
import path from 'path';
import assert from 'assert';
import http from 'http';
import { MemoryDatabase } from '../src/core/database';
import { MemoryDaemon } from '../src/worker/daemon';
import { writeHooksConfig } from '../src/cli/init';
import { SessionSummarizer } from '../src/gemini/summarizer';
import { GeminiClient } from '../src/gemini/client';

const TEST_PORT = 37799;
const TEST_DB = path.join(__dirname, 'test-all-phases.db');

async function sendRequest(method: string, endpoint: string, body?: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: TEST_PORT,
        path: endpoint,
        method,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data)
        }
      },
      (res) => {
        let respData = '';
        res.on('data', (c) => (respData += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(respData));
          } catch {
            resolve(respData);
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  console.log('=== RUNNING ALL-PHASE VERIFICATION SUITE ===');

  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

  const testRulesFile = path.join(__dirname, 'test-agy-my-rules.md');
  const testMyRulesFile = path.join(__dirname, 'MY-RULES.md');
  process.env.MOCK_GEMINI = '1';
  process.env.ANTIGRAVITY_MEM_DB = TEST_DB;
  process.env.ANTIGRAVITY_MEM_RULES_PATH = testRulesFile;

  const daemon = new MemoryDaemon({ port: TEST_PORT, dbPath: TEST_DB, stopDebounceMs: 1000 });
  await daemon.start();
  console.log('✓ Worker Daemon started on port', TEST_PORT);

  try {
    // -------------------------------------------------------------
    // Phase 0 Check: Verify live session data serving
    // -------------------------------------------------------------
    console.log('\n[Phase 0] Verifying API serves live database data...');
    const health = await sendRequest('GET', '/health');
    assert.strictEqual(health.ok, true, 'Health check failed');
    assert.strictEqual(health.service, 'antigravity-memory-daemon');

    const initialStats = await sendRequest('GET', '/stats');
    assert.strictEqual(initialStats.sessions, 0);
    assert.strictEqual(initialStats.observations, 0);
    console.log('✓ Phase 0 passed: API serves live DB state (verified sessions=0, observations=0)');

    // -------------------------------------------------------------
    // Phase 2 Check: hooks.json safe merge preservation
    // -------------------------------------------------------------
    console.log('\n[Phase 2] Verifying hooks.json safe merge preservation...');
    const testHooksPath = path.join(__dirname, 'test-hooks.json');
    const existingHooks = {
      'unrelated-linter': {
        PreInvocation: [
          {
            type: 'command',
            command: 'run-lint',
            timeout: 5
          }
        ]
      },
      CustomHook: { matcher: '*', hooks: [{ name: 'preserved-custom' }] }
    };
    fs.writeFileSync(testHooksPath, JSON.stringify(existingHooks, null, 2));

    writeHooksConfig(testHooksPath);

    const merged = JSON.parse(fs.readFileSync(testHooksPath, 'utf8'));
    assert(merged.CustomHook, 'CustomHook must be preserved');
    assert(merged['unrelated-linter'], 'Unrelated hook must survive merge');
    const memHook = merged['antigravity-memory'];
    assert(memHook, 'antigravity-memory hook must be present');
    assert(memHook.SessionStart && memHook.PreInvocation && memHook.PreToolUse && memHook.PostToolUse && memHook.PostInvocation && memHook.Stop && memHook.SessionEnd && memHook.Notification, 'All 8 lifecycle hooks emitted');
    fs.unlinkSync(testHooksPath);
    console.log('✓ Phase 2 passed: Existing unrelated hooks survive init with merge: true');

    // -------------------------------------------------------------
    // Phase 3 Check: PreInvocation hook context injection
    // -------------------------------------------------------------
    console.log('\n[Phase 3] Verifying PreInvocation hook automated context injection...');
    const projectPath = 'E:/AntigravityMem/sample-app';

    // Seed one previous session with summary
    const db = new MemoryDatabase(TEST_DB);
    const prevSession = db.createSession(projectPath, 'Setup Prisma database models');
    db.saveNote(prevSession.id, 'Configured PostgreSQL schema', 'Created schema.prisma with User and Post models.', 'Postgres 16 connection');
    db.endSession(prevSession.id, 'Configured schema.prisma with User and Post models. Added database migrations.', 'summarized');

    // Now call PreInvocation hook for fresh conversation
    const preInvocRes = await sendRequest('POST', '/hook/PreInvocation', {
      conversationId: 'test-conv-123',
      workspacePaths: [projectPath]
    });

    assert(Array.isArray(preInvocRes.injectSteps), 'injectSteps must be an array');
    assert.strictEqual(preInvocRes.injectSteps.length, 1, 'Should inject context step');
    assert(preInvocRes.injectSteps[0].ephemeralMessage.includes('Setup Prisma database models'), 'Context should contain past session');

    // Second PreInvocation on same conversationId must deduplicate injection & upgrade generic prompt from lastUserInput
    const repeatPreRes = await sendRequest('POST', '/hook/PreInvocation', {
      conversationId: 'test-conv-123',
      workspacePaths: [projectPath],
      lastUserInput: 'Add Prisma migrations for comments'
    });
    assert.strictEqual(repeatPreRes.injectSteps.length, 0, 'Repeat PreInvocation in same conversation must not duplicate injection');
    const upgradedSess = db.getActiveSessionForConversation('test-conv-123');
    assert.strictEqual(upgradedSess?.user_prompt, 'Add Prisma migrations for comments', 'Generic prompt must upgrade from lastUserInput');

    // SessionStart hook on fresh conversation injects systemMessage once & captures lastUserInput
    const sessionStartRes = await sendRequest('POST', '/hook/SessionStart', {
      conversationId: 'test-conv-ss-456',
      workspacePaths: [projectPath],
      lastUserInput: 'Inspect Prisma database setup'
    });
    assert.strictEqual(sessionStartRes.injectSteps.length, 1, 'SessionStart should inject systemMessage step');
    assert(sessionStartRes.injectSteps[0].systemMessage?.systemMessage?.includes('Setup Prisma database models'), 'SessionStart must contain prior session context');
    assert.strictEqual(db.getActiveSessionForConversation('test-conv-ss-456')?.user_prompt, 'Inspect Prisma database setup');
    console.log('✓ Phase 3 passed: SessionStart & PreInvocation handle lastUserInput, context injection, and once-per-conversation deduplication');

    // -------------------------------------------------------------
    // Phase 4 Check: Automatic observation capture without MCP tool calls
    // -------------------------------------------------------------
    console.log('\n[Phase 4] Verifying PreToolUse & PostToolUse automated capture for 5 tool calls...');
    const toolCalls = [
      { name: 'write_to_file', args: { TargetFile: 'src/auth.ts' }, result: 'File written successfully' },
      { name: 'replace_file_content', args: { TargetFile: 'src/app.ts' }, result: 'Content updated' },
      { name: 'run_command', args: { CommandLine: 'npm test' }, result: 'Tests passed: 12 passed' },
      { name: 'view_file', args: { AbsolutePath: 'src/index.ts' }, result: 'File lines 1-50' },
      { name: 'write_to_file', args: { TargetFile: 'README.md' }, result: 'README updated' }
    ];

    for (let i = 0; i < toolCalls.length; i++) {
      const tc = toolCalls[i];
      // 1. PreToolUse
      const preRes = await sendRequest('POST', '/hook/PreToolUse', {
        conversationId: 'test-conv-123',
        toolCall: { name: tc.name, args: tc.args },
        stepIdx: i
      });
      assert.strictEqual(preRes.decision, 'allow');

      // 2. PostToolUse
      const postRes = await sendRequest('POST', '/hook/PostToolUse', {
        conversationId: 'test-conv-123',
        toolCall: { name: tc.name, args: tc.args },
        result: tc.result,
        stepIdx: i
      });
      assert.deepStrictEqual(postRes, {});
    }

    // Verify observations are buffered (not spammed 1:1) until Stop hook runs
    const currentSession = db.getActiveSessionForConversation('test-conv-123');
    assert(currentSession, 'Active session must exist');
    const obsListBeforeStop = db.getObservationsForSession(currentSession.id);
    assert.strictEqual(obsListBeforeStop.length, 0, 'Raw PostToolUse steps must be buffered during the turn, not written 1:1');
    console.log('✓ Phase 4 passed: 5 tool calls buffered for turn synthesis with zero MCP tools invoked');

    // -------------------------------------------------------------
    // Phase 1 Check: PostToolUse latency under load (<200ms)
    // -------------------------------------------------------------
    console.log('\n[Phase 1] Benchmarking PostToolUse response latency under load...');
    const t0 = Date.now();
    await sendRequest('POST', '/hook/PostToolUse', {
      conversationId: 'test-conv-123',
      toolCall: { name: 'run_command', args: { CommandLine: 'git status' } },
      result: 'Clean working tree',
      stepIdx: 99
    });
    const duration = Date.now() - t0;
    console.log(`✓ PostToolUse roundtrip latency: ${duration}ms (budget: <200ms)`);
    assert(duration < 200, `Latency was ${duration}ms, must be < 200ms`);
    console.log('✓ Phase 1 passed: Non-blocking worker queue keeps hook execution ultra-fast');

    // -------------------------------------------------------------
    // Phase 5 Check: Stop hook synthesizes turn & checkpoint while keeping session active
    // -------------------------------------------------------------
    console.log('\n[Phase 5] Verifying Stop hook synthesizes turn without closing session...');
    const stopRes = await sendRequest('POST', '/hook/Stop', {
      conversationId: 'test-conv-123',
      terminationReason: 'model_stop',
      fullyIdle: true
    });
    assert.strictEqual(stopRes.decision, 'allow');

    // Poll for the turn synthesis + incremental checkpoint to land.
    const summarizeDeadline = Date.now() + 60_000;
    let obsListAfterStop = db.getObservationsForSession(currentSession.id);
    let checkpointAfterStop = db.getLatestCheckpoint(currentSession.id);
    while ((obsListAfterStop.length < 1 || !checkpointAfterStop) && Date.now() < summarizeDeadline) {
      await new Promise((r) => setTimeout(r, 300));
      obsListAfterStop = db.getObservationsForSession(currentSession.id);
      checkpointAfterStop = db.getLatestCheckpoint(currentSession.id);
    }
    const sessionAfterStop = db.getSession(currentSession.id);
    assert(sessionAfterStop, 'Session must exist');
    assert.strictEqual(sessionAfterStop.status, 'active', 'Stop hook must keep session active for the conversation');
    assert.strictEqual(obsListAfterStop.length, 1, 'Stop hook must synthesize the buffered turn into 1 consolidated observation');
    assert.strictEqual(obsListAfterStop[0].function_name, 'turn_synthesis');
    assert(checkpointAfterStop, 'Stop hook must create an incremental checkpoint');

    const endPhase5Res = await sendRequest('POST', '/hook/SessionEnd', {
      conversationId: 'test-conv-123',
    });
    assert.strictEqual(endPhase5Res.ok, true, 'SessionEnd must return ok: true');
    const finalizedSession = db.getSession(currentSession.id);
    assert.strictEqual(finalizedSession?.status, 'completed', 'SessionEnd must finalize session to completed');
    assert(finalizedSession?.summary && finalizedSession.summary.length > 50, 'Session summary must be populated');
    console.log('✓ Phase 5 passed: Stop kept session active with turn_synthesis + checkpoint, SessionEnd completed it');

    // -------------------------------------------------------------
    // Phase 6 Check: Hardened summarizer robustness across 10 sessions
    // -------------------------------------------------------------
    console.log('\n[Phase 6] Validating summarizer quality across 10 diverse session scenarios...');
    const gemini = new GeminiClient();
    const summarizer = new SessionSummarizer(db, gemini);

    for (let i = 1; i <= 10; i++) {
      const s = db.createSession(projectPath, `Scenario ${i}: Feature development flow ${i}`);
      // Add varied observations: empty, single file, multiple files
      if (i > 2) {
        const obs = db.saveObservation(s.id, 'create_file', { path: `src/mod${i}.ts` });
        db.updateObservationResult(obs.id, `Created module ${i}`);
      }
      if (i > 5) {
        db.saveNote(s.id, `Question ${i}`, `Decided architecture for mod${i}`, `Trade-off ${i}`);
      }
      const summaryText = await summarizer.summarize(s.id);
      assert(summaryText && summaryText.length >= 80, `Summary for session ${i} must not be empty or truncated`);
      assert(!summaryText.includes('undefined'), `Summary for session ${i} must not contain undefined`);
    }
    console.log('✓ Phase 6 passed: 10 sessions summarized with zero truncated or garbage outputs');

    // -------------------------------------------------------------
    // Phase 7 Check: Ranked retrieval layer over FTS5 (recency + BM25)
    // -------------------------------------------------------------
    console.log('\n[Phase 7] Verifying ranked retrieval layer (FTS5 + Recency decay)...');
    // Test 5 distinct keyword queries
    const testQueries = ['Prisma models', 'PostgreSQL schema', 'Scenario 10', 'architecture mod7', 'Feature development'];
    for (const q of testQueries) {
      const searchRes = await sendRequest('GET', `/search?project=${encodeURIComponent(projectPath)}&q=${encodeURIComponent(q)}&limit=3`);
      assert(Array.isArray(searchRes.results), `Results for "${q}" must be an array`);
      assert(searchRes.results.length > 0, `Query "${q}" should return matching sessions`);
      assert(typeof searchRes.results[0].rank === 'number', 'Rank score must be computed');
    }
    console.log('✓ Phase 7 passed: Ranked retrieval returns top scored sessions for all 5 queries');

    // -------------------------------------------------------------
    // Phase 8 Check: Live dashboard stats & search endpoints
    // -------------------------------------------------------------
    console.log('\n[Phase 8] Verifying live dashboard endpoints...');
    const workViewHtml = await sendRequest('GET', '/');
    assert(typeof workViewHtml === 'string' && workViewHtml.includes('My Work'), 'Root endpoint must serve Work View dashboard');

    const uiContent = await sendRequest('GET', '/ui');
    assert(typeof uiContent === 'string' && uiContent.includes('Antigravity Memory'), 'UI endpoint must serve Classic Viewer dashboard');

    const viewerHtml = await sendRequest('GET', '/viewer');
    assert(typeof viewerHtml === 'string' && viewerHtml.includes('Antigravity Memory'), '/viewer endpoint must serve Classic Viewer');

    const sessionsRes = await sendRequest('GET', `/api/sessions?project=${encodeURIComponent(projectPath)}`);
    assert(Array.isArray(sessionsRes.items) && sessionsRes.items.length > 0, '/api/sessions must return session list');

    const countsRes = await sendRequest('GET', `/api/timeline/counts?project=${encodeURIComponent(projectPath)}`);
    assert(countsRes.counts && typeof countsRes.counts.all === 'number', '/api/timeline/counts must return kind counts');

    const hybridRes = await sendRequest('GET', `/api/search/hybrid?project=${encodeURIComponent(projectPath)}&q=Prisma`);
    assert(Array.isArray(hybridRes.items) && hybridRes.items.length > 0, '/api/search/hybrid must return ranked matches');

    // Noise filtering on PostToolUse
    const beforeNoiseObs = db.getStats(projectPath).observations;
    await sendRequest('POST', '/hook/PostToolUse', {
      conversationId: 'test-conv-noise',
      workspacePaths: [projectPath],
      toolCall: { name: 'update_focus', args: { focus: 'Testing' } },
    });
    const afterNoiseObs = db.getStats(projectPath).observations;
    assert.strictEqual(afterNoiseObs, beforeNoiseObs, 'Noise tool update_focus must not pollute observations');

    // Work View overview + manual rule creation
    const wvRes = await sendRequest('GET', `/api/work-view/overview?project=${encodeURIComponent(projectPath)}`);
    assert(Array.isArray(wvRes.allRequests) && wvRes.allRequests.length > 0, '/api/work-view/overview must expose requests');

    const addRuleRes = await sendRequest('POST', '/api/work-view/rules', {
      whenCondition: 'running tests',
      thenBehavior: 'verify exit code 0',
      scope: 'everywhere',
    });
    assert.strictEqual(addRuleRes.ok, true, 'POST /api/work-view/rules must create and sync rule');

    const ruleActionRes = await sendRequest('POST', `/api/work-view/rules/${encodeURIComponent(addRuleRes.rule.id)}/action`, {
      action: 'edit',
      whenCondition: 'running integration tests',
      thenBehavior: 'verify exit code 0 before commit',
    });
    assert.strictEqual(ruleActionRes.ok, true, 'POST /api/work-view/rules/:id/action must update rule');

    const syncRes = await sendRequest('POST', '/api/work-view/rules/sync', {});
    assert.strictEqual(syncRes.ok, true, 'POST /api/work-view/rules/sync must succeed');

    const faA = db.upsertFocusAreaSuggestion('Alpha Area', 'Desc A');
    const faB = db.upsertFocusAreaSuggestion('Beta Area', 'Desc B');
    const keepRes = await sendRequest('POST', `/api/work-view/focus/${encodeURIComponent(faA.id)}/action`, { action: 'keep' });
    assert.strictEqual(keepRes.ok, true);
    const mergeRes = await sendRequest('POST', `/api/work-view/focus/${encodeURIComponent(faB.id)}/action`, { action: 'merge', targetId: faA.id });
    assert.strictEqual(mergeRes.ok, true);

    const updatedStats = await sendRequest('GET', '/stats');
    assert(updatedStats.sessions >= 11, 'Stats must reflect actual session count');
    assert(updatedStats.observations >= 9, 'Stats must reflect actual observation count');
    console.log(`✓ Phase 8 passed: Live dashboard endpoints serve real-time stats (Sessions: ${updatedStats.sessions}, Observations: ${updatedStats.observations})`);

    // Verify /api/settings configuration
    const settingsResponse = await sendRequest('GET', '/api/settings');
    assert.ok('model' in settingsResponse, 'settings response must expose the active Gemini model');
    assert.ok('port' in settingsResponse, 'settings response must expose the daemon port');
    assert.ok('stopDebounceMs' in settingsResponse, 'settings response must expose the Stop-hook debounce duration');
    assert.ok('recentLimit' in settingsResponse, 'settings response must still expose the existing recentLimit setting');
    console.log('✓ Phase check passed: /api/settings exposes real daemon configuration, not just recentLimit');

    // Review Stack, Session Detail, and Delete API checks
    const seededSessions = await sendRequest('GET', '/api/sessions?limit=5');
    assert.ok(Array.isArray(seededSessions.items) && seededSessions.items.length > 0, 'Expected at least one session for detail/delete test');
    const targetSessionId = seededSessions.items[0].id;

    const sessionDetail = await sendRequest('GET', `/api/sessions/${encodeURIComponent(targetSessionId)}`);
    assert.strictEqual(sessionDetail.session.id, targetSessionId);
    assert.ok(Array.isArray(sessionDetail.observations));

    const stackBefore = await sendRequest('GET', '/api/work-view/review-stack');
    assert.ok(Array.isArray(stackBefore.cards), 'Review stack must return cards array');
    if (stackBefore.cards.length > 0) {
      const firstCardId = stackBefore.cards[0].id;
      const seenResp = await sendRequest('POST', '/api/work-view/review-stack/action', {
        action: 'seen',
        cardId: firstCardId,
      });
      assert.strictEqual(seenResp.saved, true);
      const undoResp = await sendRequest('POST', '/api/work-view/review-stack/action', {
        action: 'undo',
        eventId: seenResp.eventId,
      });
      assert.strictEqual(undoResp.saved, true);
    }

    if (sessionDetail.observations.length > 0) {
      const obsToDelete = sessionDetail.observations[0].raw_id;
      const delObsResp = await sendRequest('DELETE', `/api/observations/${encodeURIComponent(obsToDelete)}`);
      assert.strictEqual(delObsResp.ok, true);
    }

    const delSessResp = await sendRequest('DELETE', `/api/sessions/${encodeURIComponent(targetSessionId)}?force=true`);
    assert.strictEqual(delSessResp.ok, true);
    const missingDetail = await sendRequest('GET', `/api/sessions/${encodeURIComponent(targetSessionId)}`);
    assert.strictEqual(missingDetail.error, 'Session not found');
    console.log('✓ Review Stack, Session Detail, and Delete endpoints verified');

    // Gap 2 Check: /api/sessions/:id/checkpoints endpoint
    const chkptSession = db.createSession(projectPath, 'Checkpoint ledger API test');
    db.saveSummaryCheckpoint(chkptSession.id, 'Turn 1 summary', null, 'incremental', { promptNumber: 1, promptChars: 120 });
    db.saveSummaryCheckpoint(chkptSession.id, 'Turn 2 summary', null, 'incremental', { promptNumber: 2, promptChars: 240 });

    const chkptResp = await sendRequest('GET', `/api/sessions/${encodeURIComponent(chkptSession.id)}/checkpoints`);
    assert.strictEqual(chkptResp.sessionId, chkptSession.id);
    assert.strictEqual(chkptResp.checkpoints.length, 2, 'Must return all turn checkpoints in ascending order');
    assert.strictEqual(chkptResp.checkpoints[0].prompt_number, 1);
    assert.strictEqual(chkptResp.checkpoints[1].summary, 'Turn 2 summary');

    const missingChkptResp = await sendRequest('GET', '/api/sessions/sess_does_not_exist/checkpoints');
    assert.strictEqual(missingChkptResp.error, 'Session not found');
    console.log('✓ Gap 2 passed: GET /api/sessions/:id/checkpoints returns ordered turn ledger');

    // Gaps 5 & 6 Check: SessionEnd & Compact context repair hooks
    const hookConvId = 'conv-compact-end-789';
    await sendRequest('POST', '/hook/SessionStart', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      lastUserInput: 'Build compaction repair hook'
    });
    await sendRequest('POST', '/hook/PostToolUse', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      toolCall: { name: 'edit_file', args: { TargetFile: `${projectPath}/src/compact.ts` } }
    });

    const compactRes = await sendRequest('POST', '/api/hook/compact', {
      conversationId: hookConvId,
      workspacePaths: [projectPath],
      lastUserInput: 'Continue compaction repair'
    });
    assert.strictEqual(compactRes.repaired, true, 'Compact hook must report repaired: true');
    assert.ok(Array.isArray(compactRes.injectSteps) && compactRes.injectSteps.length === 1, 'Compact hook must re-inject context step');
    const repairedCtx: string = compactRes.injectSteps[0].ephemeralMessage;
    assert.ok(repairedCtx.includes('# Memory ['), 'Re-injected context must contain memory header');
    assert.ok(repairedCtx.includes('Build compaction repair hook') || repairedCtx.includes('compact.ts'), 'Re-injected context must include active session checkpoint');

    const endRes = await sendRequest('POST', '/hook/SessionEnd', {
      conversationId: hookConvId,
      workspacePaths: [projectPath]
    });
    assert.strictEqual(endRes.ok, true, 'SessionEnd must return ok: true');
    const endedSession = db.getSession(endRes.sessionId);
    assert.strictEqual(endedSession?.status, 'completed', 'SessionEnd must immediately transition session to completed');
    console.log('✓ Gaps 5 & 6 passed: Compact repairs context mid-session and SessionEnd finalizes immediately');

    // Gap 4 Check: GET /api/build-story
    const storyRes = await sendRequest('GET', '/api/build-story');
    assert.ok(Array.isArray(storyRes.entries), 'build-story must return entries array');
    assert.ok(Array.isArray(storyRes.groupedByFocus), 'build-story must return groupedByFocus');
    assert.ok(typeof storyRes.velocity?.sessionsThisWeek === 'number', 'build-story must return velocity metrics');
    console.log('✓ Gap 4 passed: GET /api/build-story returns entries, focus groups, and velocity');

    // Gap 10 Check: POST /api/work-requests/:id/transition
    const ov = await sendRequest('GET', '/api/work-view/overview');
    const targetReq = ov.allRequests[0];
    assert(targetReq, 'Expected at least one work request for transition check');
    const trRes = await sendRequest('POST', `/api/work-requests/${encodeURIComponent(targetReq.id)}/transition`, {
      status: 'human_handoff',
      agentMove: 'Review API contract'
    });
    assert.strictEqual(trRes.ok, true, 'Transition alias human_handoff must map to needs_you');
    assert.strictEqual(trRes.request.status, 'needs_you');
    console.log('✓ Gap 10 passed: /api/work-requests/:id/transition enforces state machine');

    // Gap 9 Check: Multi-machine / live agent status tracking
    await sendRequest('POST', '/hook/PreInvocation', {
      conversationId: 'agent-status-conv-1',
      machineId: 'laptop-win11',
      workspacePaths: [projectPath],
      lastUserInput: 'Verify multi-agent status badge'
    });
    const procStatus = await sendRequest('GET', '/api/processing-status');
    assert.ok(procStatus.liveStatus, 'processing-status must include liveStatus');
    assert.ok(procStatus.liveStatus.connectedAgents >= 1, 'connectedAgents must be >= 1');
    assert.ok(procStatus.liveStatus.activeAgents >= 1, 'activeAgents must be >= 1');
    assert.ok(procStatus.liveStatus.machinesCount >= 1, 'machinesCount must be >= 1');
    console.log('✓ Gap 9 passed: /api/processing-status reports connected/active agents and machines');

    console.log('\n🎉 ALL PHASES (0 THROUGH 8) VERIFIED & PASSED CLEANLY! 🎉');
    db.close();
  } finally {
    await daemon.stop();
    // Brief timeout for Windows file lock release
    await new Promise((r) => setTimeout(r, 100));
    try {
      if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
      if (fs.existsSync(testRulesFile)) fs.unlinkSync(testRulesFile);
      if (fs.existsSync(testMyRulesFile)) fs.unlinkSync(testMyRulesFile);
    } catch { }
  }
}

main().catch((err) => {
  console.error('\n❌ Test suite failed:', err);
  process.exit(1);
});
