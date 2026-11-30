import {
  NOISE_TOOLS,
  compactText,
  deriveObservationFiles,
  deriveObservationType,
  formatToolTitle,
  isNoiseTool,
} from './context-manager';

export { NOISE_TOOLS, isNoiseTool, formatToolTitle };

const LOW_SIGNAL_PROMPTS = new Set([
  'continue',
  'go inline',
  'go ahead',
  'proceed',
  'yes',
  'ok',
  'okay',
  'thanks',
  'thank you',
  'done',
  'retry',
  'try again',
  'looks good',
  'lgtm',
  'ship it',
  'run it',
  'test it',
  'check',
  'hi',
  'hello',
  'hey',
  'apply the changes',
]);

/**
 * Strips leading slash-command tokens (e.g. "/ultra ") and returns whether the
 * prompt is empty, generic boilerplate ("Session for ..."), or trivial filler.
 */
export function isLowSignalPrompt(text?: string | null): boolean {
  const raw = (text || '').trim();
  if (!raw) return true;
  if (/^Session\s+(for|in)\s+/i.test(raw)) return true;
  const withoutSlash = raw.replace(/^(?:\/[a-z0-9_-]+\s*)+/i, '').trim();
  if (!withoutSlash || withoutSlash.length < 6) return true;
  const normalized = withoutSlash.toLowerCase().replace(/[.!?]+$/g, '').trim();
  return LOW_SIGNAL_PROMPTS.has(normalized);
}

/**
 * Returns a concise single-line user prompt quote suitable for focus-area cards,
 * or null if the prompt is low-signal filler or a multi-line pasted report.
 */
export function cleanFocusQuote(text?: string | null): string | null {
  const raw = (text || '').trim();
  if (isLowSignalPrompt(raw)) return null;
  if (raw.split(/\r?\n/).length > 3) return null;
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length > 220) return null;
  return collapsed;
}

export const FAST_COMPRESS_CHAR_THRESHOLD = 600;

export interface FastCompressResult {
  skipCapture: boolean;
  skipLlm: boolean;
  deterministicSummary?: string;
  title: string;
  observationType: string;
}

/**
 * Classifies an incoming tool call, filters bookkeeping noise, and produces
 * deterministic fast-path summaries for small payloads so tiny tool calls never
 * spawn an LLM or inflate tokens.
 */
export function classifyAndFastCompress(
  fn: string,
  argsStr?: string,
  resultStr?: string,
  projectPath?: string
): FastCompressResult {
  const normalizedFn = (fn || '').trim();
  if (isNoiseTool(normalizedFn, argsStr)) {
    return {
      skipCapture: true,
      skipLlm: true,
      title: normalizedFn,
      observationType: 'discovery',
    };
  }

  const files = deriveObservationFiles(argsStr, projectPath, normalizedFn);
  const observationType = deriveObservationType(normalizedFn, resultStr, argsStr);
  const title = formatToolTitle(normalizedFn, argsStr, files.modified, files.read);

  const isStubResult = !resultStr || resultStr === '{"status":"completed"}';
  const effectivePayloadLen = (argsStr?.length || 0) + (isStubResult ? 0 : resultStr!.length);

  if (effectivePayloadLen < FAST_COMPRESS_CHAR_THRESHOLD) {
    const fileLabel = files.modified[0] || files.read[0];
    const parts: string[] = [title];
    if (fileLabel && !title.includes(fileLabel)) {
      parts.push(`(${fileLabel})`);
    }
    if (!isStubResult && resultStr) {
      const compactRes = compactText(resultStr, 120);
      if (compactRes) parts.push(`— ${compactRes}`);
    }
    return {
      skipCapture: false,
      skipLlm: true,
      deterministicSummary: parts.join(' '),
      title,
      observationType,
    };
  }

  return {
    skipCapture: false,
    skipLlm: false,
    title,
    observationType,
  };
}
