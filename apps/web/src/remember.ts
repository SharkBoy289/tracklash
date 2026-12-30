const NAME = "tracklash:name";
const SEARCHES = "tracklash:searches";
const MOST = 8;

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing can refuse storage. You type it again, that's all.
  }
}

export function loadName(): string {
  const name = read(NAME);
  return typeof name === "string" ? name : "";
}
export const saveName = (name: string): void => write(NAME, name.trim());

/** Newest first. */
export function loadSearches(): string[] {
  const list = read(SEARCHES);
  return Array.isArray(list) ? list.filter((s) => typeof s === "string").slice(0, MOST) : [];
}
export function saveSearch(text: string): string[] {
  const list = [text, ...loadSearches().filter((s) => s.toLowerCase() !== text.toLowerCase())].slice(0, MOST);
  write(SEARCHES, list);
  return list;
}
export const clearSearches = (): void => write(SEARCHES, []);

/** All of them for an empty box. While typing only a few, so the results stay on the screen. */
export function matchingSearches(list: string[], typed: string): string[] {
  if (!typed) return list;
  const t = typed.toLowerCase();
  return list.filter((s) => s.toLowerCase().includes(t) && s.toLowerCase() !== t).slice(0, 3);
}
