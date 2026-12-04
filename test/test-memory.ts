import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { MemoryDatabase, StructuredSummary, IndexEntry } from '../src/core/database';
import { ContextManager } from '../src/core/context-manager';
import { SummaryGenerator } from '../src/gemini/client';
import { SessionSummarizer } from '../src/gemini/summarizer';
import { classifyNoteType } from '../src/core/classify';
import { extractConcepts } from '../src/core/concepts';
import { deriveSessionTitle } from '../src/worker/daemon';

/**
 * Test-only double for SummaryGenerator. Deliberately not GeminiClient —
 * GeminiClient has no fake-data mode; a real backend (Gemini API or agy) is
 * required outside of tests. This keeps the test suite fast and deterministic
 * without reintroducing fabricated output into production code.
 */
class FakeSummaryGenerator implements SummaryGenerator {
  async summarizeSession(userPrompt: string, observations: string[]): Promise<string> {
    return `FAKE SUMMARY: Goal=${userPrompt}. Observations=${observations.slice(0, 5).join(' | ')}. `
      + 'This is a deterministic test fixture, not real model output, padded to satisfy the summarizer\'s minimum-length quality gate for testing purposes.';
  }

  async summarizeSessionStructured(): Promise<StructuredSummary | null> {
    return {
      filesChanged: ['auth/jwt.ts'],
      investigated: ['Whether RS256 or HS256 fits the auth flow (test fixture)'],
      learned: ['RS256 avoids shared-secret distribution across services (test fixture)'],
      openItems: ['Add rate limiting (test fixture)']
    };
  }
}

