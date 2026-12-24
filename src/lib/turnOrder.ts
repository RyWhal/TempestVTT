import type { InitiativeEntry } from '../types';

/** Whose turn it is. No entry id means the GM is acting out of the players' sight. */
export interface Turn {
  entryId: string | null;
  round: number;
}

/**
 * The order people act in. With fast and slow turns: fast PCs, fast NPCs, slow
 * PCs, slow NPCs. Otherwise the highest total goes first.
 */
export const turnOrder = (entries: InitiativeEntry[], usesPhases: boolean): InitiativeEntry[] => {
  if (!usesPhases) return [...entries].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  const group = (entry: InitiativeEntry) =>
    (entry.phase === 'fast' ? 0 : 2) + (entry.sourceType === 'player' ? 0 : 1);
  return [...entries].sort((a, b) => group(a) - group(b));
};

/** The turn after this one. Past the last person a new round starts. */
export const turnAfter = (order: InitiativeEntry[], turn: Turn | null): Turn | null => {
  if (order.length === 0) return null;
  const index = turn ? order.findIndex((entry) => entry.id === turn.entryId) : -1;
  if (!turn || index === -1) return { entryId: order[0].id, round: turn?.round ?? 1 };
  return index + 1 < order.length
    ? { entryId: order[index + 1].id, round: turn.round }
    : { entryId: order[0].id, round: turn.round + 1 };
};
