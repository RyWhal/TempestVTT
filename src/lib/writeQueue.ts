// Serialize writes to the same resource, including writes from separate hook instances.
// A failed request must not prevent subsequent edits from being saved.
const writes = new Map<string, Promise<unknown>>();
const settledAt = new Map<string, number>();

/**
 * How long after a save its own database echo may still be on the way. An echo
 * describes the past: without this window, an older one lands on top of a newer
 * local edit and the token or fog visibly jumps back.
 */
const ECHO_WINDOW_MS = 1500;

export function enqueueWrite<T>(key: string, write: () => Promise<T>): Promise<T> {
  const next = (writes.get(key) ?? Promise.resolve()).catch(() => undefined).then(write);
  writes.set(key, next);
  void next.finally(() => {
    settledAt.set(key, Date.now());
    if (writes.get(key) === next) writes.delete(key);
  }).catch(() => undefined);
  return next;
}

/** True while this client is saving `key`, and until its echo has had time to arrive. */
export function hasRecentWrite(key: string): boolean {
  if (writes.has(key)) return true;
  const settled = settledAt.get(key);
  if (settled === undefined) return false;
  if (Date.now() - settled < ECHO_WINDOW_MS) return true;
  settledAt.delete(key);
  return false;
}

export const writeKeys = {
  fog: (mapId: string) => `fog:${mapId}`,
  drawings: (mapId: string) => `drawings:${mapId}`,
  effects: (mapId: string) => `effects:${mapId}`,
  placement: (mapId: string, characterId: string) => `placement:${mapId}:${characterId}`,
  npcPosition: (instanceId: string) => `npc-position:${instanceId}`,
  conditions: (type: 'character' | 'npc', id: string) => `conditions:${type}:${id}`,
};

export const resetWriteQueueForTests = () => {
  writes.clear();
  settledAt.clear();
  versions.clear();
  lastSaved.clear();
};

export type SaveResult = { success: boolean; error?: string };

const versions = new Map<string, number>();
const lastSaved = new Map<string, unknown>();

/**
 * Show a change at once and save it in the background, for values that are
 * replaced whole (a token's position, a map's fog). A save that a newer one has
 * overtaken is skipped. If the newest fails, the last value the server accepted
 * comes back.
 */
export function saveLatest<T>(
  key: string,
  { current, next, apply, persist }: {
    current: T;
    next: T;
    apply: (value: T) => void;
    /** Resolves to an error message, or null when saved. */
    persist: (value: T) => Promise<string | null>;
  }
): Promise<SaveResult> {
  if (!writes.has(key)) lastSaved.set(key, current);
  const version = (versions.get(key) ?? 0) + 1;
  versions.set(key, version);
  apply(next);

  return enqueueWrite(key, async () => {
    if (versions.get(key) !== version) return { success: true };
    let error: string | null;
    try {
      error = await persist(next);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Unknown error';
    }
    if (error === null) {
      lastSaved.set(key, next);
      return { success: true };
    }
    if (versions.get(key) === version) apply(lastSaved.get(key) as T);
    return { success: false, error };
  });
}

/** The part of a failed edit still on screen, set back to its earlier values. */
export function changedBack<T extends object>(before: T, now: T, edit: Partial<T>): Partial<T> {
  const patch: Partial<T> = {};
  for (const field of Object.keys(edit) as Array<keyof T>) {
    if (now[field] === edit[field]) patch[field] = before[field];
  }
  return patch;
}
