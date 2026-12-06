/** localStorage that never throws (private mode, blocked storage). Only for per-device conveniences. */
export const safeStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage unavailable; the preference just won't persist.
    }
  },
};
