import { spawn } from 'child_process';
import assert from 'assert';
import fs from 'fs';
import path from 'path';

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number;
  result?: any;
  error?: any;
}

async function testMcpServer() {
  console.log('Testing MCP server stdio communication + MCP App tools & resources...');
  const serverPath = path.resolve(__dirname, '../dist/mcp/server.js');
  const testDbPath = path.resolve(__dirname, 'mcp-stdio-smoke.db');
  for (const suffix of ['', '-shm', '-wal']) {
    if (fs.existsSync(testDbPath + suffix)) fs.unlinkSync(testDbPath + suffix);
  }

  const proc = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      ANTIGRAVITY_MEM_DB: testDbPath,
      ANTIGRAVITY_MEM_PORT: '39999', // ensure offline daemon fallback is tested deterministically
      MOCK_GEMINI: '1',
    },
  });

  let stdoutBuffer = '';
  const responses = new Map<number, JsonRpcResponse>();
  const nonJsonStdoutLines: string[] = [];

  proc.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString();
    let idx: number;
    while ((idx = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, idx).trim();
      stdoutBuffer = stdoutBuffer.slice(idx + 1);
      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as JsonRpcResponse;
        if (typeof parsed.id === 'number') {
          responses.set(parsed.id, parsed);
        }
      } catch {
        nonJsonStdoutLines.push(line);
      }
    }
  });

  proc.stderr.on('data', (chunk) => {
    console.error('[server stderr]', chunk.toString().trim());
  });

  let nextId = 1;
  async function rpc(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const id = nextId++;
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const deadline = Date.now() + 8000;
    while (!responses.has(id) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const resp = responses.get(id);
    assert.ok(resp, `Timed out waiting for response to ${method} (id=${id})`);
    assert.ok(!resp.error, `${method} returned JSON-RPC error: ${JSON.stringify(resp.error)}`);
    return resp;
  }

  try {
    // 1. Initialize handshake
    const initResp = await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.ok(initResp.result?.capabilities?.resources, 'server must declare resources capability for MCP Apps');
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');

    // 2. Verify tools/list including layered retrieval + MCP App tools
    const toolsResp = await rpc('tools/list', {});
    const tools: any[] = toolsResp.result?.tools || [];
    const names = tools.map((t) => t.name);
    const requiredTools = [
      'memory_session_start',
      'memory_save_note',
      'memory_observe',
      'memory_list_sessions',
      'memory_get_session',
      'memory_get_notes',
      'memory_search_index',
      'memory_timeline',
      'memory_get_observations',
      'memory_open_viewer',
      'memory_app_overview',
      'memory_app_feed',
      'memory_app_update_settings',
    ];
    for (const reqTool of requiredTools) {
      assert.ok(names.includes(reqTool), `Missing required MCP tool: ${reqTool}`);
    }

    const openViewerTool = tools.find((t) => t.name === 'memory_open_viewer');
    assert.strictEqual(openViewerTool?._meta?.ui?.resourceUri, 'ui://antigravity-memory/viewer.html');
    const entrypoints = openViewerTool?._meta?.['com.google.antigravity/ui']?.entrypoints || [];
    assert.ok(entrypoints.some((e: any) => e.type === 'aux_pane'), 'memory_open_viewer must declare aux_pane entrypoint');
    assert.ok(entrypoints.some((e: any) => e.type === 'global'), 'memory_open_viewer must declare global entrypoint');

    const appOverviewTool = tools.find((t) => t.name === 'memory_app_overview');
    assert.deepStrictEqual(appOverviewTool?._meta?.ui?.visibility, ['app'], 'app-only tools must hide from model');
    console.log(`✓ Registered ${tools.length} MCP tools & UI metadata verified`);

    // 3. Verify resources/list + resources/read for MCP App self-contained HTML
    const resList = await rpc('resources/list', {});
    const uiResource = (resList.result?.resources || []).find((r: any) => r.uri === 'ui://antigravity-memory/viewer.html');
    assert.ok(uiResource, 'ui://antigravity-memory/viewer.html resource must be listed');
    assert.strictEqual(uiResource.mimeType, 'text/html;profile=mcp-app');

    const resRead = await rpc('resources/read', { uri: 'ui://antigravity-memory/viewer.html' });
    const htmlContent = resRead.result?.contents?.[0];
    assert.strictEqual(htmlContent?.mimeType, 'text/html;profile=mcp-app');
    assert.ok(typeof htmlContent?.text === 'string' && htmlContent.text.includes('Antigravity Memory'), 'MCP App HTML must be populated');
    assert.ok(!/<script\s+src=/i.test(htmlContent.text), 'MCP App HTML must be self-contained without external <script src=...>');
    console.log('✓ MCP App resource ui://antigravity-memory/viewer.html verified self-contained');

    // 4. End-to-end tool calls across Windows backslash vs forward-slash paths
    const startResp = await rpc('tools/call', {
      name: 'memory_session_start',
      arguments: {
        projectPath: 'E:\\Demo\\CrossProject\\',
        userPrompt: 'Verify cross-session MCP flow',
        conversationId: 'conv-smoke-1',
      },
    });
    const startText: string = startResp.result?.content?.[0]?.text || '';
    const sessionIdMatch = startText.match(/sess_[a-f0-9-]+/);
    assert.ok(sessionIdMatch, `Expected session ID in memory_session_start output: ${startText}`);
    const sessionId = sessionIdMatch[0];

    await rpc('tools/call', {
      name: 'memory_save_note',
      arguments: {
        sessionId,
        userPrompt: 'Fix MCP recall',
        aiResponse: 'Updated quantumBridgeValidator in src/mcp/server.ts',
        annotation: 'Decided to normalize Windows drive letters',
      },
    });

    const obsResp = await rpc('tools/call', {
      name: 'memory_observe',
      arguments: {
        sessionId,
        action: 'edit_file',
        details: 'Edited src/core/database.ts for FTS triggers',
        compress: false,
      },
    });
    const obsMatch = (obsResp.result?.content?.[0]?.text || '').match(/obs_[a-f0-9-]+/);
    assert.ok(obsMatch, 'Expected observation ID from memory_observe');
    const obsId = obsMatch[0];

    const getObsResp = await rpc('tools/call', {
      name: 'memory_get_observations',
      arguments: { ids: [obsId] },
    });
    const getObsText: string = getObsResp.result?.content?.[0]?.text || '';
    assert.ok(getObsText.includes('Args:') && getObsText.includes('src/core/database.ts'), 'memory_get_observations must include function_args details');

    const searchResp = await rpc('tools/call', {
      name: 'memory_search_index',
      arguments: { projectPath: 'e:/Demo/CrossProject', query: 'quantumBridgeValidator' },
    });
    const searchText: string = searchResp.result?.content?.[0]?.text || '';
    const noteMatch = searchText.match(/note_[a-f0-9-]+/);
    assert.ok(noteMatch, `memory_search_index across Windows case variants must find note: ${searchText}`);

    const getNotesResp = await rpc('tools/call', {
      name: 'memory_get_notes',
      arguments: { ids: [noteMatch[0]] },
    });
    assert.ok((getNotesResp.result?.content?.[0]?.text || '').includes('quantumBridgeValidator'), 'memory_get_notes must return full note text');

    const getSessResp = await rpc('tools/call', {
      name: 'memory_get_session',
      arguments: { sessionId },
    });
    assert.ok((getSessResp.result?.content?.[0]?.text || '').includes('Verify cross-session MCP flow'), 'memory_get_session must return session details');

    const listResp = await rpc('tools/call', {
      name: 'memory_list_sessions',
      arguments: { projectPath: 'e:/Demo/CrossProject', includeActive: true },
    });
    assert.ok((listResp.result?.content?.[0]?.text || '').includes(sessionId), 'memory_list_sessions must list active sessions when includeActive=true');

    // 5. MCP App entrypoint + app-only feed calls
    const openResp = await rpc('tools/call', { name: 'memory_open_viewer', arguments: {} });
    assert.ok(openResp.result?.structuredContent?.stats, 'memory_open_viewer({}) must return structuredContent overview');

    const feedResp = await rpc('tools/call', {
      name: 'memory_app_feed',
      arguments: { projectPath: 'e:/Demo/CrossProject', tab: 'feed', offset: 0, limit: 10 },
    });
    assert.ok((feedResp.result?.structuredContent?.items || []).length >= 1, 'memory_app_feed must return observations');

    assert.strictEqual(nonJsonStdoutLines.length, 0, `Server leaked non-JSON text to stdout: ${nonJsonStdoutLines.join(' | ')}`);
    console.log('✓ All MCP stdio + MCP App round-trips passed with zero stdout leaks');
  } finally {
    proc.stdin.end();
    proc.kill();
    await new Promise((r) => setTimeout(r, 200));
    for (const suffix of ['', '-shm', '-wal']) {
      try {
        if (fs.existsSync(testDbPath + suffix)) fs.unlinkSync(testDbPath + suffix);
      } catch { /* ignore */ }
    }
  }
}

testMcpServer().catch((err) => {
  console.error('MCP stdio test failed:', err);
  process.exit(1);
});
