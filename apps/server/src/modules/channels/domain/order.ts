/** A channel id with the position it holds in its server. */
export interface PlacedChannel {
  id: string;
  position: number;
}

/**
 * The positions after a reorder, or null when `requestedIds` is not exactly the visible ids.
 * The visible channels take, in the requested order, the positions they already hold, so a
 * hidden channel's position never changes and no gap is closed or opened.
 */
export function reorderPositions(
  visible: readonly PlacedChannel[],
  requestedIds: readonly string[],
): PlacedChannel[] | null {
  const visibleIds = new Set(visible.map((channel) => channel.id));
  const isSameSet =
    requestedIds.length === visibleIds.size && requestedIds.every((id) => visibleIds.has(id));
  if (!isSameSet || new Set(requestedIds).size !== requestedIds.length) return null;
  const heldPositions = visible.map((channel) => channel.position).sort((a, b) => a - b);
  return requestedIds.map((id, index) => ({ id, position: heldPositions[index] ?? 0 }));
}
