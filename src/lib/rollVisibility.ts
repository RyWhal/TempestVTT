import type { DiceRoll } from '../types';

type Viewer = { username: string; isGm: boolean } | null | undefined;

/**
 * Who may see a roll: everyone for a public one, the roller and the GM for a
 * "GM only" one, and nobody but the roller for a "self" one.
 */
export const canSeeRoll = (roll: Pick<DiceRoll, 'visibility' | 'username'>, viewer: Viewer): boolean => {
  if (roll.visibility === 'public') return true;
  if (!viewer) return false;
  return roll.username === viewer.username || (roll.visibility === 'gm_only' && viewer.isGm);
};

/** The same rule as a PostgREST `or` filter, so other people's secret rolls are never downloaded. */
export const visibleRollsFilter = (viewer: Viewer): string => {
  const parts = ['visibility.eq.public'];
  if (viewer) parts.push(`username.eq."${viewer.username.replace(/["\\]/g, '\\$&')}"`);
  if (viewer?.isGm) parts.push('visibility.eq.gm_only');
  return parts.join(',');
};
