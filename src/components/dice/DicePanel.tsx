import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dices, EyeOff, RotateCw } from 'lucide-react';
import { useChat } from '../../hooks/useChat';
import { useCharacters } from '../../hooks/useCharacters';
import { useDiceSettingsStore } from '../../stores/diceSettingsStore';
import { useChatStore } from '../../stores/chatStore';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import { useSessionStore } from '../../stores/sessionStore';
import { buildDiceExpression, getPlotDieFaceName, normalizePlotDieResult } from '../../lib/dice';
import { useToast } from '../shared/Toast';
import type { DiceRoll, RollAttempt, RollMode, RollVisibility } from '../../types';

import { playDiceRollSound, playRollHighlightSound } from '../../lib/audio';
import { getResultsHighlight, getRollHighlight } from './dicePresentation';
import { EmptyState } from '../shared/EmptyState';

const DICE_TYPES = [4, 6, 8, 10, 12, 20, 100] as const;
const ROLL_MODE_OPTIONS: Array<{ value: RollMode; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'advantage', label: 'Advantage' },
  { value: 'disadvantage', label: 'Disadvantage' },
];

const DiceIcon: React.FC<{ sides: number; className?: string }> = ({ sides, className = 'h-5 w-5' }) => {
  switch (sides) {
    case 4:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="12 2 2 20 22 20" />
          <line x1="12" y1="2" x2="12" y2="20" opacity="0.35" />
          <text x="12" y="16.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">4</text>
        </svg>
      );
    case 6:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <text x="12" y="15.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="9.5" fontWeight="bold">6</text>
        </svg>
      );
    case 8:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="12 2 21.5 12 12 22 2.5 12" />
          <line x1="2.5" y1="12" x2="21.5" y2="12" opacity="0.35" />
          <text x="12" y="15.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="9" fontWeight="bold">8</text>
        </svg>
      );
    case 100:
    case 10:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="12 2 21 8 16.5 21 7.5 21 3 8" />
          <text x="12" y="14.8" textAnchor="middle" fill="currentColor" stroke="none" fontSize={sides === 100 ? "6.5" : "8"} fontWeight="bold">{sides}</text>
        </svg>
      );
    case 12:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="12 2 21.5 8.9 17.9 20 6.1 20 2.5 8.9" />
          <text x="12" y="14.8" textAnchor="middle" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">12</text>
        </svg>
      );
    case 20:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <polygon points="12 2 21.5 7.5 21.5 16.5 12 22 2.5 16.5 2.5 7.5" />
          <polygon points="12 2 17 8 7 8" opacity="0.35" />
          <text x="12" y="15.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">20</text>
        </svg>
      );
    default:
      return null;
  }
};

