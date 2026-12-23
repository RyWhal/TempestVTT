import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useMapStore } from '../../stores/mapStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useUndoStore } from '../../stores/undoStore';
import { useCharacters } from '../../hooks/useCharacters';
import { useNPCs } from '../../hooks/useNPCs';
import { useToast } from '../shared/Toast';
import { broadcastTokenDrag, broadcastTokenLock, broadcastTokenUnlock } from '../../lib/tokenBroadcast';

export type TokenType = 'character' | 'npc';
export interface TokenMove { id: string; type: TokenType; x: number; y: number }

export const tokenKey = (type: TokenType, id: string) => `${type}:${id}`;

/** How often others see a token that is still being dragged. Moves glide, so 8 a second is smooth. */
const DRAG_BROADCAST_MS = 125;

interface HeldNode { node: any; x: number; y: number }
interface HeldToken extends TokenMove { nodes: HeldNode[] }
interface Drag { mapId: string; dragged: TokenMove; others: HeldToken[] }

/** Where a token stands on a map now, or null if it is not there. */
const positionOf = (mapId: string, type: TokenType, id: string): TokenMove | null => {
  const { npcInstances, tokenPositionsByMap } = useMapStore.getState();
  if (type === 'character') {
    const position = tokenPositionsByMap[mapId]?.characters[id];
    return position ? { id, type, ...position } : null;
  }
  const npc = npcInstances.find((instance) => instance.id === id && instance.mapId === mapId);
  return npc ? { id, type, x: npc.positionX, y: npc.positionY } : null;
};

/** Hidden NPCs are the GM's secret: never tell the table where one is being dragged. */
const isSecret = (type: TokenType, id: string) =>
  type === 'npc' && !useMapStore.getState().npcInstances.find((npc) => npc.id === id)?.isVisible;

