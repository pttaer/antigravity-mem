import { escapeHtml } from '../shared/format';

export interface FoldableEntry {
  uid: string;
  entryKind: string;
  promptText?: string;
}

export interface FoldedPromptGroup<T extends FoldableEntry> {
  entryKind: 'folded-prompt';
  uid: string;
  promptText: string;
  items: T[];
}

export function isRawStepObservation(entry: {
  entryKind?: string;
  subtitle?: string;
  title?: string;
  narrative?: string;
  facts?: string[];
}): boolean {
  if (entry.entryKind !== 'observation') return false;
  const sub = (entry.subtitle || '').trim();
  if (!sub.startsWith('Action: ') || sub === 'Action: turn_synthesis' || sub === 'Action: memory_observe') {
    return false;
  }
  const facts = entry.facts || [];
  const title = (entry.title || '').trim();
  const narrative = (entry.narrative || '').trim();
  const looksLikeRawStep =
    /^(Read|Searched|Ran|Edited)\s+/i.test(title) ||
    narrative === title ||
    narrative.startsWith('Captured call to ');
  return facts.length <= 1 && looksLikeRawStep;
}

export function foldTimelineEntries<T extends FoldableEntry>(entries: T[]): Array<T | FoldedPromptGroup<T>> {
  const out: Array<T | FoldedPromptGroup<T>> = [];
  let i = 0;
  while (i < entries.length) {
    const cur = entries[i];
    if (cur.entryKind !== 'prompt') {
      out.push(cur);
      i++;
      continue;
    }
    const norm = (cur.promptText || '').trim();
    const run: T[] = [cur];
    let j = i + 1;
    while (j < entries.length && entries[j].entryKind === 'prompt' && (entries[j].promptText || '').trim() === norm) {
      run.push(entries[j]);
      j++;
    }
    if (run.length >= 2) {
      out.push({
        entryKind: 'folded-prompt',
        uid: `fold-${cur.uid}`,
        promptText: cur.promptText || '(empty prompt)',
        items: run,
      });
    } else {
      out.push(cur);
    }
    i = j;
  }
  return out;
}

export function renderInlineDeleteControl(
  targetId: string,
  kind: 'observation' | 'session',
  armedKey: string | null,
  busyKey: string | null
): string {
  const key = `${kind}:${targetId}`;
  if (busyKey === key) {
    return `<span class="muted mono" style="font-size:0.6875rem;">Deleting…</span>`;
  }
  if (armedKey === key) {
    return `
      <span class="inline-confirm" role="group" aria-label="Confirm delete">
        <span class="inline-confirm-label">Delete?</span>
        <button type="button" class="btn sm danger" data-del-confirm="${escapeHtml(targetId)}" data-del-kind="${kind}">Confirm</button>
        <button type="button" class="btn sm ghost" data-del-cancel>Cancel</button>
      </span>
    `;
  }
  return `<button type="button" class="btn sm ghost" data-del-arm="${escapeHtml(targetId)}" data-del-kind="${kind}" title="Delete ${kind}">🗑 Delete</button>`;
}
