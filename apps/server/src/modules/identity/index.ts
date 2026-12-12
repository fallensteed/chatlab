// The identity module's public surface. Other modules may import only this file.

/**
 * Exported so other modules' schemas can declare foreign keys to users. Reading or
 * writing this table from another module breaks architecture rule 5; call identity instead.
 */
export { appUser } from './adapters/schema';
