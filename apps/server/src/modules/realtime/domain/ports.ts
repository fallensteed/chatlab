import type { Notification } from './notification';

/** What a replica does with bus traffic. */
export interface BusHandler {
  onNotification(notification: Notification): Promise<void> | void;
  /** Called after the listen connection came back and before any later notification. */
  onReconnect(): Promise<void> | void;
}

/** Stops a subscription. */
export type Unsubscribe = () => Promise<void>;

/**
 * Carries references between replicas. `Tx` is the unit of work the adapter publishes in;
 * a notification reaches subscribers only if that unit of work commits.
 */
export interface RealtimeBus<Tx> {
  publish(tx: Tx, notification: Notification): Promise<void>;
  subscribe(handler: BusHandler): Promise<Unsubscribe>;
}