export function useTokenMoves({ stageRef, selectedKeys, canMove }: {
  stageRef: RefObject<any>;
  selectedKeys: string[];
  canMove: (type: TokenType, id: string) => boolean;
}) {
  const { moveCharacterPosition } = useCharacters();
  const { moveNPCPosition } = useNPCs();
  const { showToast } = useToast();
  const drag = useRef<Drag | null>(null);
  const lastBroadcast = useRef(0);

  const saveMoves = useCallback(async (mapId: string, moves: TokenMove[]) => {
    const results = await Promise.all(moves.map(({ id, type, x, y }) =>
      type === 'character' ? moveCharacterPosition(id, x, y, mapId) : moveNPCPosition(id, x, y)));
    const failures = results.filter((result) => !result.success);
    return failures.length
      ? { success: false, error: `${failures.length} token move(s) failed: ${failures[0].error || 'Unable to save position'}` }
      : { success: true };
  }, [moveCharacterPosition, moveNPCPosition]);

  /** Save moves, tell the player if that failed, and make them undoable. */
  const commitMoves = useCallback(async (mapId: string, moves: TokenMove[], from: TokenMove[]) => {
    try {
      const result = await saveMoves(mapId, moves);
      if (!result.success) showToast(result.error ?? 'Unable to save token position', 'error');
      else useUndoStore.getState().push({ label: 'move', run: () => saveMoves(mapId, from) });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save token position', 'error');
    }
  }, [saveMoves, showToast]);

  const groupWith = useCallback((mapId: string, type: TokenType, id: string): TokenMove[] => {
    const key = tokenKey(type, id);
    if (!selectedKeys.includes(key)) return [];
    return selectedKeys.flatMap((other) => {
      if (other === key) return [];
      const separator = other.indexOf(':');
      const otherType = other.slice(0, separator) as TokenType;
      const position = positionOf(mapId, otherType, other.slice(separator + 1));
      return position && canMove(otherType, position.id) ? [position] : [];
    });
  }, [selectedKeys, canMove]);

  const setLocks = useCallback((tokens: TokenMove[], held: boolean) => {
    const sessionId = useSessionStore.getState().session?.id;
    const username = useSessionStore.getState().currentUser?.username;
    if (!sessionId || !username) return;
    for (const { id, type } of tokens) {
      const payload = { sessionId, tokenId: id, tokenType: type, username };
      if (held) useMapStore.getState().setTokenLock(tokenKey(type, id), username);
      else useMapStore.getState().clearTokenLock(tokenKey(type, id));
      void (held ? broadcastTokenLock : broadcastTokenUnlock)(payload).catch(() => undefined);
    }
  }, []);

  const startDrag = useCallback((type: TokenType, id: string) => {
    const mapId = useMapStore.getState().activeMap?.id;
    if (!mapId) return;
    const dragged = positionOf(mapId, type, id);
    if (!dragged) return;
    const others = groupWith(mapId, type, id).map((token): HeldToken => ({
      ...token,
      nodes: [`.token:${tokenKey(token.type, token.id)}`, `.token-label:${tokenKey(token.type, token.id)}`]
        .map((name) => stageRef.current?.findOne?.(name))
        .filter(Boolean)
        .map((node) => ({ node, x: node.x(), y: node.y() })),
    }));
    drag.current = { mapId, dragged, others };
    lastBroadcast.current = 0;
    setLocks([dragged, ...others], true);
  }, [groupWith, setLocks, stageRef]);

  /** The rest of the group follows on the canvas itself; nothing re-renders. */
  const moveDrag = useCallback((x: number, y: number) => {
    const held = drag.current;
    if (!held) return;
    const dx = x - held.dragged.x;
    const dy = y - held.dragged.y;
    for (const { nodes } of held.others) {
      for (const { node, x: startX, y: startY } of nodes) node.position({ x: startX + dx, y: startY + dy });
    }

    const now = Date.now();
    if (now - lastBroadcast.current < DRAG_BROADCAST_MS) return;
    const { session, currentUser, onlineUsernames } = useSessionStore.getState();
    // Presence says who is here; when it lists only this player, save the traffic.
    if (!session || !currentUser || onlineUsernames.length === 1) return;
    const tokens = [held.dragged, ...held.others]
      .filter(({ type, id }) => !isSecret(type, id))
      .map((token) => ({
        tokenId: token.id, tokenType: token.type,
        x: Math.round(token.x + dx), y: Math.round(token.y + dy),
      }));
    if (!tokens.length) return;
    lastBroadcast.current = now;
    void broadcastTokenDrag({ sessionId: session.id, mapId: held.mapId, username: currentUser.username, tokens });
  }, []);

  const endDrag = useCallback(async (type: TokenType, id: string, x: number, y: number) => {
    const held = drag.current;
    if (!held || held.dragged.id !== id || held.dragged.type !== type) return;
    drag.current = null;
    const dx = x - held.dragged.x;
    const dy = y - held.dragged.y;
    const from = [held.dragged, ...held.others].map(({ id: tokenId, type: tokenType, x: startX, y: startY }) =>
      ({ id: tokenId, type: tokenType, x: startX, y: startY }));
    try {
      await commitMoves(held.mapId, from.map((token) => ({ ...token, x: token.x + dx, y: token.y + dy })), from);
    } finally {
      setLocks(from, false);
    }
  }, [commitMoves, setLocks]);

  /** Move the selected tokens by an offset, for the arrow keys. */
  const nudge = useCallback((dx: number, dy: number) => {
    const mapId = useMapStore.getState().activeMap?.id;
    if (!mapId || drag.current) return false;
    const from = selectedKeys.flatMap((key) => {
      const separator = key.indexOf(':');
      const type = key.slice(0, separator) as TokenType;
      const position = positionOf(mapId, type, key.slice(separator + 1));
      return position && canMove(type, position.id) ? [position] : [];
    });
    if (!from.length) return false;
    void commitMoves(mapId, from.map((token) => ({ ...token, x: token.x + dx, y: token.y + dy })), from);
    return true;
  }, [selectedKeys, canMove, commitMoves]);

  // A map switch or leaving the table mid-drag must not leave tokens locked.
  useEffect(() => () => {
    const held = drag.current;
    drag.current = null;
    if (held) setLocks([held.dragged, ...held.others], false);
  }, [setLocks]);

  const isDragging = useCallback(() => drag.current !== null, []);

  return { startDrag, moveDrag, endDrag, nudge, isDragging };
}
