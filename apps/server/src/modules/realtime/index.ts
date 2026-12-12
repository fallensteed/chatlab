// The realtime module's public surface. Other modules may import only this file.
export { createMemoryBus, type MemoryBus, type MemoryUnitOfWork } from './adapters/memory-bus';
export { createPgBus, type PgBusOptions } from './adapters/pg-bus';
export { notificationSchema, type Notification } from './domain/notification';
export type { BusHandler, RealtimeBus, Unsubscribe } from './domain/ports';
