import type { MessageView, RealtimeEvent } from '@chatlab/contracts';

/** A message the user sent that the server has not confirmed yet. */
export type PendingMessage = Readonly<{
  clientKey: string;
  body: string;
  status: 'sending' | 'failed';
}>;

/** One channel's messages by ascending seq, the newest applied seq and unsent messages. */
export type Timeline = Readonly<{
  messages: readonly MessageView[];
  lastSeq: number | null;
  nextCursor: string | null;
  pending: readonly PendingMessage[];
}>;

/** The most message rows rendered per channel (ADR-019 item 9). */
export const MAX_RENDERED_ROWS = 200;

export const emptyTimeline: Timeline = {
  messages: [],
  lastSeq: null,
  nextCursor: null,
  pending: [],
};

function upsert(messages: readonly MessageView[], message: MessageView): MessageView[] {
  const others = messages.filter((existing) => existing.id !== message.id);
  return [...others, message].sort((first, second) => first.seq - second.seq);
}

function deleted(message: MessageView): MessageView {
  return { ...message, state: 'deleted', body: null, attachments: [] };
}

/** Applies a channel event; events at or below the last applied seq are dropped. */
export function applyChannelEvent(timeline: Timeline, event: RealtimeEvent): Timeline {
  if (event.scope !== 'channel' || event.seq === null) return timeline;
  if (timeline.lastSeq !== null && event.seq <= timeline.lastSeq) return timeline;
  const next = { ...timeline, lastSeq: event.seq };
  if (event.type === 'messageCreated') {
    const clientKey = event.payload.message.clientKey;
    return {
      ...next,
      messages: upsert(timeline.messages, event.payload.message),
      pending: timeline.pending.filter((entry) => entry.clientKey !== clientKey),
    };
  }
  if (event.type === 'messageEdited') {
    return { ...next, messages: upsert(timeline.messages, event.payload.message) };
  }
  if (event.type === 'messageDeleted') {
    const { messageId } = event.payload;
    return {
      ...next,
      messages: timeline.messages.map((message) =>
        message.id === messageId ? deleted(message) : message,
      ),
    };
  }
  return timeline;
}

/** Merges a fetched page (newest first); the first page also sets the last applied seq. */
export function applyPage(
  timeline: Timeline,
  items: readonly MessageView[],
  nextCursor: string | null,
): Timeline {
  const merged = items.reduce(upsert, [...timeline.messages]);
  const newest = merged.at(-1)?.seq ?? null;
  const lastSeq = Math.max(timeline.lastSeq ?? 0, newest ?? 0) || null;
  return { ...timeline, messages: merged, lastSeq, nextCursor };
}

/** Shows a message at once, before the server answers. */
export function addPending(timeline: Timeline, clientKey: string, body: string): Timeline {
  const others = timeline.pending.filter((entry) => entry.clientKey !== clientKey);
  return { ...timeline, pending: [...others, { clientKey, body, status: 'sending' }] };
}

/** Marks a pending message as not sent so the user can retry or discard it. */
export function failPending(timeline: Timeline, clientKey: string): Timeline {
  return {
    ...timeline,
    pending: timeline.pending.map((entry) =>
      entry.clientKey === clientKey ? { ...entry, status: 'failed' } : entry,
    ),
  };
}

/** Removes a pending message without sending it. */
export function discardPending(timeline: Timeline, clientKey: string): Timeline {
  return {
    ...timeline,
    pending: timeline.pending.filter((entry) => entry.clientKey !== clientKey),
  };
}

/** Clears the loaded messages after `resyncRequired`; unsent messages stay. */
export function resetForResync(timeline: Timeline): Timeline {
  return { ...emptyTimeline, pending: timeline.pending };
}

/** The rows to render: at most the newest MAX_RENDERED_ROWS. */
export function visibleMessages(timeline: Timeline): readonly MessageView[] {
  return timeline.messages.slice(-MAX_RENDERED_ROWS);
}