export const DicePanel: React.FC = () => {
  const { showToast } = useToast();
  const { diceRolls, rollDice, clearDiceHistory } = useChat();
  const { myCharacter } = useCharacters();
  const session = useSessionStore((state) => state.session);
  const currentUser = useSessionStore((state) => state.currentUser);
  const showDiceAnimations = useDiceSettingsStore(state => state.showDiceAnimations);
  const setShowDiceAnimations = useDiceSettingsStore(state => state.setShowDiceAnimations);
  const plotDiceFeatureEnabled = Boolean(session?.enablePlotDice);
  const isGM = currentUser?.isGm ?? false;

  const [dice, setDice] = useState<Record<number, number>>({});
  const [modifier, setModifier] = useState(0);
  const [plotDieEnabled, setPlotDieEnabled] = useState(false);
  const [rollMode, setRollMode] = useState<RollMode>('normal');
  const [visibility, setVisibility] = useState<RollVisibility>('public');
  const [isRolling, setIsRolling] = useState(false);

  const addDie = (sides: number) => {
    setDice((prev) => ({
      ...prev,
      [sides]: Math.min((prev[sides] || 0) + 1, 20),
    }));
  };

  const removeDie = (sides: number) => {
    setDice((prev) => ({
      ...prev,
      [sides]: Math.max((prev[sides] || 0) - 1, 0),
    }));
  };

  const clearDice = () => {
    setDice({});
    setModifier(0);
    setPlotDieEnabled(false);
    setRollMode('normal');
  };

  const handleRoll = async () => {
    const expression = isPlotOnly ? 'Plot die' : buildDiceExpression(dice, modifier);
    if (!canRoll) return;

    playDiceRollSound();
    setIsRolling(true);
    const result = await rollDice(expression || '0', {
      visibility,
      plotDieEnabled: hasPlotDie,
      characterName: myCharacter?.name,
      mode: isPlotOnly ? 'normal' : rollMode,
    });
    setIsRolling(false);

    if (!result.success) {
      showToast(result.error || 'Failed to roll dice', 'error');
    } else if (!showDiceAnimations) {
      // With 3D dice on, the overlay plays this when the dice settle.
      playRollHighlightSound(getResultsHighlight(result.results));
    }
  };

  /** The same dice again, for a player who attacks three times in a row. */
  const handleRollAgain = async (roll: DiceRoll) => {
    if (isRolling) return;
    playDiceRollSound();
    setIsRolling(true);
    const result = await rollDice(roll.rollExpression, {
      visibility: roll.visibility,
      plotDieEnabled: plotDiceFeatureEnabled && Boolean(roll.plotDiceResults?.length),
      characterName: myCharacter?.name,
      mode: roll.rollResults.mode ?? 'normal',
    });
    setIsRolling(false);
    if (!result.success) showToast(result.error || 'Failed to roll dice', 'error');
    else if (!showDiceAnimations) playRollHighlightSound(getResultsHighlight(result.results));
  };

  const standardDiceCount = Object.values(dice).reduce((a, b) => a + b, 0);
  const hasPlotDie = plotDiceFeatureEnabled && plotDieEnabled;
  const isPlotOnly = hasPlotDie && standardDiceCount === 0;
  const totalDice = standardDiceCount + (hasPlotDie ? 1 : 0);
  const canRoll = !isRolling && totalDice > 0;

  const handleClearHistory = async () => {
    if (!isGM) return;
    if (!confirm('Clear all shared dice roll history for this session?')) return;

    const result = await clearDiceHistory();
    if (result.success) {
      showToast('Dice roll history cleared', 'success');
    } else {
      showToast(result.error || 'Failed to clear dice history', 'error');
    }
  };

  // Sort newest rolls first (at top)
  const sortedRolls = useMemo(() => [...diceRolls].reverse(), [diceRolls]);

  // Rolls that arrive while the panel is open pop in. History that was already
  // there (or arrives in bulk when the session loads) stays still.
  const seenRollIds = useRef<Set<string> | null>(null);
  const [freshRollIds, setFreshRollIds] = useState<ReadonlySet<string>>(() => new Set());
  useLayoutEffect(() => {
    const seen = seenRollIds.current;
    const ids = diceRolls.map((roll) => roll.id);
    if (!seen) {
      seenRollIds.current = new Set(ids);
      return;
    }
    const arrived = ids.filter((id) => !seen.has(id));
    arrived.forEach((id) => seen.add(id));
    if (arrived.length > 0 && arrived.length <= 2) {
      setFreshRollIds((previous) => new Set([...previous, ...arrived]));
    }
  }, [diceRolls]);

  const diceInFlight = useChatStore(
    (state) => state.rollAnimationQueue.length > 0 && state.revealedRollId !== state.rollAnimationQueue[0].id
  );
  const showRolling = isRolling || (showDiceAnimations && diceInFlight);

  return (
    <div className="h-full min-w-0 flex flex-col bg-transparent text-slate-100">
      {/* Iconographic dice controls header */}
      <div className="p-3 border-b border-white/10 space-y-2.5">
        <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-300">
          <span>Show 3D dice <span className="text-[10px] text-slate-500">(this device)</span></span>
          <input
            type="checkbox"
            checked={showDiceAnimations}
            onChange={event => setShowDiceAnimations(event.target.checked)}
            aria-label="Show 3D dice"
            className="h-4 w-4 accent-blue-500"
          />
        </label>
        {/* Dice Shape Selector Row */}
        <div className={`grid ${plotDiceFeatureEnabled ? 'grid-cols-8' : 'grid-cols-7'} gap-1`}>
          {DICE_TYPES.map((sides) => {
            const count = dice[sides] || 0;
            const isActive = count > 0;
            return (
              <button
                key={sides}
                onClick={() => addDie(sides)}
                title={`Add d${sides}`}
                aria-label={`d${sides}`}
                className={`relative min-w-0 flex items-center justify-center p-1 rounded-xl border transition-all ${
                  isActive
                    ? 'border-blue-500/80 bg-blue-600/30 text-blue-300 shadow-lg shadow-blue-500/20'
                    : 'border-white/10 bg-slate-900/40 text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <DiceIcon sides={sides} className="h-6 w-6" />
                {isActive && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 font-mono text-[10px] font-extrabold text-white shadow-md">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
          {plotDiceFeatureEnabled && (
            <button
              type="button"
              aria-label="Plot die"
              aria-pressed={hasPlotDie}
              title="Select plot die (can be rolled alone)"
              onClick={() => setPlotDieEnabled(prev => !prev)}
              className={`min-w-0 flex flex-col items-center justify-center rounded-xl border p-1 transition-all ${
                hasPlotDie
                  ? 'border-amber-400/80 bg-amber-500/20 text-amber-200 shadow-lg shadow-amber-500/10'
                  : 'border-white/10 bg-slate-900/40 text-amber-300 hover:bg-slate-800/60 hover:text-amber-100'
              }`}
            >
              <span aria-hidden="true" className="text-lg leading-4">✦</span>
              <span className="text-[9px] font-bold leading-3">Plot</span>
            </button>
          )}
        </div>

        <p className="mt-2 text-center text-[10px] text-slate-400">
          3D rolls on the map · 20 dice per batch · 100 dice max, including extra attempts and percentile pairs.
        </p>
        {/* Selected Dice Pills & Clear Button */}
        {totalDice > 0 && (
          <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-800/60">
            <div className="flex flex-wrap items-center gap-1">
              {Object.entries(dice).map(
                ([sidesStr, count]) =>
                  count > 0 && (
                    <span
                      key={sidesStr}
                      onClick={() => removeDie(parseInt(sidesStr, 10))}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/90 px-2 py-0.5 font-mono text-[11px] text-blue-300 border border-slate-700/80 cursor-pointer hover:bg-slate-800"
                    >
                      <DiceIcon sides={parseInt(sidesStr, 10)} className="h-3.5 w-3.5 text-blue-400" />
                      <span>{count}d{sidesStr}</span>
                      <span className="text-slate-500 hover:text-rose-400">×</span>
                    </span>
                  )
              )}
              {hasPlotDie && (
                <button
                  type="button"
                  aria-label="Remove plot die"
                  onClick={() => setPlotDieEnabled(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/20"
                >
                  Plot die <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
            <button
              onClick={clearDice}
              className="text-[11px] text-slate-400 hover:text-slate-200 underline ml-2"
            >
              Clear
            </button>
          </div>
        )}

        {/* Modifier, Mode, Visibility & Roll Action Bar */}
        <div className="grid grid-cols-12 gap-1.5 items-center text-xs">
          <div className="col-span-4 flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/80 px-2 py-1">
            <button
              onClick={() => setModifier((prev) => prev - 1)}
              disabled={isPlotOnly}
              className="text-slate-400 hover:text-slate-200 font-bold px-1 disabled:opacity-40"
            >
              -
            </button>
            <span className="font-mono text-xs font-semibold text-slate-200">
              {isPlotOnly ? '—' : modifier >= 0 ? `+${modifier}` : modifier}
            </span>
            <button
              onClick={() => setModifier((prev) => prev + 1)}
              disabled={isPlotOnly}
              className="text-slate-400 hover:text-slate-200 font-bold px-1 disabled:opacity-40"
            >
              +
            </button>
          </div>

          <select
            aria-label="Roll mode"
            disabled={isPlotOnly}
            value={isPlotOnly ? 'normal' : rollMode}
            onChange={(e) => setRollMode(e.target.value as RollMode)}
            className="col-span-8 min-w-0 rounded-xl border border-slate-800/80 bg-slate-900/80 px-2 py-1 text-xs text-slate-200 focus:outline-none disabled:opacity-40"
          >
            {ROLL_MODE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="col-span-12 flex min-w-0 items-center gap-1">
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as RollVisibility)}
              className="min-w-0 flex-1 rounded-xl border border-slate-800/80 bg-slate-900/80 px-1.5 py-1 text-[11px] text-slate-300 focus:outline-none"
            >
              <option value="public">Public</option>
              <option value="gm_only">GM Only</option>
              <option value="self">Self Only</option>
            </select>

            <button
              onClick={handleRoll}
              disabled={!canRoll}
              className="flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition-transform hover:bg-blue-500 active:scale-95 disabled:opacity-40"
            >
              <Dices className={`h-3.5 w-3.5 ${showRolling ? 'animate-dice-wobble' : ''}`} />
              {isRolling ? 'Rolling…' : 'Roll!'}
            </button>
          </div>
        </div>

        {isPlotOnly && <p className="text-[10px] text-amber-200">Plot die only · no modifier or advantage/disadvantage.</p>}
      </div>

      {/* Expanded Roll history */}
      <div className="flex-1 overflow-y-auto p-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            Roll History
          </h3>
          {isGM && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="rounded px-2 py-1 text-xs text-red-300 hover:bg-red-500/10"
            >
              Clear history
            </button>
          )}
        </div>

        {sortedRolls.length === 0 ? (
          <EmptyState
            icon={<Dices className="h-5 w-5" />}
            title="No dice rolls yet"
            hint="Pick some dice above and let them fly."
          />
        ) : (
          <div className="space-y-2">
            {sortedRolls.map((roll) => (
              <DiceRollItem
                key={roll.id}
                roll={roll}
                isFresh={freshRollIds.has(roll.id)}
                onRollAgain={roll.username === currentUser?.username ? handleRollAgain : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface DiceRollItemProps {
  roll: DiceRoll;
  isFresh?: boolean;
  onRollAgain?: (roll: DiceRoll) => void;
}

const HIGHLIGHT_STYLES = {
  crit: {
    label: 'Nat 20',
    card: 'border-amber-400/60 bg-amber-500/[0.07] shadow-amber-500/10',
    chip: 'border-amber-300/60 bg-amber-400/20 text-amber-100',
  },
  fumble: {
    label: 'Nat 1',
    card: 'border-rose-500/50 bg-rose-500/[0.06] shadow-rose-500/10',
    chip: 'border-rose-400/50 bg-rose-500/20 text-rose-100',
  },
} as const;

const DiceRollItem: React.FC<DiceRollItemProps> = ({ roll, isFresh = false, onRollAgain }) => {
  const accent = usePlayerAccent(roll.username);
  const animationsEnabled = useDiceSettingsStore(state => state.showDiceAnimations);
  const pending = useChatStore(state => state.revealedRollId !== roll.id && state.rollAnimationQueue.some(item => item.id === roll.id));
  const active = useChatStore(state => state.rollAnimationQueue[0]?.id === roll.id);
  const attempts = useMemo(() => {
    const rawAttempts = (roll.rollResults as { attempts?: RollAttempt[] })?.attempts;
    if (Array.isArray(rawAttempts) && rawAttempts.length > 0) {
      return rawAttempts;
    }

    const rawRolls = (roll.rollResults as { rolls?: number[] })?.rolls;
    if (Array.isArray(rawRolls)) {
      return [
        {
          dice: [{ type: 'custom', count: rawRolls.length, results: rawRolls }],
          modifier: (roll.rollResults as { modifier?: number })?.modifier ?? 0,
          subtotal: (roll.rollResults as { total?: number })?.total ?? 0,
          total: (roll.rollResults as { total?: number })?.total ?? 0,
          plotDie: null,
        },
      ];
    }

    const legacy = roll.rollResults;
    return [{
      dice: legacy.dice ?? [],
      modifier: legacy.modifier ?? 0,
      subtotal: legacy.total ?? 0,
      total: legacy.total ?? 0,
      plotDie: legacy.plotDie ?? roll.plotDiceResults?.[0] ?? null,
    }];
  }, [roll.rollResults]);

  const mode = (roll.rollResults as { mode?: RollMode })?.mode || 'normal';
  const keptAttemptIndex =
    (roll.rollResults as { keptAttemptIndex?: number })?.keptAttemptIndex ??
    (attempts.length > 1 ? 0 : 0);

  const formattedTime = useMemo(() => {
    if (!roll.createdAt) return '';
    try {
      const d = new Date(roll.createdAt);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }, [roll.createdAt]);

  const resultHidden = animationsEnabled && pending;
  // Hold the highlight back until the dice have settled, so it never spoils the roll.
  const highlightKind = resultHidden ? null : getRollHighlight(roll);
  const highlight = highlightKind ? HIGHLIGHT_STYLES[highlightKind] : null;

  return (
    <div
      data-roll-highlight={highlightKind ?? undefined}
      className={`rounded-2xl border p-2.5 text-xs space-y-1.5 shadow-sm ${
        highlight ? highlight.card : 'border-slate-800/80 bg-slate-900/60'
      } ${isFresh ? 'animate-roll-appear' : ''}`}
      style={{ borderLeft: `3px solid ${accent}` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-slate-400">
        <span className="flex min-w-0 items-center gap-1.5 break-words font-semibold text-slate-200">
          {roll.characterName || roll.username}
          {highlight && (
            <span
              className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider ${highlight.chip} ${
                isFresh && highlightKind === 'crit' ? 'animate-crit-glow' : ''
              }`}
            >
              {highlight.label}
            </span>
          )}
        </span>
        <span className="min-w-0 flex flex-wrap items-center gap-1.5 break-all font-mono text-[10px] text-slate-500">
          {formattedTime && <span>{formattedTime}</span>}
          {formattedTime && <span>•</span>}
          <span>{roll.rollExpression}</span>
          {roll.visibility !== 'public' && (
            <span className="inline-flex items-center gap-0.5 text-slate-400">
              <EyeOff className="h-3 w-3" /> {roll.visibility === 'self' ? 'Self only' : 'GM only'}
            </span>
          )}
          {onRollAgain && !resultHidden && (
            <button
              type="button"
              onClick={() => onRollAgain(roll)}
              title="Roll this again"
              aria-label={`Roll ${roll.rollExpression} again`}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <RotateCw className="h-3 w-3" />
            </button>
          )}
        </span>
      </div>

      {resultHidden ? <div role="status" className="p-2 text-slate-400">{active ? 'Rolling…' : 'Waiting to roll…'}</div> : <div className="space-y-1">
        {attempts.map((att, idx) => {
          const isKept = attempts.length === 1 || keptAttemptIndex === idx;
          const flatRolls = att.dice.flatMap((d) => d.results);
          const plotResult = att.plotDie ? normalizePlotDieResult(att.plotDie) : null;

          return (
            <div
              key={idx}
              className={`rounded-xl border p-2 text-xs transition-colors ${
                isKept
                  ? mode === 'advantage'
                    ? 'border-green-500/40 bg-green-500/10 text-green-200'
                    : mode === 'disadvantage'
                    ? 'border-red-500/40 bg-red-500/10 text-red-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-200'
                  : 'border-slate-800/80 bg-slate-950/40 text-slate-400 opacity-60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span>Result</span>
                {isKept && mode !== 'normal' && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] uppercase font-bold ${
                      mode === 'advantage'
                        ? 'bg-green-500/20 text-green-200'
                        : 'bg-red-500/20 text-red-200'
                    }`}
                  >
                    {mode}
                  </span>
                )}
              </div>
              {flatRolls.length > 0 && <div className="mt-1 font-mono text-[11px] text-slate-300">
                [{flatRolls.join(', ')}]
                {att.modifier !== 0 && (att.modifier > 0 ? ` + ${att.modifier}` : ` ${att.modifier}`)}
              </div>}
              {plotResult && (
                <div className="mt-1 text-[10px] font-semibold text-amber-300">
                  Plot Die: {getPlotDieFaceName(plotResult.face)}
                </div>
              )}
              <div className="mt-1 text-right font-mono font-bold text-sm text-slate-100">
                = {att.total}
              </div>
            </div>
          );
        })}
      </div>}
    </div>
  );
};
