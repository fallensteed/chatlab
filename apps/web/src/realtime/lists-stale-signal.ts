type Listener = () => void;

const listeners = new Set<Listener>();

/** Calls `listener` whenever server lists (servers, channels, unread counts) may be stale; returns the way to stop. */
export function onListsStale(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells every listener that the lists may be stale. */
export function announceListsStale(): void {
  listeners.forEach((listener) => {
    listener();
  });
}
