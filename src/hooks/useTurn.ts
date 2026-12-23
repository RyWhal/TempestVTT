import { useCallback, useMemo } from 'react';
import { useInitiativeStore } from '../stores/initiativeStore';
import { useSessionStore } from '../stores/sessionStore';
import { broadcastInitiativeTurn } from '../lib/tokenBroadcast';
import { turnAfter, turnOrder, type Turn } from '../lib/turnOrder';

/**
 * What the players may hear about a turn. A hidden combatant's id stays with
 * the GM; everyone else only learns that the GM is acting.
 */
export const announceTurn = (turn: Turn | null) => {
  const { session, currentUser } = useSessionStore.getState();
  if (!session || !currentUser?.isGm) return;
  const entry = useInitiativeStore.getState().entries.find((item) => item.id === turn?.entryId);
  void broadcastInitiativeTurn({
    sessionId: session.id,
    turn: turn && { round: turn.round, entryId: entry?.visibility === 'public' ? entry.id : null },
  });
};

export const useTurn = () => {
  const isGM = useSessionStore((state) => Boolean(state.currentUser?.isGm));
  const usesPhases = useSessionStore((state) => Boolean(state.session?.enableInitiativePhase));
  const entries = useInitiativeStore((state) => state.entries);
  const turn = useInitiativeStore((state) => state.turn);

  const order = useMemo(
    () => turnOrder(isGM ? entries : entries.filter((entry) => entry.visibility === 'public'), usesPhases),
    [entries, isGM, usesPhases]
  );
  const current = order.find((entry) => entry.id === turn?.entryId) ?? null;

  const setTurn = useCallback((next: Turn | null) => {
    useInitiativeStore.getState().setTurn(next);
    announceTurn(next);
  }, []);
  const nextTurn = useCallback(() => setTurn(turnAfter(order, turn)), [order, turn, setTurn]);

  return { turn, current, order, setTurn, nextTurn };
};
