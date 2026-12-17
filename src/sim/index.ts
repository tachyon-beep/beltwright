/**
 * Beltwright simulation public API. This is the only import path for the app,
 * the renderer's type imports, and tests.
 *
 * Import surface:
 * - Content types, ids, CONTENT, RESOURCES, ROLES, validateContent (from content)
 * - createInitialState, effectiveCaps, checkBuild, checkDispatch, applyAction,
 *   advanceDay, listMissionsForSite
 * - saveGame, loadGame, runMigrations, SAVE_VERSION, save/load types
 *
 * Renderer code imports the DOM-free contract from `src/render/types.ts`.
 */
export * from '../content';
export {
  createInitialState,
  effectiveCaps,
  listMissionsForSite,
} from './state';
export { checkBuild, checkDispatch } from './rules';
export { applyAction, type ActionResult } from './actions';
export { advanceDay } from './day';
export {
  MIGRATIONS,
  SAVE_KIND,
  SAVE_VERSION,
  loadGame,
  runMigrations,
  saveGame,
  type LoadError,
  type LoadErrorCode,
  type LoadResult,
  type MigrationTable,
  type SaveFileV1,
  type UiSnapshot,
} from './save';