async function runTests() {
  console.log('--- Starting antigravity-memory verification tests ---');
  
  const testDbPath = path.join(__dirname, 'test-memory.db');
  if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
  }

  // 1. Database creation and schema
  const db = new MemoryDatabase(testDbPath);
  console.log('✓ Database initialized successfully');

  // 2. Create session
  const projectPath = 'E:/AntigravityMem/test-project';
  const session1 = db.createSession(projectPath, 'Implement authentication module');
  assert(session1.id.startsWith('sess_'), 'Session ID format');
  assert.strictEqual(session1.status, 'active');
  console.log('✓ Session created:', session1.id);

  // 3. Save notes
  const note1 = db.saveNote(
    session1.id,
    'How should we structure JWT tokens?',
    'Created auth/jwt.ts with token signing and verification using RS256.',
    'Decided to use RS256 over HS256 for asymmetric key security.',
    'manual'
  );
  assert(note1.id.startsWith('note_'));
  console.log('✓ Note 1 saved:', note1.id);

  const note2 = db.saveNote(
    session1.id,
    'Add password hashing',
    'Implemented bcrypt hashing in auth/hash.ts with 12 salt rounds.',
    'Follow-up needed: add rate limiting to login endpoint.',
    'manual'
  );
  assert(note2.id.startsWith('note_'));
  console.log('✓ Note 2 saved:', note2.id);

  // 4. Save observations
  const obs1 = db.saveObservation(session1.id, 'create_file', { path: 'auth/jwt.ts' }, 'code');
  db.updateObservationResult(obs1.id, 'File created with RS256 token verification');
  db.markObservationCompressed(obs1.id, 'Created auth/jwt.ts with RS256 signing and verify functions', 50, 15);
  console.log('✓ Observation 1 saved and marked compressed');

  // Dedup: identical (functionName, functionArgs) saved twice in the same
  // session within the dedup window must not create two rows.
  const dedupSession = db.createSession(projectPath, 'Dedup test session');
  const first = db.saveObservation(dedupSession.id, 'read_file', { path: 'a.ts' }, 'hook');
  const second = db.saveObservation(dedupSession.id, 'read_file', { path: 'a.ts' }, 'hook');
  assert.strictEqual(first.id, second.id, 'identical repeated observation must return the existing row, not insert a duplicate');
  const dedupCount = (db as any).db.prepare('SELECT COUNT(*) as c FROM observations WHERE session_id = ?').get(dedupSession.id).c;
  assert.strictEqual(dedupCount, 1, 'exactly one row must exist for the duplicate pair');
  const different = db.saveObservation(dedupSession.id, 'read_file', { path: 'b.ts' }, 'hook');
  assert.notStrictEqual(different.id, first.id, 'a different functionArgs payload must still insert a new row');
  console.log('✓ Duplicate (functionName, functionArgs) within a session dedupes to one observation row');

  // Dedup must be stable regardless of object key order — JSON.stringify
  // alone hashes {a,b} and {b,a} differently, which would silently defeat
  // dedup for callers that build args objects with different key ordering.
  const keyOrderA = db.saveObservation(dedupSession.id, 'edit_file', { path: 'c.ts', mode: 'w' }, 'hook');
  const keyOrderB = db.saveObservation(dedupSession.id, 'edit_file', { mode: 'w', path: 'c.ts' }, 'hook');
  assert.strictEqual(keyOrderA.id, keyOrderB.id, 'dedup must be independent of functionArgs key order');
  console.log('✓ Dedup hash is stable across object key ordering');

  // memory_session_start banner must include the compression savings line
  // when there is at least one compressed observation to report.
  const statsSession = db.createSession(projectPath, 'Stats banner test session');
  const statsObs = db.saveObservation(statsSession.id, 'edit_file', { path: 'x.ts' }, 'hook');
  db.markObservationCompressed(statsObs.id, 'compressed text', 100, 20);
  const stats = db.getStats();
  assert.ok(stats.tokensSaved > 0, 'getStats must reflect the compressed observation');
  console.log('✓ getStats reflects compression savings after markObservationCompressed');

  // Semantic search storage: cosine similarity ranks the nearer vector first,
  // independent of any FTS5 keyword overlap.
  const semSession = db.createSession(projectPath, 'Semantic search test session');
  const obsA = db.saveObservation(semSession.id, 'search_docs', { q: 'no shared keywords here' }, 'hook');
  const obsB = db.saveObservation(semSession.id, 'search_docs', { q: 'also no shared keywords' }, 'hook');
  db.saveObservationEmbedding(obsA.id, new Float32Array([1, 0, 0]));
  db.saveObservationEmbedding(obsB.id, new Float32Array([0, 1, 0]));
  const results = db.semanticSearch(projectPath, new Float32Array([0.9, 0.1, 0]), 5);
  assert.ok(results.length >= 1, 'semanticSearch must return at least one match');
  assert.strictEqual(results[0].id, obsA.id, 'the vector closer to the query by cosine similarity must rank first');
  console.log('✓ semanticSearch ranks by cosine similarity, independent of keyword overlap');

  // mergeIndexEntries: an id present in more than one result set scores
  // higher than appearing in only one, and the merged list is deduplicated.
  const keywordHits: IndexEntry[] = [
    { id: 'obs_1', type: 'observation', title: 'a', snippet: '', date: 1, score: 5 },
    { id: 'obs_2', type: 'observation', title: 'b', snippet: '', date: 2, score: 3 }
  ];
  const semanticHits: IndexEntry[] = [
    { id: 'obs_1', type: 'observation', title: 'a', snippet: '', date: 1, score: 4 },
    { id: 'obs_3', type: 'observation', title: 'c', snippet: '', date: 3, score: 10 }
  ];
  const merged = db.mergeIndexEntries([keywordHits, semanticHits], 10);
  assert.strictEqual(merged.length, 3, 'merge must deduplicate obs_1 into a single entry');
  const obs1Entry = merged.find((e) => e.id === 'obs_1')!;
  assert.strictEqual(obs1Entry.score, 9, 'obs_1 must have its scores summed across both result sets (5 + 4)');
  const obs3Entry = merged.find((e) => e.id === 'obs_3')!;
  assert.strictEqual(obs3Entry.score, 10, 'obs_3 (semantic-only) must keep its own score');
  assert.strictEqual(merged[0].id, 'obs_3', 'the highest single score (10, semantic-only) must sort first, ahead of obs_1\'s summed 9');
  console.log('✓ mergeIndexEntries sums scores for ids found in multiple result sets and sorts by total');

  // 5. Verification of counts
  const counts = db.getObservationCounts(session1.id);
  assert.strictEqual(counts.notes, 2);
  assert.strictEqual(counts.observations['compressed'], 1);
  console.log('✓ Session counts verified:', counts);

  // 6. Summarization (test-only fixture — see FakeSummaryGenerator above)
  const summarizer = new SessionSummarizer(db, new FakeSummaryGenerator());
  const summary = await summarizer.summarize(session1.id);
  assert(summary.length > 0, 'Summary should not be empty');
  console.log('✓ Session summarized successfully:', summary.slice(0, 80) + '...');

  // 7. Verify session status changed to summarized/completed
  const updatedSession = db.getSession(session1.id);
  assert(updatedSession);
  assert.strictEqual(updatedSession.status, 'summarized');
  console.log('✓ Session status updated to summarized');

  // 8. FTS5 Search verification
  const searchResults = db.searchSessions(projectPath, 'authentication JWT RS256');
  console.log('✓ FTS5 session search returned:', searchResults.length, 'results');
  assert(searchResults.length > 0, 'Should find session via FTS');

  const noteSearchResults = db.searchNotes(projectPath, 'bcrypt password');
  console.log('✓ FTS5 notes search returned:', noteSearchResults.length, 'notes');
  assert(noteSearchResults.length > 0, 'Should find note via FTS');

  // 9. ContextManager building context
  const contextManager = new ContextManager(db);
  const context = contextManager.buildContext({
    projectPath,
    currentPrompt: 'We need to add rate limiting to the login endpoint',
    mode: 'full',
  });
  assert(context.includes('# Memory ['), 'Context contains header');
  assert(context.includes('auth/jwt.ts') || context.includes('Session'), 'Context contains session information');
  assert(context.includes('Investigated:') || context.includes('Learned:'), 'Context should include structured summary fields (Investigated/Learned from summary_json)');
  assert(!context.includes('Decisions:'), 'Context should not contain legacy "Decisions:" field');

  const startContext = contextManager.buildContext({
    projectPath,
    currentPrompt: 'We need to add rate limiting to the login endpoint',
  });
  assert(startContext.includes('# Memory ['), 'Start context contains header');
  assert(startContext.includes('## Recent Sessions'), 'Start context contains compact Recent Sessions');
  assert(!startContext.includes('Investigated:'), 'Start context omits verbose Investigated section');
  console.log('✓ ContextManager generated context successfully:\n---\n' + context.slice(0, 200) + '...\n---');

  // 13. searchIndex: returns the matching entity's own id, not its parent session
  const obsForIndex = db.saveObservation(session1.id, 'unique_index_probe_fn', { path: 'index-probe.ts' }, 'code');
  db.updateObservationResult(obsForIndex.id, 'unique_index_probe_fn result');
  db.markObservationCompressed(obsForIndex.id, 'Probed the index_probe module for structural issues', 40, 12);

  const noteForIndex = db.saveNote(
    session1.id,
    'unique_note_probe_prompt',
    'unique_note_probe_response describing the fix',
    undefined,
    'manual'
  );

  const obsIndexResults = db.searchIndex(projectPath, 'index_probe', 10);
  const obsMatch = obsIndexResults.find((e) => e.id === obsForIndex.id);
  assert(obsMatch, 'searchIndex should return an entry keyed by the observation\'s own id');
  assert.strictEqual(obsMatch!.type, 'observation');
  console.log('✓ searchIndex returns observation-typed entry with its own id:', obsMatch!.id);

  const noteIndexResults = db.searchIndex(projectPath, 'note_probe', 10);
  const noteMatch = noteIndexResults.find((e) => e.id === noteForIndex.id);
  assert(noteMatch, 'searchIndex should return an entry keyed by the note\'s own id');
  assert.strictEqual(noteMatch!.type, 'note');
  console.log('✓ searchIndex returns note-typed entry with its own id:', noteMatch!.id);

  // 14. getObservationsByIds: batch fetch, unknown ids silently omitted
  const batchResults = db.getObservationsByIds([obsForIndex.id, 'obs_does_not_exist']);
  assert.strictEqual(batchResults.length, 1, 'unknown id should be silently omitted, not cause an error');
  assert.strictEqual(batchResults[0].id, obsForIndex.id);
  console.log('✓ getObservationsByIds returns only existing rows:', batchResults.length);

  // 15. getTimeline: correct ordered window around a known anchor
  const timelineSession = db.createSession(projectPath, 'Timeline probe session');
  const timelineObsIds: string[] = [];
  for (let i = 0; i < 7; i++) {
    const o = db.saveObservation(timelineSession.id, `timeline_step_${i}`, { step: i });
    timelineObsIds.push(o.id);
  }
  // anchor is index 3 (0-based) of 7 — expect 2 before, 2 after, anchor included, 5 total
  const window = db.getTimeline(timelineObsIds[3], 2, 2);
  assert.strictEqual(window.length, 5, 'window should contain depthBefore + anchor + depthAfter');
  assert.strictEqual(window[0].id, timelineObsIds[1]);
  assert.strictEqual(window[2].id, timelineObsIds[3]);
  assert.strictEqual(window[4].id, timelineObsIds[5]);
  console.log('✓ getTimeline returns correctly ordered 5-item window around anchor');

  const missingWindow = db.getTimeline('obs_does_not_exist', 2, 2);
  assert.strictEqual(missingWindow.length, 0, 'unknown anchor should return empty array, not throw');
  console.log('✓ getTimeline returns empty array for unknown anchor');

  // 16. summarize() never leaves a session stuck 'active' even when the
  // summary generator fails completely (matches a real agy-flake bug found
  // in production: a thrown summarizeSession left a session active forever).
  class AlwaysFailsSummaryGenerator {
    async summarizeSession(): Promise<string> {
      throw new Error('simulated total failure');
    }
    async summarizeSessionStructured(): Promise<null> {
      throw new Error('simulated total failure');
    }
  }
  const failSession = db.createSession(projectPath, 'Session that will fail to summarize via AI');
  const failObs = db.saveObservation(failSession.id, 'create_file', { path: 'src/risky.ts' });
  db.updateObservationResult(failObs.id, 'File created');
  const failingSummarizer = new SessionSummarizer(db, new AlwaysFailsSummaryGenerator() as any);
  const fallbackSummary = await failingSummarizer.summarize(failSession.id);
  assert(fallbackSummary.length > 0, 'Fallback summary must not be empty even when the generator always throws');
  const failedSessionRow = db.getSession(failSession.id);
  assert.strictEqual(failedSessionRow!.status, 'summarized', 'Session must never stay stuck active when AI summarization totally fails');
  console.log('✓ summarize() falls back to a deterministic summary and closes the session when AI totally fails');

  // Classifier: keyword heuristic, no LLM call
  assert.strictEqual(classifyNoteType('Decided to use RS256 over HS256 for security', undefined), 'security');
  assert.strictEqual(classifyNoteType('Fixed the off-by-one bug in pagination', undefined), 'bugfix');
  assert.strictEqual(classifyNoteType(undefined, 'Chose Postgres over SQLite for this table'), 'decision');
  assert.strictEqual(classifyNoteType(undefined, 'Discovered the daemon was never restarted'), 'discovery');
  assert.strictEqual(classifyNoteType(undefined, 'Renamed the export to fix the import'), 'change');
  assert.strictEqual(classifyNoteType(undefined, undefined), 'note');
  console.log('✓ classifyNoteType: keyword heuristic covers all NoteType values');

  // extractConcepts: deterministic tags from file extensions and tool-name
  // categories, no LLM call.
  assert.deepStrictEqual(
    extractConcepts('edit_file', { path: 'src/app.ts' }, undefined).sort(),
    ['file', 'typescript'].sort(),
    'a .ts file edit must tag both the file-op category and the language'
  );
  assert.deepStrictEqual(
    extractConcepts('run_command', { command: 'git commit -m "fix"' }, undefined).sort(),
    ['git'].sort(),
    'a git command must tag the git category'
  );
  assert.deepStrictEqual(
    extractConcepts('run_tests', undefined, 'All 12 tests passed in test/test-memory.ts').sort(),
    ['test', 'typescript'].sort(),
    'concepts must also be extracted from compressed observation text, not just functionArgs'
  );
  assert.deepStrictEqual(extractConcepts('unknown_tool', {}, undefined), [], 'no matching pattern must yield an empty array, never throw');
  console.log('✓ extractConcepts tags file/language/tool-category concepts deterministically');

  // note_type persists through saveNote and getNotesForSession
  const classifiedNote = db.saveNote(
    session1.id,
    undefined,
    undefined,
    'Fixed the pagination bug in the notes list'
  );
  assert.strictEqual(classifiedNote.note_type, 'bugfix', 'saveNote must classify and persist note_type');
  const reloaded = db.getNotesForSession(session1.id).find((n) => n.id === classifiedNote.id);
  assert.strictEqual(reloaded?.note_type, 'bugfix', 'note_type must round-trip from DB');
  console.log('✓ saveNote persists classified note_type, round-trips from DB');

  // Importance-weighted ranking: a 'bugfix' note must outrank a same-age
  // 'note'-type note that matches the query equally well.
  const rankSession = db.createSession(projectPath, 'ranking test session');
  db.saveNote(rankSession.id, undefined, undefined, 'General note mentioning widget');
  db.saveNote(rankSession.id, undefined, undefined, 'Fixed the widget crash bug');
  const rankResults = db.searchIndex(projectPath, 'widget', 10);
  const bugfixResult = rankResults.find((r) => r.snippet.includes('crash'));
  const genericResult = rankResults.find((r) => r.snippet.includes('General'));
  assert.ok(bugfixResult && genericResult, 'both notes must appear in search results');
  assert.ok(bugfixResult.score > genericResult.score, 'bugfix note must outrank generic note of same age/relevance');
  console.log('✓ searchIndex ranks bugfix/decision/security notes above generic notes');

  // getImportantNotes: only high-signal types, newest first
  const importantSession = db.createSession(projectPath, 'important test session');
  db.saveNote(importantSession.id, undefined, undefined, 'Just a general observation about styling');
  db.saveNote(importantSession.id, undefined, undefined, 'Decided to use feature flags for rollout');
  db.saveNote(importantSession.id, undefined, undefined, 'Fixed a critical auth bypass bug');
  const important = db.getImportantNotes(projectPath, 10);
  assert.ok(important.every((n) => ['decision', 'bugfix', 'security'].includes(n.note_type)), 'must exclude generic/discovery/change notes');
  assert.ok(important.some((n) => n.annotation?.includes('auth bypass')), 'must include the bugfix note');
  assert.ok(important.some((n) => n.annotation?.includes('feature flags')), 'must include the decision note');
  assert.ok(!important.some((n) => n.annotation?.includes('styling')), 'must exclude the generic note');
  console.log('✓ getImportantNotes returns only decision/bugfix/security notes');

  // StructuredSummary: investigated and learned must be independently
  // populated, not both derived from the same array.
  const schemaSummarizer = new SessionSummarizer(db, new FakeSummaryGenerator());
  const schemaSession = db.createSession(projectPath, 'Schema realignment test session');
  db.saveNote(schemaSession.id, undefined, 'Explored RS256 vs HS256 trade-offs', undefined);
  await schemaSummarizer.summarize(schemaSession.id);
  const reloadedSession = db.getSession(schemaSession.id);
  assert.ok(reloadedSession?.summary_json, 'summary_json must be saved');
  const parsedStructured = JSON.parse(reloadedSession!.summary_json!);
  assert.deepStrictEqual(parsedStructured.investigated, ['Whether RS256 or HS256 fits the auth flow (test fixture)']);
  assert.deepStrictEqual(parsedStructured.learned, ['RS256 avoids shared-secret distribution across services (test fixture)']);
  assert.notDeepStrictEqual(parsedStructured.investigated, parsedStructured.learned, 'investigated and learned must be independently populated, not the same array reused');
  console.log('✓ StructuredSummary carries independent investigated/learned fields, not a reused array');

  // Concepts are stored on save and retrievable by tag.
  const conceptSession = db.createSession(projectPath, 'Concept tagging test session');
  const taggedObs = db.saveObservation(conceptSession.id, 'edit_file', { path: 'src/server.ts' }, 'hook');
  const untaggedObs = db.saveObservation(conceptSession.id, 'noop_tool', {}, 'hook');
  const byTag = db.getObservationsByConcept(projectPath, 'typescript', 10);
  assert.ok(byTag.some((o) => o.id === taggedObs.id), 'getObservationsByConcept must return the tagged observation');
  assert.ok(!byTag.some((o) => o.id === untaggedObs.id), 'getObservationsByConcept must not return an observation without that tag');
  console.log('✓ Concepts are persisted on saveObservation and queryable via getObservationsByConcept');

  // Custom session titles override the default user_prompt-derived title
  // everywhere a session's display title is read.
  const titleSession = db.createSession(projectPath, 'original prompt text');
  db.setSessionTitle(titleSession.id, 'My Custom Title');
  const reloadedTitleSession = db.getSession(titleSession.id);
  assert.strictEqual(reloadedTitleSession?.custom_title, 'My Custom Title', 'setSessionTitle must persist the override');
  console.log('✓ setSessionTitle persists a custom_title on the session row');

  // buildSummaryPrompt must ask for concise bullets, not a 200-400 word essay —
  // the old prompt text overwhelmed the viewer's "completed" field.
  const promptClient = new (require('../src/gemini/client').GeminiClient)();
  const builtPrompt: string = (promptClient as any).buildSummaryPrompt('Test goal', ['Did a thing']);
  assert.ok(!/200-400 words/.test(builtPrompt), 'prompt must not request a 200-400 word essay');
  assert.ok(/bullet/i.test(builtPrompt), 'prompt must explicitly ask for bullet-style output');
  console.log('✓ buildSummaryPrompt requests concise bullets, not a long-form essay');

  // A session with no user_prompt must get a synthesized title from its
  // observations, not the generic "Session for X" fallback.
  const titlelessSession = db.createSession(projectPath, undefined);
  db.saveObservation(titlelessSession.id, 'edit_file', { path: 'src/auth.ts' }, 'hook');
  db.saveObservation(titlelessSession.id, 'run_command', { command: 'npm test' }, 'hook');
  const titlelessObservations = db.getObservationsForSession(titlelessSession.id);
  const synthesizedTitle = deriveSessionTitle(titlelessSession, titlelessObservations);
  assert.notStrictEqual(synthesizedTitle, `Session for ${path.basename(projectPath)}`, 'title must not be the generic fallback when observations exist');
  assert.ok(synthesizedTitle.length > 0, 'synthesized title must be non-empty');
  console.log('✓ deriveSessionTitle synthesizes a title from observations when user_prompt is missing:', synthesizedTitle);

  // createSession persists conversation_id, and getActiveSessionForConversation
  // finds it back by conversation, not by project.
  const convASession = db.createSession(projectPath, 'conv A prompt', 'conv-aaa');
  const convBSession = db.createSession(projectPath, 'conv B prompt', 'conv-bbb');
  assert.notStrictEqual(convASession.id, convBSession.id, 'two different conversations on the same project must get two different sessions');
  const foundA = db.getActiveSessionForConversation('conv-aaa');
  const foundB = db.getActiveSessionForConversation('conv-bbb');
  assert.strictEqual(foundA?.id, convASession.id, 'getActiveSessionForConversation must find conv A\'s own session');
  assert.strictEqual(foundB?.id, convBSession.id, 'getActiveSessionForConversation must find conv B\'s own session, not conv A\'s');
  assert.strictEqual(db.getActiveSessionForConversation('conv-does-not-exist'), undefined, 'an unknown conversation id must return undefined, not someone else\'s session');
  console.log('✓ createSession persists conversation_id and getActiveSessionForConversation scopes lookups by conversation, not project');

  // PostToolUse must not force observation_type to a hardcoded literal —
  // doing so makes formatObservationForViewer's classifier dead code.
  const classifySession = db.createSession(projectPath, 'Classification test session');
  const readObs = db.saveObservation(classifySession.id, 'read_file', { path: 'src/x.ts' }, undefined);
  assert.strictEqual(readObs.observation_type, undefined, 'saveObservation must not be forced to a literal type by its caller; formatObservationForViewer classifies unset types itself');
  console.log('✓ saveObservation leaves observation_type unset when no explicit type is given, allowing classification to run');

  // formatObservationForViewer must return real per-observation concepts,
  // not the hardcoded ['antigravity', 'memory'] stub.
  const { formatObservationForViewer } = require('../src/worker/daemon');
  const conceptsCheckObs = db.saveObservation(classifySession.id, 'edit_file', { path: 'src/y.ts' }, undefined);
  const formatted = formatObservationForViewer({ ...conceptsCheckObs, project_path: projectPath });
  const formattedConcepts = JSON.parse(formatted.concepts);
  assert.deepStrictEqual(formattedConcepts.sort(), ['file', 'typescript'].sort(), 'concepts must be derived from the observation, not the hardcoded stub');
  console.log('✓ formatObservationForViewer returns real extractConcepts output, not a hardcoded stub');

  // Two concurrent conversations on the same project must never be merged
  // into the same session — this was the actual collision bug.
  const { MemoryDaemon: MemoryDaemonForCollisionTest } = require('../src/worker/daemon');
  const collisionDaemon = new MemoryDaemonForCollisionTest({ dbPath: testDbPath });
  const collisionProjectPath = projectPath;
  const sessionForConvC = collisionDaemon.getOrCreateSessionForConversation('conv-ccc', collisionProjectPath, 'conv C prompt');
  const sessionForConvD = collisionDaemon.getOrCreateSessionForConversation('conv-ddd', collisionProjectPath, 'conv D prompt');
  assert.notStrictEqual(sessionForConvC.id, sessionForConvD.id, 'two different live conversations on the same project must never share a session');
  // Calling it again for conv C (same conversation, e.g. a second PreToolUse in
  // the same turn) must return the SAME session, not create a third one.
  const sessionForConvCAgain = collisionDaemon.getOrCreateSessionForConversation('conv-ccc', collisionProjectPath);
  assert.strictEqual(sessionForConvCAgain.id, sessionForConvC.id, 'the same conversation calling again must reuse its own session');
  console.log('✓ getOrCreateSessionForConversation isolates sessions per conversation, never merging two live conversations');
  (collisionDaemon as any).db.close();

  // normalizeDisplayPath must strip the project root and normalize
  // backslashes to forward slashes for clean, portable display.
  const { normalizeDisplayPath } = require('../src/worker/daemon');
  assert.strictEqual(
    normalizeDisplayPath('E:\\AntigravityMem\\src\\core\\database.ts', 'E:\\AntigravityMem'),
    'src/core/database.ts',
    'a path under the project root must be shown relative to it, with forward slashes'
  );
  assert.strictEqual(
    normalizeDisplayPath('C:\\Users\\Dell\\.gemini\\scratch\\file.py', 'E:\\AntigravityMem'),
    'C:/Users/Dell/.gemini/scratch/file.py',
    'a path outside the project root must still have backslashes normalized, even if it cannot be made relative'
  );
  console.log('✓ normalizeDisplayPath strips project root and normalizes slashes');

  // getActiveSessions (plural) must return every active session for a
  // project, not just the newest one — needed once concurrent conversations
  // on one project are a normal, correct state.
  const multiActiveProjectPath = 'E:/AntigravityMem/multi-active-test-project';
  db.createSession(multiActiveProjectPath, 'first concurrent conversation', 'conv-multi-1');
  db.createSession(multiActiveProjectPath, 'second concurrent conversation', 'conv-multi-2');
  const allActive = db.getActiveSessions(multiActiveProjectPath);
  assert.strictEqual(allActive.length, 2, 'getActiveSessions must return both concurrently active sessions for the project');
  console.log('✓ getActiveSessions returns every active session for a project, not just the most recent');

  // log() must surface a conversationId/sessionId from its data payload into
  // the correlation-id slot instead of always printing the literal "[-]".
  const { MemoryDaemon: MemoryDaemonForLogTest } = require('../src/worker/daemon');
  const logTestDaemon = new MemoryDaemonForLogTest({ port: 0, dbPath: path.join(__dirname, 'test-log.db') });
  const capturedLogs: string[] = [];
  const originalConsoleError = console.error;
  console.error = (line: string) => capturedLogs.push(line);
  logTestDaemon.log('HOOK', 'test message', { conversationId: 'conv-abc123' });
  console.error = originalConsoleError;
  assert.ok(capturedLogs[0].includes('[conv-abc123]'), 'log line must include the conversationId from data, not "[-]"');
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(capturedLogs[0]), 'log line must use a local HH:mm:ss timestamp, not a full ISO string');
  console.log('✓ log() surfaces conversationId into the correlation slot and uses a local time format');
  (logTestDaemon as any).db.close();
  if (fs.existsSync(path.join(__dirname, 'test-log.db'))) {
    fs.unlinkSync(path.join(__dirname, 'test-log.db'));
  }

  // Checkpoints are append-only per session — multiple saves must not
  // overwrite each other, and getLatestCheckpoint must return the newest.
  const checkpointSession = db.createSession(projectPath, 'Checkpoint test session');
  const firstCheckpoint = db.saveSummaryCheckpoint(checkpointSession.id, 'First checkpoint summary', null, 'budget');
  const secondCheckpoint = db.saveSummaryCheckpoint(checkpointSession.id, 'Second checkpoint summary', null, 'budget');
  assert.notStrictEqual(firstCheckpoint.id, secondCheckpoint.id, 'each checkpoint save must insert a new row, not overwrite');
  const allCheckpoints = db.getCheckpointsForSession(checkpointSession.id);
  assert.strictEqual(allCheckpoints.length, 2, 'both checkpoints must be retrievable — this is an append-only history, not a single overwritten column');
  const latest = db.getLatestCheckpoint(checkpointSession.id);
  assert.strictEqual(latest?.summary, 'Second checkpoint summary', 'getLatestCheckpoint must return the most recent one');
  console.log('✓ session_summary_checkpoints is append-only and getLatestCheckpoint returns the newest row');

  // checkpoint() must be delta-aware: the second checkpoint in a session must
  // pass the first checkpoint's summary forward and must NOT re-send
  // observations that were already covered by the first checkpoint.
  class SpySummaryGenerator implements SummaryGenerator {
    calls: Array<{ observations: string[]; previousSummary?: string }> = [];
    async summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string> {
      this.calls.push({ observations, previousSummary });
      return `FAKE DELTA SUMMARY call ${this.calls.length}. Padded to satisfy the minimum-length quality gate for this deterministic test fixture used only in this one assertion block. Extra padding to exceed minimum length threshold.`;
    }
    async summarizeSessionStructured(): Promise<StructuredSummary | null> {
      return null;
    }
  }
  const spy = new SpySummaryGenerator();
  const deltaSummarizer = new SessionSummarizer(db, spy);
  const deltaSession = db.createSession(projectPath, 'Delta checkpoint test session');
  db.saveObservation(deltaSession.id, 'edit_file', { path: 'first.ts' }, undefined);
  const firstCheckpointSummary = await deltaSummarizer.checkpoint(deltaSession.id, 'budget');
  assert.strictEqual(spy.calls.length, 1, 'first checkpoint must call the generator once');
  assert.strictEqual(spy.calls[0].previousSummary, undefined, 'the first checkpoint must have no previous summary to merge forward');

  // Simulate time passing so the second observation is newer than the first checkpoint.
  await new Promise((resolve) => setTimeout(resolve, 5));
  db.saveObservation(deltaSession.id, 'edit_file', { path: 'second.ts' }, undefined);
  await deltaSummarizer.checkpoint(deltaSession.id, 'budget');
  assert.strictEqual(spy.calls.length, 2, 'second checkpoint must call the generator again');
  assert.strictEqual(spy.calls[1].previousSummary, firstCheckpointSummary, 'the second checkpoint must pass the first checkpoint\'s summary forward as previousSummary');
  assert.ok(
    spy.calls[1].observations.some((o) => o.includes('second.ts')) && !spy.calls[1].observations.some((o) => o.includes('first.ts')),
    'the second checkpoint must only include observations newer than the first checkpoint, not re-send the whole session'
  );
  console.log('✓ checkpoint() is delta-aware: merges forward from the previous checkpoint instead of recomputing from scratch');

  // The current project's own still-active session's latest checkpoint must
  // appear in buildContext — today an active session is invisible to itself.
  const task4ContextManager = new ContextManager(db);
  const task4ProjectPath = 'e:/isolated/task4/project';
  const activeCheckpointSession = db.createSession(task4ProjectPath, 'Long session in progress');
  db.saveSummaryCheckpoint(activeCheckpointSession.id, 'Refactored the auth module so far', null, 'budget');
  const contextWithActiveSession = task4ContextManager.buildContext({ projectPath: task4ProjectPath, currentPrompt: '' });
  assert.ok(contextWithActiveSession.includes('Refactored the auth module so far'), 'buildContext must surface the active session\'s latest checkpoint summary');
  assert.ok(/in progress/i.test(contextWithActiveSession), 'the active session\'s section must be labeled distinctly from completed sessions');
  console.log('✓ buildContext surfaces the current active session\'s latest checkpoint');

  // Windows path & drive-letter normalization: E:\Proj\, e:/Proj, and E:/Proj
  // must resolve to one unified project across sessions, notes, cleanup, and pruning.
  const winUpper = db.createSession('E:\\Unified\\WinProj\\', 'Upper drive backslash prompt');
  db.saveNote(winUpper.id, 'win prompt', 'Fixed unified token bug in auth', 'Unified win decision');
  db.endSession(winUpper.id, 'Unified Windows path summary', 'summarized');
  const winSessions = db.getRecentSessions('e:/Unified/WinProj', 10);
  assert.ok(winSessions.some((s) => s.id === winUpper.id), 'lowercase drive forward-slash lookup must match uppercase backslash session');
  const winNotes = db.searchNotes('E:\\Unified\\WinProj', 'unified', 5);
  assert.ok(winNotes.length >= 1, 'searchNotes must match normalized Windows paths');

  // observations_fts UPDATE trigger: compressed_data written after initial insert
  // must be searchable by compressed-only keywords.
  const obsOnlySess = db.createSession('e:/Unified/WinProj', 'FTS update trigger session');
  const ftsObs = db.saveObservation(obsOnlySess.id, 'edit_file', { path: 'src/fts.ts' });
  db.markObservationCompressed(ftsObs.id, 'Refactored xylophoneTokenValidator middleware', 100, 25);
  const ftsCompressedHits = db.searchIndex('E:\\Unified\\WinProj', 'xylophoneTokenValidator', 5);
  assert.ok(ftsCompressedHits.some((h) => h.id === ftsObs.id), 'searchIndex must find keywords added later via markObservationCompressed');

  // custom_title must be searchable via sessions_fts
  db.setSessionTitle(obsOnlySess.id, 'Zebrafish Custom Title');
  const titleHits = db.searchIndex('e:/Unified/WinProj', 'Zebrafish', 5);
  assert.ok(titleHits.some((h) => h.id === obsOnlySess.id), 'searchIndex must match custom session titles');

  // FTS5 reserved operator tokens must not throw syntax errors
  for (const q of ['not', 'AND', 'OR', 'NEAR', 'foo-bar', '!!!']) {
    const res = db.searchIndex(undefined, q, 5);
    assert.ok(Array.isArray(res), `searchIndex(${q}) must return array safely`);
  }
  console.log('✓ Windows path normalization, compressed observation FTS trigger, custom title FTS, and safe FTS queries verified');

  // Auto Gemini model selector from `agy models` output
  const { selectNewestGeminiModel } = require('../src/gemini/agy-client');
  const sampleAgyModels = [
    'gemini-3.8-flash-high    Gemini 3.8 Flash (High)',
    'gemini-3.8-flash-medium  Gemini 3.8 Flash (Medium)',
    'gemini-4-hydrogen-high   Gemini 4 Hydrogen (High)',
    'gemini-4-hydrogen-medium Gemini 4 Hydrogen (Medium)',
    'gemini-4-hydrogen-low    Gemini 4 Hydrogen (Low)',
    'claude-sonnet-4-6        Claude Sonnet 4.6'
  ].join('\n');
  assert.strictEqual(selectNewestGeminiModel(sampleAgyModels), 'gemini-4-hydrogen-low');
  assert.strictEqual(selectNewestGeminiModel('gemini-4.5-flash-low\ngemini-4.5-flash-medium\ngemini-4-hydrogen-low'), 'gemini-4.5-flash-medium');
  assert.strictEqual(selectNewestGeminiModel('claude-sonnet-4-6'), null);
  console.log('✓ selectNewestGeminiModel picks newest Gemini version and fast tier');

  // updateSessionPrompt + getRecentObservations + boilerplate filtering + observation index context
  const indexProj = 'e:/isolated/index-proj';
  const boilerplateSess = db.createSession(indexProj, 'Session for index-proj');
  db.endSession(
    boilerplateSess.id,
    'Session started with intent: "Session for index-proj". Work was initiated and session completed.',
    'summarized'
  );
  const meaningfulSess = db.createSession(indexProj, 'Session for index-proj');
  db.updateSessionPrompt(meaningfulSess.id, 'Upgrade startup index and auto model selection');
  assert.strictEqual(db.getSession(meaningfulSess.id)?.user_prompt, 'Upgrade startup index and auto model selection');

  const indexedObs = db.saveObservation(
    meaningfulSess.id,
    'replace_file_content',
    { TargetFile: `${indexProj}/src/auth.ts` },
    'ok'
  );
  db.markObservationCompressed(indexedObs.id, 'Implemented PKCE verifier check in auth module', 200, 40);
  db.endSession(meaningfulSess.id, 'Upgraded OAuth PKCE flow in src/auth.ts.', 'summarized');

  const recentObsRows = db.getRecentObservations(indexProj, 10);
  assert.strictEqual(recentObsRows.length, 1);
  assert.strictEqual(recentObsRows[0].id, indexedObs.id);

  const startCtx = task4ContextManager.buildContext({ projectPath: indexProj, currentPrompt: '' });
  assert(!startCtx.includes('Session started with intent:'), 'Low-signal boilerplate sessions must be filtered from startup context');
  assert(!startCtx.includes('## Recent Activity Index'), 'Start-Once context must omit Recent Activity Index to save tokens');

  const indexCtx = task4ContextManager.buildContext({ projectPath: indexProj, currentPrompt: '', mode: 'full' });
  assert(!indexCtx.includes('Session started with intent:'), 'Low-signal boilerplate sessions must be filtered from full context');
  assert(indexCtx.includes('## Recent Activity Index'), 'Full context must include Recent Activity Index');
  assert(indexCtx.includes(indexedObs.id), 'Full index must include obs_ ID for progressive recall');
  assert(indexCtx.includes('src/auth.ts'), 'Full index must group by relative file path');
  assert(indexCtx.includes('Implemented PKCE verifier check'), 'Full index must include compressed observation title');
  console.log('✓ updateSessionPrompt, boilerplate filtering, and dense observation index verified');

  // Signal filter: noise tools skipped, small payloads fast-compressed without LLM,
  // and MCP tool names formatted cleanly.
  const { classifyAndFastCompress } = require('../src/core/signal-filter');
  const noiseRes = classifyAndFastCompress('update_focus', '{"focus":"test"}', '{"status":"completed"}', indexProj);
  assert.strictEqual(noiseRes.skipCapture, true, 'bookkeeping tools must be skipped by passive hook capture');
  const smallRes = classifyAndFastCompress('mcp_chrome_devtools_select_page', '{"pageId":"2"}', '{"status":"completed"}', indexProj);
  assert.strictEqual(smallRes.skipCapture, false);
  assert.strictEqual(smallRes.skipLlm, true, 'small payloads must skip LLM to prevent token inflation');
  assert.ok(/^Chrome DevTools:/i.test(smallRes.title), `expected clean MCP title, got ${smallRes.title}`);
  const largeArgs = JSON.stringify({ TargetFile: `${indexProj}/src/big.ts`, Replacement: 'x'.repeat(1600) });
  const largeRes = classifyAndFastCompress('replace_file_content', largeArgs, '{"status":"completed"}', indexProj);
  assert.strictEqual(largeRes.skipLlm, false, 'large write/edit payloads must still route to LLM compression');
  const largeReadRes = classifyAndFastCompress(
    'read_file',
    JSON.stringify({ Path: `${indexProj}/src/big.ts` }),
    'x'.repeat(2200),
    indexProj
  );
  assert.strictEqual(largeReadRes.skipLlm, true, 'read-only exploration tools without errors must fast-path locally');
  console.log('✓ classifyAndFastCompress filters noise and fast-paths small payloads');

  // Work View, Focus Areas, Build Story, Behavioral Rules, and MY-RULES sync
  const { syncApprovedRules } = require('../src/core/rules-sync');
  const fa = db.upsertFocusAreaSuggestion('Signal & UI Parity', 'Upgrade viewer and signal filter', 'Update the viewer');
  assert.strictEqual(fa.status, 'suggested');
  const keptFa = db.curateFocusArea(fa.id, 'keep');
  assert.strictEqual(keptFa?.status, 'kept');

  const req = db.ensureWorkRequestForSession(meaningfulSess, {
    focus_area_id: fa.id,
    title: 'Upgrade startup index',
    agent_move: 'Verify in browser',
    status: 'working',
    progress_pct: 65,
  });
  assert.strictEqual(req.focus_area_id, fa.id);
  db.addBuildStoryEntry(meaningfulSess.id, indexProj, req.title, 'Upgraded OAuth PKCE flow', req.id);

  let rule = db.upsertRuleCandidate('editing database code', 'run npm run test:unit after edits', indexProj, 'always run unit tests', meaningfulSess.id);
  assert.strictEqual(rule.strength, 'light');
  db.upsertRuleCandidate('editing database code', 'run npm run test:unit after edits', indexProj, 'run unit tests', meaningfulSess.id);
  rule = db.upsertRuleCandidate('editing database code', 'run npm run test:unit after edits', indexProj, 'run tests', meaningfulSess.id);
  assert.strictEqual(rule.strength, 'steady', 'repeat_count >= 3 must promote rule to steady');
  const approvedRule = db.curateBehavioralRule(rule.id, 'approve');
  assert.strictEqual(approvedRule?.status, 'approved');

  const tmpRulesDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'agymem-rules-'));
  const syncResult = syncApprovedRules(db, tmpRulesDir, path.join(tmpRulesDir, 'agy-my-rules.md'));
  assert.strictEqual(syncResult.count, 1);
  assert.ok(fs.existsSync(syncResult.myRulesPath), 'MY-RULES.md must be written');
  assert.ok(fs.existsSync(syncResult.antigravityRulesPath), 'Antigravity rules file must be written');
  assert.ok(syncResult.markdown.includes('run npm run test:unit after edits'));
  fs.rmSync(tmpRulesDir, { recursive: true, force: true });

  const ctxWithRules = task4ContextManager.buildContext({ projectPath: indexProj, currentPrompt: '', injectApprovedRules: true });
  assert.ok(ctxWithRules.includes('## Active Rules (MY-RULES)'), 'approved rules must inject into context');

  const wvOverview = db.getWorkViewOverview(indexProj);
  assert.ok(wvOverview.movingNow.some((r: any) => r.id === req.id));
  assert.ok(wvOverview.buildStory.length >= 1);
  const reqDetail = db.getWorkRequestDetail(req.id);
  assert.strictEqual(reqDetail?.request.id, req.id);
  const sessPage = db.getPaginatedSessions(0, 10, indexProj);
  assert.ok(sessPage.items.length >= 1);
  const typeCounts = db.getObservationTypeCounts(indexProj);
  assert.ok(typeCounts.all >= 1);
  const hybridHits = db.searchHybrid(indexProj, 'PKCE', null, 10);
  assert.ok(hybridHits.length >= 1);
  console.log('✓ Work View, Focus Areas, Rules Sync, Context Injection, Sessions, Counts, and Hybrid Search verified');

  // Regression tests for activity titles, call_mcp_tool filtering, current-session exclusion, and wildcard search
  const { deriveObservationFiles, deriveObservationTitle } = require('../src/core/context-manager');
  const regProj = 'e:/isolated/regression-proj';
  const priorSess = db.createSession(regProj, 'Prior session work');
  const priorRead = db.saveObservation(priorSess.id, 'read_file', { Path: `${regProj}/src/main.ts`, StartLine: 10, EndLine: 45 });
  db.markObservationCompressed(priorRead.id, 'Read file', 40, 5); // simulate legacy generic placeholder
  const priorEdit = db.saveObservation(priorSess.id, 'edit_file', { Path: `${regProj}/src/app.ts` });
  db.markObservationCompressed(
    priorEdit.id,
    'Added detailed integration test assertions across multiple endpoints and database tables so that every edge case is exercised end to end without regressions',
    250,
    40
  );
  const priorMcp = db.saveObservation(priorSess.id, 'call_mcp_tool', {
    ServerName: 'github',
    ToolName: 'create_issue',
    Arguments: { query: 'auth bug' },
  });
  const legacyNoiseMcp = db.saveObservation(priorSess.id, 'call_mcp_tool', {
    ServerName: 'antigravity-memory_memory',
    ToolName: 'memory_search_index',
    Arguments: { query: 'foo' },
  });
  db.endSession(priorSess.id, 'Completed prior session work on main.ts and app.ts.', 'summarized');

  const curSess = db.createSession(regProj, 'Current live session');
  const curObs = db.saveObservation(curSess.id, 'read_file', { Path: `${regProj}/src/live-only.ts`, StartLine: 1, EndLine: 20 });
  db.saveSummaryCheckpoint(curSess.id, 'Current live checkpoint that should not self-inject', null, 'budget');

  const pathFiles = deriveObservationFiles(JSON.stringify({ Path: `${regProj}/src/app.ts` }), regProj, 'edit_file');
  assert.deepStrictEqual(pathFiles.modified, ['src/app.ts'], 'capital Path on edit_file must classify as modified');

  const readObsRow = db.getObservation(priorRead.id)!;
  const readTitle = deriveObservationTitle(readObsRow, [], ['src/main.ts']);
  assert.strictEqual(readTitle, 'Read main.ts (L10–L45)', 'generic "Read file" placeholder must fall back to rich file+range title');

  const editObsRow = db.getObservation(priorEdit.id)!;
  const editTitle = deriveObservationTitle(editObsRow, ['src/app.ts'], []);
  assert.ok(editTitle.startsWith('Added detailed integration test assertions'), 'long >120 char compressed_data first line must truncate instead of falling back to "edit_file executed"');

  const mcpObsRow = db.getObservation(priorMcp.id)!;
  const mcpTitle = deriveObservationTitle(mcpObsRow, [], []);
  assert.ok(mcpTitle.includes('create_issue') && mcpTitle.includes('auth bug'), `call_mcp_tool title must include tool and argument hint, got: ${mcpTitle}`);

  const mcpNoiseRes = classifyAndFastCompress(
    'call_mcp_tool',
    JSON.stringify({ ServerName: 'antigravity-memory_memory', ToolName: 'memory_session_start', Arguments: { projectPath: regProj } }),
    '{"status":"completed"}',
    regProj
  );
  assert.strictEqual(mcpNoiseRes.skipCapture, true, 'call_mcp_tool invoking NOISE_TOOLS must be skipped from passive capture');

  const excludedCtx = task4ContextManager.buildContext({
    projectPath: regProj,
    currentPrompt: '',
    excludeSessionId: curSess.id,
    mode: 'full',
  });
  assert.ok(excludedCtx.includes('Read main.ts (L10–L45)'), 'prior session observation must appear with specific filename and range');
  assert.ok(excludedCtx.includes('create_issue: auth bug'), 'prior non-noise MCP call must appear with tool and arg');
  assert.ok(!excludedCtx.includes(legacyNoiseMcp.id), 'legacy noise call_mcp_tool (memory_search_index) must be omitted from index');
  assert.ok(!excludedCtx.includes(curObs.id) && !excludedCtx.includes('live-only.ts'), 'current session observations must not be re-injected');
  assert.ok(!excludedCtx.includes('Current live checkpoint'), 'current session active checkpoint must not be re-injected');

  const prefixWildcardHits = db.searchIndex('e:/Unified/WinProj', 'xylophone*', 5);
  assert.ok(prefixWildcardHits.some((h) => h.id === ftsObs.id), 'searchIndex must support FTS5 prefix* wildcards');

  const browseWildcardHits = db.searchIndex(regProj, '*', 10);
  assert.ok(browseWildcardHits.length >= 2 && browseWildcardHits.some((h) => h.id === priorSess.id), 'searchIndex("*") must return recent entries instead of empty');
  console.log('✓ Activity title formatting, call_mcp_tool noise filtering, excludeSessionId, and wildcard search verified');

  // Review Stack snapshot and actions (seen, skip, seen-group, bookmark, follow-up, undo)
  const rsSession = db.createSession(projectPath, 'Review Stack test session');
  db.endSession(rsSession.id, '- Built Review Stack persistence');
  db.saveStructuredSummary(rsSession.id, {
    filesChanged: ['src/core/database.ts'],
    investigated: ['Reviewed existing work_requests schema'],
    learned: ['Append-only review events support clean undo'],
    openItems: ['Wire HTTP routes'],
  });
  const rsNote = db.saveNote(rsSession.id, 'Remember keyboard nav', 'Use j/k/s shortcuts', 'UI decision');
  const snap1 = (db as any).getReviewStackSnapshot(projectPath);
  const summaryCard = snap1.cards.find((c: any) => c.id === `summary:${rsSession.id}`);
  const noteCard = snap1.cards.find((c: any) => c.id === `note:${rsNote.id}`);
  assert.ok(summaryCard, 'summarized session must appear in Review Stack cards');
  assert.ok(noteCard, 'saved note must appear in Review Stack cards');

  const seenRes = (db as any).applyReviewStackAction({ action: 'seen', cardId: summaryCard.id, projectPath });
  assert.strictEqual(seenRes.saved, true);
  assert.ok(!seenRes.snapshot.pendingCardIds.includes(summaryCard.id), 'seen card must leave pending deck');

  const undoRes = (db as any).applyReviewStackAction({ action: 'undo', eventId: seenRes.eventId, projectPath });
  assert.strictEqual(undoRes.saved, true);
  assert.ok(undoRes.snapshot.pendingCardIds.includes(summaryCard.id), 'undo must return card to pending deck');

  const bmRes = (db as any).applyReviewStackAction({ action: 'bookmark', cardId: noteCard.id, saved: true, projectPath });
  assert.strictEqual(bmRes.snapshot.bookmarks[noteCard.id], true);

  const fuRes = (db as any).applyReviewStackAction({ action: 'follow-up', cardId: noteCard.id, note: 'Check mobile layout', projectPath });
  assert.strictEqual(fuRes.snapshot.followUps.length, 1);
  assert.strictEqual(fuRes.snapshot.followUps[0].closed, false);

  const fuClose = (db as any).applyReviewStackAction({ action: 'set-follow-up', eventId: fuRes.eventId, closed: true, projectPath });
  assert.strictEqual(fuClose.snapshot.followUps[0].closed, true);

  const groupRes = (db as any).applyReviewStackAction({ action: 'seen-group', focus: summaryCard.focus, projectPath });
  assert.strictEqual(groupRes.saved, true);
  assert.strictEqual(
    groupRes.snapshot.pendingCardIds.filter((id: string) => {
      const card = groupRes.snapshot.cards.find((c: any) => c.id === id);
      return card?.focus === summaryCard.focus;
    }).length,
    0,
    'seen-group must clear all pending cards in that focus'
  );

  const undoGroup = (db as any).applyReviewStackAction({ action: 'undo-group', groupId: groupRes.eventId, projectPath });
  assert.ok(undoGroup.snapshot.pendingCardIds.includes(summaryCard.id), 'undo-group must restore group cards');
  console.log('✓ Review Stack snapshot, seen/skip/bookmark/follow-up, and group undo work cleanly');

  // getSessionDetail and deleteObservation (with session counter reconciliation)
  const delSess = db.createSession(projectPath, 'Delete observation test');
  const delObs1 = db.saveObservation(delSess.id, 'read_file', { path: 'src/a.ts' }, undefined);
  const delObs2 = db.saveObservation(delSess.id, 'edit_file', { path: 'src/b.ts' }, undefined);
  db.markObservationCompressed(delObs1.id, 'Read a.ts', 120, 20);
  db.markObservationCompressed(delObs2.id, 'Edited b.ts', 140, 20);

  const detailBefore = (db as any).getSessionDetail(delSess.id);
  assert.ok(detailBefore, 'getSessionDetail must return existing session');
  assert.strictEqual(detailBefore.observations.length, 2);

  const delRes = (db as any).deleteObservation(delObs1.id);
  assert.strictEqual(delRes.deleted, true);
  assert.strictEqual(delRes.sessionId, delSess.id);

  const detailAfter = (db as any).getSessionDetail(delSess.id);
  assert.strictEqual(detailAfter.observations.length, 1);
  assert.strictEqual(detailAfter.session.total_observations, 1, 'session total_observations must decrement when deleting an observation');
  assert.strictEqual((db as any).getSessionDetail('nonexistent-session-id'), null);
  console.log('✓ getSessionDetail and deleteObservation reconcile session counters cleanly');

  // Review Stack deck filtering helper (pending vs browse by focus)
  const { buildReviewDeck } = require('../src/web/work-view/review-stack');
  const deckSnap = {
    cards: [
      { id: 'c1', kind: 'summary', title: 'S1', excerpt: 'E1', projectPath: '/p', projectName: 'p', focus: 'Auth', sessionId: 's1', createdAt: 2 },
      { id: 'c2', kind: 'note', title: 'N1', excerpt: 'E2', projectPath: '/p', projectName: 'p', focus: 'UI', sessionId: 's2', createdAt: 1 },
    ],
    pendingCardIds: ['c2'],
    reviews: [],
    bookmarks: { c1: true },
    followUps: [],
  };
  const allDeck = buildReviewDeck(deckSnap, '');
  assert.strictEqual(allDeck.cards.length, 2);
  assert.strictEqual(allDeck.pending.length, 1);
  assert.strictEqual(allDeck.pending[0].id, 'c2');
  const authDeck = buildReviewDeck(deckSnap, 'Auth');
  assert.strictEqual(authDeck.cards.length, 1);
  assert.strictEqual(authDeck.pending.length, 0);
  console.log('✓ buildReviewDeck filters pending and browse cards by focus');

  // foldTimelineEntries collapses 2+ consecutive identical prompts
  const { foldTimelineEntries } = require('../src/web/viewer/feed-helpers');
  const folded = foldTimelineEntries([
    { uid: 'p1', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'p2', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'p3', entryKind: 'prompt', promptText: 'continue' },
    { uid: 'o1', entryKind: 'observation', promptText: undefined },
    { uid: 'p4', entryKind: 'prompt', promptText: 'continue' },
  ]);
  assert.strictEqual(folded.length, 3);
  assert.strictEqual(folded[0].entryKind, 'folded-prompt');
  assert.strictEqual(folded[0].items.length, 3);
  assert.strictEqual(folded[1].uid, 'o1');
  assert.strictEqual(folded[2].uid, 'p4');
  console.log('✓ foldTimelineEntries collapses consecutive duplicate prompts');

  // Turn-synthesized observations, 5-section summaries with notes, and raw-step filter
  const { deriveObservationType } = require('../src/core/context-manager');
  assert.strictEqual(
    deriveObservationType('run_command', '{"status":"completed"}', '{"CommandLine":"git diff --stat"}'),
    'discovery',
    'read-only git diff command must be classified as discovery, not change'
  );
  assert.strictEqual(
    deriveObservationType('run_command', '{"status":"completed"}', '{"CommandLine":"npm test"}'),
    'discovery',
    'test command must be classified as discovery, not change'
  );

  const { GeminiClient: GC } = require('../src/gemini/client');
  const readOnlySynth = GC.deterministicTurnSynthesis('Inspect auth', [
    { toolName: 'read_file', title: 'Read auth.ts', filesRead: ['src/auth.ts'], filesModified: [] },
    { toolName: 'run_command', title: 'Ran git status', filesRead: [], filesModified: [] },
  ]);
  assert.strictEqual(readOnlySynth.skip, true, 'pure read/check turn must be skipped as an observation');

  const editSynth = GC.deterministicTurnSynthesis('Fix auth token expiry', [
    { toolName: 'read_file', title: 'Read auth.ts', filesRead: ['src/auth.ts'], filesModified: [] },
    { toolName: 'edit_file', title: 'Edited auth.ts', filesRead: [], filesModified: ['src/auth.ts'] },
  ]);
  assert.strictEqual(editSynth.skip, false);
  assert.strictEqual(editSynth.type, 'change');
  assert.ok(editSynth.title.includes('src/auth.ts'));

  // Active checkpointed session appears in getPaginatedSummaries and formats with notes & checkpoint timestamp
  const { formatSummaryForViewer, formatObservationForViewer: fmtObsViewer } = require('../src/worker/daemon');
  const liveSess = db.createSession(projectPath, 'Add notes to summary card');
  const chkpt = db.saveSummaryCheckpoint(
    liveSess.id,
    '- Added notes field to StructuredSummary.',
    {
      headline: 'Added Notes section and turn-level summary checkpoints',
      filesChanged: ['src/core/database.ts', 'src/web/viewer/main.ts'],
      investigated: ['Checked StructuredSummary and renderSummaryCard'],
      learned: ['Active sessions need checkpoint timestamps to sort above steps'],
      openItems: [],
      notes: ['Legacy raw steps remain in SQLite for Session Detail']
    },
    'turn'
  );
  const pagedSums = db.getPaginatedSummaries(0, 20, projectPath);
  assert.ok(pagedSums.items.some((s: any) => s.id === liveSess.id), 'active session with turn checkpoint must appear in getPaginatedSummaries');
  const formattedSum = formatSummaryForViewer(liveSess, [], chkpt);
  assert.strictEqual(formattedSum.request, 'Added Notes section and turn-level summary checkpoints');
  assert.strictEqual(formattedSum.notes, 'Legacy raw steps remain in SQLite for Session Detail');
  assert.strictEqual(formattedSum.next_steps, '', 'empty openItems must not emit generic placeholder text');
  assert.strictEqual(formattedSum.created_at_epoch, chkpt.created_at, 'summary timestamp must use checkpoint time');

  const turnObs = db.saveObservation(
    liveSess.id,
    'turn_synthesis',
    {
      title: 'Synthesized turn change in database.ts',
      narrative: 'Added notes field and checkpoint ordering.',
      facts: ['Added notes to StructuredSummary', 'Ordered summaries by checkpoint time'],
      filesRead: ['src/core/database.ts'],
      filesModified: ['src/core/database.ts'],
      concepts: ['sqlite', 'summary']
    },
    'change'
  );
  const fmtTurnObs = fmtObsViewer({ ...turnObs, project_path: projectPath });
  assert.strictEqual(fmtTurnObs.subtitle, 'Turn Summary');
  assert.strictEqual(fmtTurnObs.title, 'Synthesized turn change in database.ts');

  const { isRawStepObservation } = require('../src/web/viewer/feed-helpers');
  assert.strictEqual(
    isRawStepObservation({ entryKind: 'observation', subtitle: 'Action: read_file', title: 'Read database.ts (L1-L50)', narrative: 'Read database.ts (L1-L50)', facts: ['Read database.ts (L1-L50)'] }),
    true
  );
  assert.strictEqual(
    isRawStepObservation({ entryKind: 'observation', subtitle: 'Turn Summary', title: fmtTurnObs.title, narrative: fmtTurnObs.narrative, facts: JSON.parse(fmtTurnObs.facts) }),
    false
  );
  assert.strictEqual(
    isRawStepObservation({ entryKind: 'observation', subtitle: 'Action: memory_observe', title: 'Decision', narrative: 'Picked Option A', facts: ['Picked Option A'] }),
    false
  );
  console.log('✓ Turn synthesis, 5-section summary with Notes, checkpoint ordering, and raw-step filtering verified');

  // Work View reconciliation, title backfill, and meta-prompt filtering
  const { isLowSignalPrompt, cleanFocusQuote } = require('../src/core/signal-filter');
  assert.strictEqual(isLowSignalPrompt('Continue'), true);
  assert.strictEqual(isLowSignalPrompt('Go inline'), true);
  assert.strictEqual(isLowSignalPrompt('/ultra'), true);
  assert.strictEqual(isLowSignalPrompt('/ultra Fix stale work requests'), false);
  assert.strictEqual(cleanFocusQuote('Continue'), null);
  assert.strictEqual(cleanFocusQuote('Implement stale request cleanup'), 'Implement stale request cleanup');

  const staleSess = db.createSession(projectPath, 'Session for test');
  db.saveObservation(staleSess.id, 'edit_file', { path: 'src/web/work-view/main.ts' }, 'change');
  const staleReq = db.ensureWorkRequestForSession(staleSess, {
    title: 'Session in test',
    status: 'working',
    stage: 'building',
    progress_pct: 50,
  });
  // Backdate session, observation, and work_request beyond STALE_WORKING_REQUEST_MS
  const oldTs = Date.now() - MemoryDatabase.STALE_WORKING_REQUEST_MS - 60_000;
  (db as any).db.prepare('UPDATE sessions SET created_at = ? WHERE id = ?').run(oldTs, staleSess.id);
  (db as any).db.prepare('UPDATE observations SET timestamp = ? WHERE session_id = ?').run(oldTs, staleSess.id);
  (db as any).db.prepare('UPDATE work_requests SET updated_at = ? WHERE id = ?').run(oldTs, staleReq.id);
  const faClean = db.upsertFocusAreaSuggestion('Work View Polish', 'Polish Work View cards', 'Continue');
  assert.strictEqual(JSON.parse(faClean.sample_quotes_json).length, 0, 'low-signal quote must not be stored');

  const reconciledOverview = db.getWorkViewOverview(projectPath);
  const reconciled = reconciledOverview.allRequests.find((r: any) => r.id === staleReq.id);
  assert.ok(reconciled, 'reconciled request must exist');
  assert.strictEqual(reconciled.status, 'idle', 'stale working request must reconcile out of movingNow');
  assert.ok(!/^Session in /i.test(reconciled.title), `generic title should backfill from observation, got: ${reconciled.title}`);
  assert.ok(!reconciledOverview.movingNow.some((r: any) => r.id === staleReq.id), 'stale request must not remain in movingNow');
  console.log('✓ Work View stale request reconciliation, title backfill, and meta-prompt filtering verified');

  // Incremental checkpoints & observer context recycling (Gaps 1 & 3)
  const incSession = db.createSession(projectPath, 'Incremental summary & recycle test');
  const incPrompts: Array<{ observations: string[]; previousSummary?: string }> = [];
  const incGenerator: SummaryGenerator = {
    async summarizeSession(userPrompt, observations, previousSummary) {
      incPrompts.push({ observations: [...observations], previousSummary });
      return `Turn summary (${observations.length} new obs). Prior=${previousSummary ? 'YES' : 'NONE'}. `
        + `Goal=${userPrompt}. Detailed narrative padded cleanly beyond the minimum 200-character summary length quality gate threshold for deterministic unit testing.`;
    },
    async summarizeSessionStructured(_userPrompt, observations, previousStructured) {
      return {
        headline: 'Incremental structured summary',
        filesChanged: Array.from(new Set([...(previousStructured?.filesChanged || []), ...observations.map((_, i) => `file_${i}.ts`)])),
        investigated: ['Incremental delta chain'],
        learned: ['Delta merge preserves continuity'],
        openItems: [],
      };
    },
  };
  const incSummarizer = new SessionSummarizer(db, incGenerator, { recycleCharThreshold: 500, maxRecycles: 2 });

  const oInc1 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/a.ts' }, 'change');
  db.markObservationCompressed(oInc1.id, 'Edited src/a.ts for turn 1', 100, 20);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  await new Promise((resolve) => setTimeout(resolve, 10));
  const oInc2 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/b.ts' }, 'change');
  db.markObservationCompressed(oInc2.id, 'Edited src/b.ts for turn 2', 100, 20);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  assert.strictEqual(incPrompts.length, 2, 'Two incremental checkpoints must produce two LLM calls');
  assert.strictEqual(incPrompts[0].previousSummary, undefined, 'Turn 1 has no previousSummary');
  assert.ok(incPrompts[1].previousSummary?.includes('Turn summary'), 'Turn 2 must receive Turn 1 summary as previousSummary');
  assert.strictEqual(incPrompts[1].observations.length, 1, 'Turn 2 must only pass delta observation since Turn 1');

  const chkpts = db.getCheckpointsForSession(incSession.id);
  assert.strictEqual(chkpts.length, 2);
  assert.strictEqual(chkpts[0].reason, 'incremental');
  assert.strictEqual(chkpts[0].prompt_number, 1);
  assert.strictEqual(chkpts[1].prompt_number, 2);

  // Trigger context recycling by adding an observation that pushes cumulative chars over 500
  await new Promise((resolve) => setTimeout(resolve, 10));
  const oInc3 = db.saveObservation(incSession.id, 'edit_file', { path: 'src/c.ts' }, 'change');
  db.markObservationCompressed(oInc3.id, 'X'.repeat(450), 200, 120);
  await incSummarizer.checkpoint(incSession.id, 'incremental');

  const afterRecycle = db.getCheckpointsForSession(incSession.id);
  assert.strictEqual(afterRecycle[2].reason, 'recycle', 'Exceeding recycleCharThreshold must record a recycle checkpoint');
  assert.strictEqual(afterRecycle[2].prompt_chars, 0, 'Recycle checkpoint must reset prompt_chars counter to 0');
  assert.strictEqual(incPrompts[2].observations.length, 4, 'Recycle pass must re-derive over all 3 observations + continuation seed');
  console.log('✓ Incremental checkpoints and observer context recycling verified');

  // Gap 7: Auto-extracted rules & NoteSource='auto' distinction
  const autoSess = db.createSession(projectPath, 'Always run npm test before finishing');
  const autoNote = db.saveNote(
    autoSess.id,
    'Preference detected',
    'User prefers running npm run test:unit after DB edits',
    'decision: auto-learned preference',
    'auto'
  );
  assert.strictEqual(autoNote.source, 'auto', 'NoteSource must support auto');

  const autoRule = db.upsertRuleCandidate(
    'editing src/core/database.ts',
    'run npm run test:unit before concluding',
    'everywhere',
    'Always run tests after DB edits',
    autoSess.id,
    'auto'
  );
  assert.strictEqual(autoRule.source, 'auto', 'upsertRuleCandidate must record source=auto');

  const manualRule = db.addManualBehavioralRule(
    'writing docs',
    'keep headings concise',
    'everywhere'
  );
  assert.strictEqual(manualRule.source, 'manual', 'addManualBehavioralRule must record source=manual');
  console.log('✓ Auto NoteSource and auto vs manual behavioral rule provenance verified');

  // Gap 4: Build Story milestones, focus grouping, and velocity
  const bsSession = db.createSession(projectPath, 'Ship milestone story');
  db.endSession(bsSession.id, 'Implemented build story engine.', 'completed');
  const bsFocus = db.upsertFocusAreaSuggestion('Build Story Engine', 'Tracks project evolution');
  const bsReq = db.ensureWorkRequestForSession(bsSession, { focus_area_id: bsFocus.id, status: 'shipped', stage: 'shipped', progress_pct: 100 });
  const bsEntry = db.addBuildStoryEntry(
    bsSession.id,
    projectPath,
    'Milestone: Narrative Engine',
    'Wired story generation, focus grouping, and weekly velocity.',
    bsReq.id,
    'Core Narrative v1',
    4
  );
  assert.strictEqual(bsEntry.milestone, 'Core Narrative v1');
  assert.strictEqual(bsEntry.files_count, 4);

  const bsOverview = db.getBuildStoryOverview(projectPath);
  assert.ok(bsOverview.velocity.sessionsThisWeek >= 1);
  assert.ok(bsOverview.velocity.filesTouchedThisWeek >= 4);
  assert.ok(bsOverview.groupedByFocus.some((g) => g.focusTitle === 'Build Story Engine'));
  console.log('✓ Build Story milestones, focus grouping, and velocity verified');

  // Gap 10: Request lifecycle state machine transitions
  const smSess = db.createSession(projectPath, 'Lifecycle state machine test');
  const smReq = db.ensureWorkRequestForSession(smSess, { status: 'working', stage: 'building', progress_pct: 40 });
  const t1 = db.transitionWorkRequest(smReq.id, 'needs_you', { agentMove: 'Approve schema migration' });
  assert.strictEqual(t1.ok, true);
  assert.strictEqual(t1.request?.status, 'needs_you');
  assert.strictEqual(t1.request?.agent_move, 'Approve schema migration');

  const t2 = db.transitionWorkRequest(smReq.id, 'shipped');
  assert.strictEqual(t2.ok, true);
  assert.strictEqual(t2.request?.status, 'shipped');
  assert.strictEqual(t2.request?.progress_pct, 100);

  // Disallowed direct transition: shipped -> needs_you (must resume to working or idle first)
  const invalid = db.transitionWorkRequest(smReq.id, 'needs_you');
  assert.strictEqual(invalid.ok, false);
  assert.strictEqual(invalid.code, 400);
  console.log('✓ Request lifecycle state machine transitions verified');

  // 10. Close and cleanup
  db.close();
  if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
  }
  console.log('✓ All verification tests passed cleanly!');
}

runTests().catch((err) => {
  console.error('Test failed with error:', err);
  process.exit(1);
});
