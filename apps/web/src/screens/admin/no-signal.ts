/** App admin tables have no realtime refresh; this signal never fires. */
export function neverStale(): () => void {
  return () => undefined;
}
