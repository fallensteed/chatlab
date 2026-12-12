type Listener = () => void;

const listeners = new Set<Listener>();

/** Calls `listener` whenever the server says read state changed; returns the way to stop. */
export function onReadStateChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells every listener that some channel's read state changed. */
export function announceReadStateChanged(): void {
  listeners.forEach((listener) => {
    listener();
  });
}
