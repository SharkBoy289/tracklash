/** One small text in the browser's storage. Private browsing can refuse it, even for looking, so the storage comes as a function. */
export function getFlag(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}
export function setFlag(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    // Forgotten on the next visit, that's all.
  }
}
