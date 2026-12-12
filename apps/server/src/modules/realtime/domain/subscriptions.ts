interface Entry {
  userId: string;
  channelIds: Set<string>;
}

/** Which open connection listens to which channel; knows nothing of sockets. */
export class Subscriptions {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<string>>();

  constructor(private readonly maxPerConnection: number) {}

  open(connectionId: string, userId: string): void {
    this.entries.set(connectionId, { userId, channelIds: new Set() });
  }

  /** Forgets the connection and returns the channels it was subscribed to. */
  close(connectionId: string): string[] {
    const channelIds = this.channelsOf(connectionId);
    for (const channelId of channelIds) this.forget(connectionId, channelId);
    this.entries.delete(connectionId);
    return channelIds;
  }

  /** Adds a channel; false when the connection already holds the maximum. Idempotent. */
  subscribe(connectionId: string, channelId: string): boolean {
    const entry = this.entries.get(connectionId);
    if (!entry) return false;
    if (!entry.channelIds.has(channelId) && entry.channelIds.size >= this.maxPerConnection) {
      return false;
    }
    entry.channelIds.add(channelId);
    const connections = this.listeners.get(channelId) ?? new Set<string>();
    connections.add(connectionId);
    this.listeners.set(channelId, connections);
    return true;
  }

  unsubscribe(connectionId: string, channelId: string): void {
    this.entries.get(connectionId)?.channelIds.delete(channelId);
    this.forget(connectionId, channelId);
  }

  connectionsOf(channelId: string): string[] {
    return [...(this.listeners.get(channelId) ?? [])];
  }

  channelsOf(connectionId: string): string[] {
    return [...(this.entries.get(connectionId)?.channelIds ?? [])];
  }

  connectionsOfUser(userId: string): string[] {
    return [...this.entries].filter(([, entry]) => entry.userId === userId).map(([id]) => id);
  }

  /** Channels with at least one subscriber. */
  subscribedChannels(): string[] {
    return [...this.listeners.keys()];
  }

  private forget(connectionId: string, channelId: string): void {
    const connections = this.listeners.get(channelId);
    connections?.delete(connectionId);
    if (connections?.size === 0) this.listeners.delete(channelId);
  }
}

/** Creates an empty registry; each connection may hold `maxPerConnection` channels. */
export function createSubscriptions(maxPerConnection: number): Subscriptions {
  return new Subscriptions(maxPerConnection);
}
