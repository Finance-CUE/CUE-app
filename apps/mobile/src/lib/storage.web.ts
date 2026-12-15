/**
 * Khata on the web (S2): the browser keeps the session in localStorage, the
 * same keys the app keeps in the keychain. Signing out clears them.
 */
export const storage = {
  async set(key: string, value: string) {
    window.localStorage.setItem(key, value);
  },

  async get(key: string) {
    return window.localStorage.getItem(key);
  },

  async remove(key: string) {
    window.localStorage.removeItem(key);
  },
};
