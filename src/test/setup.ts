// Node 25+ ships its own `localStorage` global. Without `--localstorage-file` it
// evaluates to undefined, and because the name is already taken Vitest does not
// install jsdom's Storage over it, so every persisted Zustand store breaks.
// Restore what the tests expect: jsdom's Storage in jsdom files, and no
// `localStorage` at all in plain Node files (as on Node 22 and earlier).
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
const nodeStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

if (nodeStorage?.configurable && !(globalThis.localStorage instanceof Object)) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    if (jsdomWindow) {
      Object.defineProperty(globalThis, name, {
        value: jsdomWindow[name],
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as Record<string, unknown>)[name];
    }
  }
}
