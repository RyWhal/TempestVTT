import type { RollMode } from '../types';

const SIDES = [4, 6, 8, 10, 12, 20, 100];
const MODES: Record<string, RollMode> = {
  adv: 'advantage', advantage: 'advantage', dis: 'disadvantage', disadvantage: 'disadvantage',
};

export type RollCommand = { expression: string; mode: RollMode } | { error: string };

/**
 * Read "/roll 2d6+3" or "/r d20+5 adv" from the chat box. Returns null for
 * anything that is not a roll, so it is sent as an ordinary message.
 */
export const parseRollCommand = (text: string): RollCommand | null => {
  const match = /^\/r(?:oll)?(?:\s+(.*))?$/i.exec(text.trim());
  if (!match) return null;

  const words = (match[1] ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const mode = MODES[words[words.length - 1]];
  if (mode) words.pop();
  const dice = words.join('');

  if (!/^\d*d\d+(\+\d*d\d+|[+-]\d+)*$/.test(dice)) {
    return { error: 'Try something like /roll 2d6+3 or /roll d20+5 adv' };
  }
  for (const [, count, sides] of dice.matchAll(/(\d*)d(\d+)/g)) {
    if (!SIDES.includes(Number(sides))) return { error: `There is no d${sides} on this table` };
    if (count !== '' && Number(count) < 1) return { error: 'Roll at least one die' };
  }
  return { expression: dice.replace(/(^|\+)d/g, '$11d'), mode: mode ?? 'normal' };
};
