import type { DrawingRegion } from '../types';

/**
 * Several people draw on one map, and every change event carries the whole
 * list as it was in the database at that moment. An event can therefore be
 * older than what this client has just drawn or erased. These marks remember
 * those edits until the events in flight have caught up.
 */
const KEEP_MS = 1500;
const added = new Map<string, number>();
const erased = new Map<string, number>();

const isMarked = (marks: Map<string, number>, id: string) => {
  const until = marks.get(id);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  marks.delete(id);
  return false;
};

/** Call when the edit starts; the returned function starts the countdown. */
const mark = (marks: Map<string, number>, ids: string[]) => {
  ids.forEach((id) => marks.set(id, Infinity));
  return (saved: boolean) =>
    ids.forEach((id) => (saved ? marks.set(id, Date.now() + KEEP_MS) : marks.delete(id)));
};

export const markDrawingsAdded = (ids: string[]) => mark(added, ids);
export const markDrawingsErased = (ids: string[]) => mark(erased, ids);

/** The database's list, plus this client's edits it does not include yet. */
export function reconcileDrawings(local: DrawingRegion[], incoming: DrawingRegion[]): DrawingRegion[] {
  const known = new Set(incoming.map((drawing) => drawing.id));
  return [
    ...incoming.filter((drawing) => !isMarked(erased, drawing.id)),
    ...local.filter((drawing) => !known.has(drawing.id) && isMarked(added, drawing.id)),
  ];
}
