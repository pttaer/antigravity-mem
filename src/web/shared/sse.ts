export function connectSse(
  url: string,
  onEvent: (payload: any) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  let source: EventSource | null = null;
  let stopped = false;
  let retryTimer: number | null = null;

  const open = () => {
    if (stopped) return;
    source = new EventSource(url);
    source.onopen = () => onStatusChange?.(true);
    source.onmessage = (ev) => {
      if (!ev.data) return;
      try {
        onEvent(JSON.parse(ev.data));
      } catch { }
    };
    source.onerror = () => {
      onStatusChange?.(false);
      source?.close();
      if (!stopped) {
        retryTimer = window.setTimeout(open, 2500);
      }
    };
  };

  open();
  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    source?.close();
  };
}
