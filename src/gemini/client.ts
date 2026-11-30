import { GoogleGenerativeAI } from '@google/generative-ai';
import { StructuredSummary } from '../core/database';
import { callAgy, agyAvailable, resolveAgyModel } from './agy-client';

export interface CompressInput {
  functionName: string;
  functionArgs?: string;
  functionResult?: string;
}

export interface TurnToolCallInput {
  toolName: string;
  title: string;
  argsSummary?: string;
  filesRead?: string[];
  filesModified?: string[];
  error?: string;
}

export interface TurnSynthesisResult {
  skip: boolean;
  type: 'change' | 'bugfix' | 'feature' | 'discovery' | 'decision';
  title: string;
  narrative: string;
  facts: string[];
  concepts: string[];
}

export interface SessionInsightsExtraction {
  focusAreaTitle: string;
  focusAreaDescription: string;
  requestSummary: string;
  progressPct: number;
  workStage: 'exploring' | 'planning' | 'building' | 'verifying' | 'shipped';
  agentMove: string;
  milestone?: string;
  storyNarrative?: string;
  ruleCandidates: Array<{
    whenCondition: string;
    thenBehavior: string;
    scope: 'everywhere' | 'project';
    evidenceQuote: string;
  }>;
}

/**
 * What SessionSummarizer actually needs — GeminiClient satisfies this
 * structurally. Letting SessionSummarizer depend on this instead of the
 * concrete class means tests can pass a plain stub object instead of a real
 * GeminiClient, without GeminiClient needing any test-mode fake-data path.
 */
export interface SummaryGenerator {
  summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string>;
  summarizeSessionStructured(userPrompt: string, observations: string[], previousStructured?: StructuredSummary | null): Promise<StructuredSummary | null>;
  synthesizeTurnObservation?(userPrompt: string, toolCalls: TurnToolCallInput[], projectPath?: string): Promise<TurnSynthesisResult>;
  extractSessionInsights?(
    userPrompt: string,
    summary: string,
    observations: string[],
    existingFocusAreas: string[]
  ): Promise<SessionInsightsExtraction | null>;
}

export class GeminiClient {
  private client: GoogleGenerativeAI;
  private modelName: string;
  private mock: boolean;
  private embedCache: Map<string, Float32Array> = new Map();

  constructor(private apiKey: string = process.env.GEMINI_API_KEY || '') {
    this.mock = process.env.MOCK_GEMINI === '1';

    if (!this.mock && !apiKey) {
      this.mock = true;
      console.error('[Gemini] GEMINI_API_KEY not set - falling back to mock/local summary mode');
    }

    if (this.mock) {
      console.error('[Gemini] Mock mode active - GeminiClient will not call remote API');
    }

    this.client = this.mock ? ({} as GoogleGenerativeAI) : new GoogleGenerativeAI(apiKey);
    const configured = (process.env.GEMINI_MODEL || '').trim();
    const explicit = configured && configured.toLowerCase() !== 'auto' ? configured : '';
    // Default to Google's rolling alias `gemini-flash-latest` when using the
    // Gemini Developer API, or auto-detect the newest agy Gemini model locally.
    this.modelName = explicit || (this.mock ? (resolveAgyModel() || 'auto') : 'gemini-flash-latest');
    console.error('[Gemini] Client initialized', {
      mock: this.mock,
      model: this.modelName
    });
  }

  public getModelName(): string {
    return this.modelName;
  }

  async compressObservation({ functionName, functionArgs = '', functionResult = '' }: CompressInput): Promise<string> {
    const prompt = this.buildCompressionPrompt(functionName, functionArgs, functionResult);
    if (this.mock) {
      return this.viaAgyOrThrow(prompt, 'compressObservation');
    }
    try {
      return await this.callModelWithBackoff('compressObservation', prompt, { temperature: 0.2, maxOutputTokens: 160 });
    } catch (err) {
      return this.viaAgyOrThrow(prompt, 'compressObservation', err);
    }
  }

