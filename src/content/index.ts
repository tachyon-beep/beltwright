/**
 * Public content surface: the fixed vocabulary tables, content data, and
 * validation. App, renderer, and tests normally import through
 * `src/sim/index.ts`, which re-exports the types and CONTENT from here.
 */
export * from './types';
export { CONTENT, RESOURCES, ROLES } from './data';
export { validateContent } from './validate';
