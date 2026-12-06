import React, { useEffect, useMemo } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useSessionStore } from '../../stores/sessionStore';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import type { DiceRoll } from '../../types';
import { canViewRoll, getRollHighlight } from './dicePresentation';

const POPUP_LIFETIME_MS = 4500;
const MAX_DICE_SHOWN = 6;

interface MiniDie {
  sides: number;
  value: number;
}

/** The dice of the attempt that counted, flattened for display. */
function keptDice(roll: DiceRoll): { dice: MiniDie[]; hasPlotDie: boolean } {
  const results = roll.rollResults;
  const kept = results?.attempts?.length
    ? results.attempts[results.keptAttemptIndex ?? 0]
    : results
      ? { dice: results.dice, plotDie: results.plotDie ?? roll.plotDiceResults?.[0] ?? null }
      : null;
  const dice: MiniDie[] = [];
  for (const group of kept?.dice ?? []) {
    const sides = Number(String(group.type).slice(1));
    for (const value of group.results ?? []) dice.push({ sides, value });
  }
  return { dice, hasPlotDie: Boolean(kept?.plotDie) };
}

const DIE_OUTLINES: Record<number, string> = {
  4: '12,2.5 22,20.5 2,20.5',
  8: '12,1.5 22,12 12,22.5 2,12',
  10: '12,1.5 21.5,8.5 17,21.5 7,21.5 2.5,8.5',
  12: '12,1.5 21.8,8.6 18,20.5 6,20.5 2.2,8.6',
  20: '12,1.5 21.3,6.8 21.3,17.2 12,22.5 2.7,17.2 2.7,6.8',
  100: '12,1.5 21.5,8.5 17,21.5 7,21.5 2.5,8.5',
};

const MiniDieIcon: React.FC<{ die: MiniDie; colour: string }> = ({ die, colour }) => {
  const outline = DIE_OUTLINES[die.sides];
  const label = String(die.value);
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-7 w-7 shrink-0"
      role="img"
      aria-label={`d${die.sides} showing ${die.value}`}
    >
      {outline ? (
        <polygon points={outline} fill={colour} fillOpacity="0.16" stroke={colour} strokeWidth="1.4" strokeLinejoin="round" />
      ) : (
        <rect x="3" y="3" width="18" height="18" rx="4" fill={colour} fillOpacity="0.16" stroke={colour} strokeWidth="1.4" />
      )}
      <text
        x="12"
        y={die.sides === 4 ? 17.5 : 15.6}
        textAnchor="middle"
        fontSize={label.length > 2 ? 7 : label.length > 1 ? 9 : 10.5}
        fontWeight="700"
        fill="#f8fafc"
      >
        {label}
      </text>
    </svg>
  );
};

const RemoteRollPopup: React.FC<{ roll: DiceRoll; onOpenDice: () => void }> = ({ roll, onOpenDice }) => {
  const accent = usePlayerAccent(roll.username);
  const dismiss = useChatStore((state) => state.dismissRemoteRoll);
  const { dice, hasPlotDie } = useMemo(() => keptDice(roll), [roll]);
  const highlight = useMemo(() => getRollHighlight(roll), [roll]);
  const modifier = roll.rollResults?.attempts?.length
    ? roll.rollResults.attempts[roll.rollResults.keptAttemptIndex ?? 0]?.modifier ?? 0
    : roll.rollResults?.modifier ?? 0;
  const hiddenDice = Math.max(0, dice.length - MAX_DICE_SHOWN);
  const name = roll.characterName || roll.username;

  useEffect(() => {
    const timer = setTimeout(() => dismiss(roll.id), POPUP_LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [dismiss, roll.id]);

  return (
    <button
      type="button"
      onClick={() => {
        dismiss(roll.id);
        onOpenDice();
      }}
      title="Open the dice log"
      data-testid="remote-roll-popup"
      data-roll-highlight={highlight ?? undefined}
      className={`pointer-events-auto flex max-w-[19rem] items-center gap-2.5 rounded-2xl border bg-slate-950/80 py-1.5 pl-2.5 pr-3 text-left shadow-xl backdrop-blur-xl animate-rise-in ${
        highlight === 'crit'
          ? 'border-amber-400/70'
          : highlight === 'fumble'
          ? 'border-rose-500/60'
          : 'border-white/15'
      }`}
      style={{ borderLeft: `3px solid ${accent}` }}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold leading-tight">
          <span className="truncate" style={{ color: accent }}>{name}</span>
          {roll.visibility === 'gm_only' && (
            <span className="shrink-0 rounded border border-white/15 px-1 text-[9px] font-medium text-slate-400">GM only</span>
          )}
          {highlight && (
            <span
              className={`shrink-0 rounded border px-1 text-[9px] font-black uppercase tracking-wider ${
                highlight === 'crit'
                  ? 'border-amber-300/60 bg-amber-400/20 text-amber-100'
                  : 'border-rose-400/50 bg-rose-500/20 text-rose-100'
              }`}
            >
              {highlight === 'crit' ? 'Nat 20' : 'Nat 1'}
            </span>
          )}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-0.5">
          {dice.slice(0, MAX_DICE_SHOWN).map((die, index) => (
            <MiniDieIcon key={index} die={die} colour={accent} />
          ))}
          {hiddenDice > 0 && <span className="px-1 font-mono text-[10px] text-slate-400">+{hiddenDice} more</span>}
          {hasPlotDie && <span aria-label="Plot die" className="px-0.5 text-sm leading-none text-amber-300">✦</span>}
          {modifier !== 0 && (
            <span className="px-1 font-mono text-[11px] text-slate-300">{modifier > 0 ? `+${modifier}` : modifier}</span>
          )}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-center border-l border-white/10 pl-2.5">
        <span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-slate-500">Total</span>
        <span
          className={`font-mono text-xl font-bold leading-tight tabular-nums ${
            highlight === 'crit' ? 'text-amber-300' : highlight === 'fumble' ? 'text-rose-300' : 'text-slate-100'
          }`}
        >
          {roll.rollResults?.total ?? '?'}
        </span>
      </span>
    </button>
  );
};

/**
 * Small, short-lived cards for other players' rolls. They sit beside the
 * toolbar, never over the middle of the map, and stay away entirely while the
 * dice log is open (the roll is already visible there).
 */
export const RemoteRollPopups: React.FC<{ suppressed: boolean; onOpenDice: () => void }> = ({
  suppressed,
  onOpenDice,
}) => {
  const feed = useChatStore((state) => state.remoteRollFeed);
  const clearFeed = useChatStore((state) => state.clearRemoteRollFeed);
  const sessionId = useSessionStore((state) => state.session?.id);
  const viewer = useSessionStore((state) => state.currentUser);

  useEffect(() => {
    if (suppressed) clearFeed();
  }, [suppressed, feed, clearFeed]);

  if (suppressed) return null;
  const visible = feed.filter(
    (roll) => roll.username !== viewer?.username && canViewRoll(roll, sessionId, viewer)
  );
  if (visible.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute left-[4.5rem] top-14 z-20 flex flex-col items-start gap-1.5"
    >
      {visible.map((roll) => (
        <RemoteRollPopup key={roll.id} roll={roll} onOpenDice={onOpenDice} />
      ))}
    </div>
  );
};
