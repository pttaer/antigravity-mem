import { CheckpointReason, MemoryDatabase, StructuredSummary, SummaryCheckpoint } from '../core/database';
import { SummaryGenerator } from './client';

const MIN_SUMMARY_LENGTH = 200; // characters
const MAX_RETRIES = 2;

export interface SummarizerOptions {
  recycleCharThreshold?: number;
  maxRecycles?: number;
}

export class SessionSummarizer {
  static readonly DEFAULT_RECYCLE_CHAR_THRESHOLD = 300_000;
  static readonly DEFAULT_MAX_RECYCLES = 3;

  private recycleCharThreshold: number;
  private maxRecycles: number;

  constructor(
    private db: MemoryDatabase,
    private gemini: SummaryGenerator,
    options: SummarizerOptions = {}
  ) {
    this.recycleCharThreshold = options.recycleCharThreshold
      ?? (Number(process.env.ANTIGRAVITY_MEM_RECYCLE_CHARS) || SessionSummarizer.DEFAULT_RECYCLE_CHAR_THRESHOLD);
    this.maxRecycles = options.maxRecycles
      ?? (Number(process.env.ANTIGRAVITY_MEM_MAX_RECYCLES) || SessionSummarizer.DEFAULT_MAX_RECYCLES);
  }

  private buildTextsForWindow(
    sessionId: string,
    sinceTimestamp: number,
    extraContext: string[] = []
  ): { compressedTexts: string[]; promptChars: number } {
    const observations = this.db.getObservationsForSession(sessionId).filter((o) => o.timestamp > sinceTimestamp);
    const compressed = observations.filter((o) => o.status === 'compressed' && o.compressed_data);
    const pendingOrRaw = observations.filter((o) => !o.compressed_data && (o.function_name || o.function_result));
    const notes = this.db.getNotesForSession(sessionId).filter((n) => n.timestamp > sinceTimestamp);

    const compressedTexts: string[] = [
      ...compressed.map((o) => o.compressed_data as string),
      ...pendingOrRaw.map((o) => {
        const details = o.function_result || o.function_args || '';
        return `${o.function_name}: ${details.slice(0, 300)}`;
      }),
      ...extraContext
    ];

    for (const note of notes) {
      const parts: string[] = [];
      if (note.user_prompt) parts.push(`User asked: ${note.user_prompt}`);
      if (note.ai_response) parts.push(`AI did: ${note.ai_response}`);
      if (note.annotation) parts.push(`Note: ${note.annotation}`);
      if (parts.length > 0) compressedTexts.push(parts.join('. '));
    }

    const promptChars = compressedTexts.reduce((sum, t) => sum + t.length, 0);
    return { compressedTexts, promptChars };
  }

  private async computeSummary(
    sessionId: string,
    sinceCheckpoint?: SummaryCheckpoint,
    extraContext: string[] = []
  ): Promise<{ summary: string; userPrompt: string; compressedTexts: string[]; previousStructured: StructuredSummary | null; promptChars: number } | { fallback: string }> {
    const session = this.db.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);

    const sinceTimestamp = sinceCheckpoint?.created_at ?? 0;
    const { compressedTexts, promptChars } = this.buildTextsForWindow(sessionId, sinceTimestamp, extraContext);
    console.error('[Summarizer] Session', sessionId, {
      snippets: compressedTexts.length,
      sinceTimestamp
    });

    if (compressedTexts.length === 0) {
      if (sinceCheckpoint) {
        console.error('[Summarizer] No new observations or notes since last checkpoint; reusing prior summary', sessionId);
        return {
          summary: sinceCheckpoint.summary,
          userPrompt: session.user_prompt || 'Coding session',
          compressedTexts: [],
          previousStructured: sinceCheckpoint.summary_json ? JSON.parse(sinceCheckpoint.summary_json) : null,
          promptChars: 0
        };
      }
      console.error('[Summarizer] No observations or notes for session', sessionId);
      const fallback = `Session started with intent: "${session.user_prompt || 'Development task'}". Work was initiated and session completed.`;
      return { fallback };
    }

    const userPrompt = session.user_prompt || 'Coding session';
    const previousSummaryText = sinceCheckpoint?.summary;
    const previousStructured: StructuredSummary | null = sinceCheckpoint?.summary_json ? JSON.parse(sinceCheckpoint.summary_json) : null;

    let summary = '';
    try {
      summary = await this.gemini.summarizeSession(userPrompt, compressedTexts, previousSummaryText);
    } catch (err: any) {
      console.error('[Summarizer] summarizeSession failed, will fall back to a deterministic summary:', err?.message || err);
    }
    console.error('[Summarizer] Initial summary', {
      sessionId,
      summaryLength: summary.length
    });

    // Quality guardrail: retry if summary is too short (including empty, from a failure above)
    let retries = 0;
    while (summary.length < MIN_SUMMARY_LENGTH && retries < MAX_RETRIES) {
      retries++;
      console.error('[Summarizer] Summary too short, retrying', {
        attempt: retries,
        currentLength: summary.length,
        minRequired: MIN_SUMMARY_LENGTH
      });
      try {
        summary = await this.gemini.summarizeSession(
          `${userPrompt} (IMPORTANT: provide a detailed, comprehensive summary — the previous attempt was too brief)`,
          compressedTexts,
          previousSummaryText
        );
      } catch (err: any) {
        console.error('[Summarizer] Retry attempt failed:', err?.message || err);
      }
      console.error('[Summarizer] Retry result', {
        attempt: retries,
        summaryLength: summary.length
      });
    }

    if (summary.length < MIN_SUMMARY_LENGTH) {
      console.error('[Summarizer] Summary still short after retries, enriching with observation data');
      summary = this.enrichShortSummary(summary, session.user_prompt, compressedTexts);
    }