  async summarizeSession(userPrompt: string, observations: string[], previousSummary?: string): Promise<string> {
    const prompt = this.buildSummaryPrompt(userPrompt, observations, previousSummary);
    console.error('[Gemini] summarizeSession input', { userPrompt, observationCount: observations.length, hasPrevious: !!previousSummary });
    if (this.mock) {
      return this.viaAgyOrThrow(prompt, 'summarizeSession');
    }
    try {
      return await this.callModelWithBackoff('summarizeSession', prompt, { temperature: 0.3, maxOutputTokens: 800 });
    } catch (err) {
      return this.viaAgyOrThrow(prompt, 'summarizeSession', err);
    }
  }

  /**
   * No Gemini API result — try agy CLI as the real fallback. If agy is also
   * unavailable or fails, throw a real error. Never fabricate output pretending
   * to be a real response — a caller that silently gets fake text has no way
   * to know its memory is fake.
   */
  private async viaAgyOrThrow(prompt: string, label: string, priorErr?: unknown): Promise<string> {
    if (agyAvailable()) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          console.error(`[Gemini] ${label} agy attempt ${attempt} — waiting 3s before retry...`);
          await new Promise((r) => setTimeout(r, 3000));
        }
        console.error(`[Gemini] ${label} → delegating to agy CLI (attempt ${attempt + 1}/2)`);
        try {
          return await callAgy(prompt);
        } catch (agyErr: any) {
          if (attempt === 1) {
            const priorMsg = priorErr ? ` (Gemini API: ${(priorErr as any)?.message || priorErr})` : '';
            throw new Error(`${label} failed: agy CLI errored twice: ${agyErr.message}${priorMsg}`);
          }
          console.error(`[Gemini] ${label} agy attempt ${attempt + 1} failed:`, agyErr.message);
        }
      }
    }
    const priorMsg = priorErr ? ` Gemini API also failed: ${(priorErr as any)?.message || priorErr}.` : '';
    throw new Error(`${label} failed: no GEMINI_API_KEY configured and agy CLI is not available on this machine.${priorMsg}`);
  }

  /**
   * Calls the model with bounded exponential backoff (5s, 30s) on rate-limit
   * errors (429/quota/RESOURCE_EXHAUSTED). Throws after the final attempt fails;
   * callers decide whether to fall back to mock output.
   */
  private async callModelWithBackoff(
    label: string,
    prompt: string,
    generationConfig: { temperature: number; maxOutputTokens: number }
  ): Promise<string> {
    const backoffMs = [0, 5_000, 30_000];
    let lastErr: any;

    for (let attempt = 0; attempt < backoffMs.length; attempt++) {
      if (backoffMs[attempt] > 0) {
        console.error(`[Gemini] ${label} rate limited — waiting ${backoffMs[attempt] / 1000}s before retry ${attempt}...`);
        await new Promise((r) => setTimeout(r, backoffMs[attempt]));
      }
      try {
        console.error(`[Gemini] ${label} calling model`, { model: this.modelName, attempt, promptChars: prompt.length, promptPreview: prompt.slice(0, 300) });
        const model = this.client.getGenerativeModel({ model: this.modelName });
        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig
        });
        const text = result.response.text();
        console.error(`[Gemini] ${label} response received`, { model: this.modelName, attempt, responseLength: text.length, responsePreview: text.slice(0, 300) });
        return text;
      } catch (err: any) {
        lastErr = err;
        const isRateLimited = err?.status === 429 || err?.message?.includes('429') ||
          err?.message?.includes('quota') || err?.message?.includes('RESOURCE_EXHAUSTED');
        console.error(`[Gemini] ${label} error (attempt ${attempt}):`, err?.message || err);
        if (!isRateLimited) break;
      }
    }
    throw lastErr;
  }

  /**
   * Best-effort structured summary (files touched / decisions / open items) as
   * JSON, stored alongside the prose summary. Returns null on any failure —
   * callers must treat this as optional, never fail the session summary over it.
   */
  async summarizeSessionStructured(userPrompt: string, observations: string[], previousStructured?: StructuredSummary | null): Promise<StructuredSummary | null> {
    const prompt = this.buildStructuredSummaryPrompt(userPrompt, observations, previousStructured);

    const parseStructured = (raw: string): StructuredSummary | null => {
      const jsonText = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
      const parsed = JSON.parse(jsonText);
      const headline = typeof parsed.headline === 'string' && parsed.headline.trim()
        ? parsed.headline.trim().slice(0, 180)
        : undefined;
      return {
        ...(headline ? { headline } : {}),
        filesChanged: Array.isArray(parsed.filesChanged) ? parsed.filesChanged.map(String) : [],
        investigated: Array.isArray(parsed.investigated) ? parsed.investigated.map(String) : [],
        learned: Array.isArray(parsed.learned) ? parsed.learned.map(String) : [],
        openItems: Array.isArray(parsed.openItems) ? parsed.openItems.map(String) : [],
        notes: Array.isArray(parsed.notes) ? parsed.notes.map(String) : []
      };
    };

    if (this.mock) {
      const raw = await this.viaAgyOrThrow(prompt, 'summarizeSessionStructured');
      return parseStructured(raw);
    }

    try {
      const raw = await this.callModelWithBackoff('summarizeSessionStructured', prompt, { temperature: 0.1, maxOutputTokens: 500 });
      return parseStructured(raw);
    } catch (err) {
      const raw = await this.viaAgyOrThrow(prompt, 'summarizeSessionStructured', err);
      return parseStructured(raw);
    }
  }

  private buildStructuredSummaryPrompt(userPrompt: string, observations: string[], previousStructured?: StructuredSummary | null): string {
    const lines = observations.map((obs, i) => `${i + 1}. ${obs}`).join('\n');
    const previousBlock = previousStructured
      ? [
        'Previous structured summary (from earlier in this same session):',
        JSON.stringify(previousStructured),
        '',
        'New actions taken since that summary:',
        lines,
        '',
        'Merge the previous structured summary with these new actions into ONE updated structured JSON — roll forward what is now complete, accumulate newly learned things, update openItems and notes, and combine touched files. Do not just output the delta.'
      ]
      : ['Actions taken:', lines];

    return [
      'Extract structured metadata from this coding session as JSON only — no prose, no markdown fences.',
      `User goal: ${userPrompt}`,
      ...previousBlock,
      '',
      'Respond with exactly this JSON shape:',
      '{"headline": string, "filesChanged": string[], "investigated": string[], "learned": string[], "openItems": string[], "notes": string[]}',
      '- headline: 1 crisp sentence (10-20 words) summarizing the session outcome or current focus',
      '- filesChanged: file paths touched, deduplicated',
      '- investigated: short phrases for what was explored, examined, or diagnosed (questions asked, code read, root causes traced) — the process, not the outcome',
      '- learned: short phrases for what was concluded, decided, or discovered as a result of that investigation — the outcome, distinct from investigated',
      '- openItems: concrete remaining tasks, pending user verification, or follow-ups; use [] if nothing is left pending (never write generic filler)',
      '- notes: notable caveats, branch/commit status, temporary diagnostics, or key assumptions; use [] if none',
      'investigated and learned must be genuinely different — investigated is what was looked into, learned is what came out of looking. Output JSON only.'
    ].join('\n');
  }

  async synthesizeTurnObservation(
    userPrompt: string,
    toolCalls: TurnToolCallInput[],
    projectPath?: string
  ): Promise<TurnSynthesisResult> {
    if (toolCalls.length === 0) {
      return { skip: true, type: 'discovery', title: '', narrative: '', facts: [], concepts: [] };
    }

    const prompt = this.buildTurnSynthesisPrompt(userPrompt, toolCalls, projectPath);
    const parseSynthesis = (raw: string): TurnSynthesisResult => {
      const jsonText = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
      const parsed = JSON.parse(jsonText);
      const validTypes = new Set(['change', 'bugfix', 'feature', 'discovery', 'decision']);
      const type = validTypes.has(String(parsed.type).toLowerCase())
        ? (String(parsed.type).toLowerCase() as TurnSynthesisResult['type'])
        : 'change';
      return {
        skip: Boolean(parsed.skip),
        type,
        title: String(parsed.title || '').trim().slice(0, 120),
        narrative: String(parsed.narrative || '').trim().slice(0, 600),
        facts: Array.isArray(parsed.facts) ? parsed.facts.map((f: unknown) => String(f).trim()).filter(Boolean).slice(0, 4) : [],
        concepts: Array.isArray(parsed.concepts) ? parsed.concepts.map((c: unknown) => String(c).trim().toLowerCase()).filter(Boolean).slice(0, 6) : []
      };
    };

    try {
      const raw = this.mock
        ? await this.viaAgyOrThrow(prompt, 'synthesizeTurnObservation')
        : await this.callModelWithBackoff('synthesizeTurnObservation', prompt, { temperature: 0.15, maxOutputTokens: 320 })
            .catch((err) => this.viaAgyOrThrow(prompt, 'synthesizeTurnObservation', err));
      const parsed = parseSynthesis(raw);
      if (!parsed.skip && !parsed.title) {
        return GeminiClient.deterministicTurnSynthesis(userPrompt, toolCalls);
      }
      return parsed;
    } catch (err: any) {
      console.error('[Gemini] synthesizeTurnObservation failed, using deterministic fallback:', err?.message || err);
      return GeminiClient.deterministicTurnSynthesis(userPrompt, toolCalls);
    }
  }

  static deterministicTurnSynthesis(userPrompt: string, toolCalls: TurnToolCallInput[]): TurnSynthesisResult {
    const modified = Array.from(new Set(toolCalls.flatMap((t) => t.filesModified || [])));
    const read = Array.from(new Set(toolCalls.flatMap((t) => t.filesRead || [])));
    const errors = toolCalls.map((t) => t.error).filter((e): e is string => Boolean(e));

    if (modified.length === 0 && errors.length === 0) {
      return { skip: true, type: 'discovery', title: '', narrative: '', facts: [], concepts: [] };
    }

    const type: TurnSynthesisResult['type'] = errors.length > 0 ? 'bugfix' : 'change';
    const fileLabel = modified.slice(0, 3).join(', ');
    const title = errors.length > 0
      ? `Diagnosed error during ${toolCalls[0].title}`.slice(0, 120)
      : `Updated ${fileLabel || `${toolCalls.length} files`}`.slice(0, 120);
    const facts = [
      ...(modified.length > 0 ? [`Modified files: ${modified.slice(0, 5).join(', ')}`] : []),
      ...(read.length > 0 ? [`Inspected files: ${read.slice(0, 5).join(', ')}`] : []),
      ...(errors.length > 0 ? [`Observed error: ${errors[0].slice(0, 140)}`] : [])
    ].slice(0, 4);

    return {
      skip: false,
      type,
      title,
      narrative: `${userPrompt ? `Turn goal: ${userPrompt.slice(0, 120)}. ` : ''}${facts.join('; ')}`.trim(),
      facts,
      concepts: modified.length > 0 ? ['code-change'] : ['debugging']
    };
  }

  private buildTurnSynthesisPrompt(userPrompt: string, toolCalls: TurnToolCallInput[], projectPath?: string): string {
    const lines = toolCalls.slice(0, 25).map((t, idx) => {
      const parts = [`${idx + 1}. [${t.toolName}] ${t.title}`];
      if (t.filesModified?.length) parts.push(`modified=${t.filesModified.join(',')}`);
      if (t.filesRead?.length) parts.push(`read=${t.filesRead.join(',')}`);
      if (t.error) parts.push(`error=${t.error.slice(0, 150)}`);
      if (t.argsSummary) parts.push(`args=${t.argsSummary.slice(0, 160)}`);
      return parts.join(' | ');
    }).join('\n');

    return [
      'Decide whether this completed coding turn produced a meaningful memory observation worth showing on a developer timeline. Respond with JSON ONLY.',
      projectPath ? `Project: ${projectPath}` : '',
      `Turn prompt: ${userPrompt || '(continuation)'}`,
      'Tool calls executed in this turn:',
      lines,
      '',
      'JSON shape:',
      '{"skip": boolean, "type": "change"|"bugfix"|"feature"|"discovery"|"decision", "title": string, "narrative": string, "facts": string[], "concepts": string[]}',
      'Rules:',
      '- Set "skip": true if the turn ONLY performed routine file reads, directory listings, searches, or status/health checks with no code edits, no bug diagnosed/fixed, and no notable architectural finding.',
      '- Set "skip": false when code/docs/config were modified, a bug was found/fixed, a new feature was built, or a non-obvious discovery/decision occurred.',
      '- Never output raw step titles like "Read foo.ts" or "Ran command". Summarize the semantic outcome in 5-12 words for title, 1-2 crisp sentences for narrative, and 2-4 concise bullet strings for facts.'
    ].filter(Boolean).join('\n');
  }

  private buildCompressionPrompt(fn: string, args: string, res: string): string {
    return [
      'Summarize this coding action in 1-2 crisp sentences (max 60 tokens). Output MUST be shorter than the input.',
      `Function: ${fn}`,
      `Args: ${args?.slice(0, 2000)}`,
      `Result: ${res?.slice(0, 2000)}`,
      '',
      'Include only: affected files/components, concrete change or finding, and why it matters. Skip boilerplate and filler.'
    ].join('\n');
  }

  /**
   * Single batched session-end extraction pass for Work View (Focus Area,
   * progress %, stage, Agent's move) and My Rules candidate habits. Returns
   * null on parse/model failure so callers fall back deterministically.
   */
  async extractSessionInsights(
    userPrompt: string,
    summary: string,
    observations: string[],
    existingFocusAreas: string[] = []
  ): Promise<SessionInsightsExtraction | null> {
    const prompt = this.buildSessionInsightsPrompt(userPrompt, summary, observations, existingFocusAreas);
    const parseInsights = (raw: string): SessionInsightsExtraction | null => {
      const jsonText = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
      const parsed = JSON.parse(jsonText);
      const validStages = new Set(['exploring', 'planning', 'building', 'verifying', 'shipped']);
      const stage = validStages.has(parsed.workStage) ? parsed.workStage : 'building';
      const pct = Number(parsed.progressPct);
      const rules = Array.isArray(parsed.ruleCandidates)
        ? parsed.ruleCandidates
            .filter((r: any) => r && typeof r.whenCondition === 'string' && typeof r.thenBehavior === 'string')
            .slice(0, 3)
            .map((r: any) => ({
              whenCondition: String(r.whenCondition).trim(),
              thenBehavior: String(r.thenBehavior).trim(),
              scope: (r.scope === 'project' ? 'project' : 'everywhere') as 'everywhere' | 'project',
              evidenceQuote: String(r.evidenceQuote || userPrompt || '').trim().slice(0, 200),
            }))
        : [];
      return {
        focusAreaTitle: String(parsed.focusAreaTitle || '').trim().slice(0, 90) || 'General Development',
        focusAreaDescription: String(parsed.focusAreaDescription || '').trim().slice(0, 240),
        requestSummary: String(parsed.requestSummary || summary || '').trim().slice(0, 320),
        progressPct: Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : 75,
        workStage: stage,
        agentMove: String(parsed.agentMove || '').trim().slice(0, 240),
        milestone: typeof parsed.milestone === 'string' && parsed.milestone.trim() ? parsed.milestone.trim().slice(0, 80) : undefined,
        storyNarrative: typeof parsed.storyNarrative === 'string' && parsed.storyNarrative.trim() ? parsed.storyNarrative.trim().slice(0, 420) : undefined,
        ruleCandidates: rules,
      };
    };

    try {
      const raw = this.mock
        ? await this.viaAgyOrThrow(prompt, 'extractSessionInsights')
        : await this.callModelWithBackoff('extractSessionInsights', prompt, { temperature: 0.15, maxOutputTokens: 500 })
            .catch((err) => this.viaAgyOrThrow(prompt, 'extractSessionInsights', err));
      return parseInsights(raw);
    } catch (err: any) {
      console.error('[Gemini] extractSessionInsights failed, using deterministic fallback:', err?.message || err);
      return null;
    }
  }

  private buildSessionInsightsPrompt(
    userPrompt: string,
    summary: string,
    observations: string[],
    existingFocusAreas: string[]
  ): string {
    const focusHint = existingFocusAreas.length > 0
      ? `Existing focus areas (reuse an exact title if this session clearly belongs to it): ${existingFocusAreas.slice(0, 15).join(' | ')}`
      : 'No existing focus areas yet.';
    const obsLines = observations.slice(0, 15).map((o, i) => `${i + 1}. ${o.slice(0, 180)}`).join('\n');

    return [
      'Analyze this completed/idle coding session and respond with JSON ONLY (no markdown fences).',
      `User prompt: ${userPrompt}`,
      `Session summary: ${summary.slice(0, 800)}`,
      focusHint,
      obsLines ? `Key actions:\n${obsLines}` : '',
      '',
      'JSON shape:',
      '{"focusAreaTitle": string, "focusAreaDescription": string, "requestSummary": string, "progressPct": number, "workStage": "exploring"|"planning"|"building"|"verifying"|"shipped", "agentMove": string, "milestone": string, "storyNarrative": string, "ruleCandidates": [{"whenCondition": string, "thenBehavior": string, "scope": "everywhere"|"project", "evidenceQuote": string}]}',
      'Rules: Name focusAreaTitle after the product, feature, or engineering initiative (3-7 words, e.g. "Work View Focus Dashboard") — never name it after meta-commands ("Continue", "Go inline") or generic rituals ("Design interview"). Reuse an existing focus area whenever it fits. agentMove should state the exact next verification/follow-up step or "Ready for review". milestone is a crisp 2-5 word milestone tag (e.g. "Auth Migration v1"). storyNarrative is 1-2 engaging sentences explaining how this session advanced the project. Extract 0-3 ruleCandidates whenever the user prompt OR observed actions reveal a reusable workflow preference, style convention, verification habit, or constraint (both explicit instructions and implicit repeated patterns).'
    ].filter(Boolean).join('\n');
  }

  private buildSummaryPrompt(userPrompt: string, observations: string[], previousSummary?: string): string {
    const lines = observations.map((obs, i) => `${i + 1}. ${obs}`).join('\n');
    const previousBlock = previousSummary
      ? [
        'Previous progress summary (from earlier in this same session):',
        previousSummary,
        '',
        'New actions taken since that summary:',
        lines,
        '',
        'Merge the previous progress with these new actions into ONE updated summary — roll forward what is now complete, add newly learned things, and drop anything the previous summary listed as "left incomplete" that these new actions actually finished. Do not just concatenate the two.'
      ]
      : ['Actions taken during the session:', lines];

    return [
      'You are summarizing a coding session for a developer memory system.',
      'The summary will be stored and used to restore context in future sessions.',
      '',
      `User goal: ${userPrompt}`,
      '',
      ...previousBlock,
      '',
      'Write a concise summary as 3-5 short bullet points (one line each, starting with "-"), covering:',
      '- What was accomplished (the main outcome)',
      '- Key files/components touched',
      '- Any notable technical decision or trade-off',
      '- What is left incomplete, if anything',
      '',
      'Each bullet must be a single short sentence. Do not write prose paragraphs.',
      'This must be useful enough that a developer reading it cold can understand what happened.'
    ].join('\n');
  }

  async embedText(text: string): Promise<Float32Array | null> {
    if (this.mock) return null;
    const key = text.slice(0, 1000);
    const cached = this.embedCache.get(key);
    if (cached) return cached;
    try {
      const model = this.client.getGenerativeModel({ model: 'text-embedding-004' });
      const result = await model.embedContent(text);
      const vec = new Float32Array(result.embedding.values);
      if (this.embedCache.size >= 64) {
        const oldest = this.embedCache.keys().next().value;
        if (oldest !== undefined) this.embedCache.delete(oldest);
      }
      this.embedCache.set(key, vec);
      return vec;
    } catch (err: any) {
      console.error('[Gemini] embedText failed, semantic search skipped for this item', { error: err.message });
      return null;
    }
  }
}
