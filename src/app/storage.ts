/**
 * The POC has exactly one explicit save slot. Wrappers keep exception
 * handling at the controller boundary so a blocked or full localStorage
 * becomes a visible, non-fatal message instead of an uncaught error.
 */
export const SAVE_STORAGE_KEY = 'beltwright.save';

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createBrowserStorage(): SaveStorage {
  return {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
  };
}
