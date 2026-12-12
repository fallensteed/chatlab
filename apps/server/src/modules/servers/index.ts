// The servers module's public surface. Other modules may import only this file.
export { ACTIONS, findAction, type ActionClass, type ActionDefinition } from './domain/actions';
export {
  authorize,
  type ChannelFacts,
  type Decision,
  type DenyCode,
  type Facts,
  type GuardFacts,
  type MemberRole,
  type MembershipFacts,
  type MembershipState,
  type ServerFacts,
  type Subject,
} from './domain/authorize';

/**
 * Exported so other modules' schemas can declare foreign keys to servers. Reading or
 * writing this table from another module breaks architecture rule 5; call servers instead.
 */
export { server } from './adapters/schema';
