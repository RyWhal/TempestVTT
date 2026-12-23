import React, { useEffect, useRef } from 'react';
import { ChevronRight, Swords, X } from 'lucide-react';
import { useTurn } from '../../hooks/useTurn';
import { useCharacters } from '../../hooks/useCharacters';
import { useSessionStore } from '../../stores/sessionStore';
import { useMapStore } from '../../stores/mapStore';
import { playTurnSound } from '../../lib/audio';

/** Whose turn it is, at the top of the table for as long as a fight is running. */
export const TurnBar: React.FC = () => {
  const { turn, current, order, setTurn, nextTurn } = useTurn();
  const isGM = useSessionStore((state) => Boolean(state.currentUser?.isGm));
  const username = useSessionStore((state) => state.currentUser?.username);
  const { myCharacter } = useCharacters();
  const centerViewportOnToken = useMapStore((state) => state.centerViewportOnToken);

  const isMine = Boolean(current && current.sourceType === 'player' && (
    (myCharacter && current.sourceId === myCharacter.id) || current.sourceName === username));

  const turnKey = turn ? `${turn.round}:${turn.entryId}` : null;
  const lastRung = useRef<string | null>(null);
  useEffect(() => {
    if (isMine && turnKey !== lastRung.current) playTurnSound();
    lastRung.current = turnKey;
  }, [isMine, turnKey]);

  if (!turn) return null;
  const upNext = order.length > 1 ? order[(order.findIndex((entry) => entry.id === turn.entryId) + 1) % order.length] : null;

  return (
    <div
      key={turnKey}
      role="status"
      className={`absolute left-20 top-3 z-20 flex h-10 max-w-[calc(100%-36rem)] items-center gap-2 rounded-full border px-3 text-xs shadow-2xl backdrop-blur-2xl animate-fade-in max-md:left-3 max-md:top-auto max-md:bottom-32 max-md:max-w-[calc(100%-1.5rem)] ${
        isMine ? 'border-amber-400/70 bg-amber-950/80 text-amber-100' : 'border-white/15 bg-slate-950/70 text-slate-100'
      }`}
    >
      <Swords className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span className="shrink-0 text-slate-400">Round {turn.round}</span>
      <button
        onClick={() => current?.sourceId && centerViewportOnToken(current.sourceId, current.sourceType === 'npc' ? 'npc' : 'character')}
        disabled={!current?.sourceId}
        title="Show on the map"
        className="min-w-0 truncate font-semibold enabled:hover:underline"
      >
        {isMine ? 'Your turn' : current?.sourceName ?? (isGM ? 'Pick who is next' : 'The GM is acting')}
      </button>
      {isGM && (
        <>
          <button
            onClick={nextTurn}
            title={upNext ? `Next: ${upNext.sourceName}` : 'Next turn'}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-blue-600 py-1 pl-2.5 pr-1.5 font-semibold text-white hover:bg-blue-500"
          >
            Next <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setTurn(null)}
            title="End the turn count"
            aria-label="End the turn count"
            className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-3 w-3" />
          </button>
        </>
      )}
    </div>
  );
};