    console.error('[Summarizer] Final summary', {
      sessionId,
      summaryLength: summary.length,
      retries
    });

    return {
      summary,
      userPrompt,
      compressedTexts,
      previousStructured,
      promptChars: promptChars + (previousSummaryText?.length || 0)
    };
  }

  async summarize(sessionId: string, extraContext: string[] = []): Promise<string> {
    const latestCheckpoint = this.db.getLatestCheckpoint(sessionId);
    const session = this.db.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);

    const sinceTimestamp = latestCheckpoint?.created_at ?? 0;
    const preWindow = this.buildTextsForWindow(sessionId, sinceTimestamp, extraContext);
    const previousStructured: StructuredSummary | null = latestCheckpoint?.summary_json
      ? (() => { try { return JSON.parse(latestCheckpoint.summary_json); } catch { return null; } })()
      : null;
    const userPrompt = session.user_prompt || 'Coding session';

    const structuredPromise = preWindow.compressedTexts.length > 0
      ? this.gemini.summarizeSessionStructured(userPrompt, preWindow.compressedTexts, previousStructured).catch((err: any) => {
          console.error('[Summarizer] Structured summary failed, continuing without it:', err?.message || err);
          return null;
        })
      : Promise.resolve(previousStructured);

    const [result, structured] = await Promise.all([
      this.computeSummary(sessionId, latestCheckpoint, extraContext),
      structuredPromise,
    ]);

    if ('fallback' in result) {
      this.db.endSession(sessionId, result.fallback, 'summarized');
      return result.fallback;
    }
    const { summary } = result;
    this.db.endSession(sessionId, summary, 'summarized');
    if (structured) this.db.saveStructuredSummary(sessionId, structured);
    else if (previousStructured) this.db.saveStructuredSummary(sessionId, previousStructured);
    return summary;
  }

  async checkpoint(sessionId: string, reason: CheckpointReason, extraContext: string[] = []): Promise<string> {
    const latestCheckpoint = this.db.getLatestCheckpoint(sessionId);
    const charStats = this.db.getCheckpointCharStats(sessionId);
    const sinceTs = latestCheckpoint?.created_at ?? 0;
    const window = this.buildTextsForWindow(sessionId, sinceTs, extraContext);
    const projectedChars = charStats.charsSinceReset + window.promptChars + (latestCheckpoint?.summary?.length || 0);

    let effectiveReason: CheckpointReason = reason;
    let baselineCheckpoint: SummaryCheckpoint | undefined = latestCheckpoint;
    let seedExtraContext = extraContext;

    if (projectedChars >= this.recycleCharThreshold) {
      if (charStats.recycleCount >= this.maxRecycles) {
        console.error('[Summarizer] Max observer recycles reached; pausing incremental summarization', {
          sessionId,
          recycleCount: charStats.recycleCount,
          projectedChars
        });
        return latestCheckpoint?.summary || '';
      }
      effectiveReason = 'recycle';
      // Re-derive from all observations while preserving prior summary continuity
      baselineCheckpoint = undefined;
      if (latestCheckpoint?.summary) {
        seedExtraContext = [`Continuation seed from prior thread:\n${latestCheckpoint.summary}`, ...extraContext];
      }
    }

    const session = this.db.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const effWindow = effectiveReason === 'recycle'
      ? this.buildTextsForWindow(sessionId, 0, seedExtraContext)
      : window;
    const previousStructured: StructuredSummary | null = baselineCheckpoint?.summary_json
      ? (() => { try { return JSON.parse(baselineCheckpoint.summary_json); } catch { return null; } })()
      : null;

    const structuredPromise = effWindow.compressedTexts.length > 0
      ? this.gemini.summarizeSessionStructured(session.user_prompt || 'Coding session', effWindow.compressedTexts, previousStructured).catch((err: any) => {
          console.error('[Summarizer] Checkpoint structured summary failed, continuing without it:', err?.message || err);
          return null;
        })
      : Promise.resolve(previousStructured);

    const [result, parallelStructured] = await Promise.all([
      this.computeSummary(sessionId, baselineCheckpoint, seedExtraContext),
      structuredPromise,
    ]);
    const summary = 'fallback' in result ? result.fallback : result.summary;
    const promptChars = effectiveReason === 'recycle'
      ? 0
      : ('promptChars' in result ? result.promptChars : 0);

    let structured: StructuredSummary | null = parallelStructured ?? null;
    if (!structured && !('fallback' in result) && result.previousStructured) {
      structured = result.previousStructured;
    } else if (!structured && latestCheckpoint?.summary_json) {
      try { structured = JSON.parse(latestCheckpoint.summary_json); } catch { }
    }

    this.db.saveSummaryCheckpoint(sessionId, summary, structured, effectiveReason, {
      promptNumber: charStats.nextPromptNumber,
      promptChars
    });
    return summary;
  }

  private enrichShortSummary(summary: string, userPrompt: string | undefined, compressedTexts: string[]): string {
    const parts = [summary];

    if (userPrompt) {
      parts.push(`Session goal: ${userPrompt}.`);
    }

    const filePattern = /(?:[\w\-]+\/)*[\w\-]+\.\w{1,6}/g;
    const allFiles = new Set<string>();
    for (const text of compressedTexts) {
      const matches = text.match(filePattern);
      if (matches) matches.forEach((f) => allFiles.add(f));
    }
    if (allFiles.size > 0) {
      parts.push(`Key files touched: ${[...allFiles].slice(0, 10).join(', ')}.`);
    }

    parts.push(`Total actions recorded: ${compressedTexts.length}.`);

    return parts.join(' ');
  }
}
