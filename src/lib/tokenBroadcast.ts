import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type TokenMovePayload = {
  sessionId: string;
  tokenId: string;
  tokenType: 'character' | 'npc';
  mapId?: string;
  x: number;
  y: number;
};

export type TokenLockPayload = {
  sessionId: string;
  tokenId: string;
  tokenType: 'character' | 'npc';
  username: string;
};

export type ChatMessagePayload = {
  sessionId: string;
  message: {
    id: string;
    sessionId: string;
    username: string;
    message: string;
    isGmAnnouncement: boolean;
    createdAt: string;
  };
};

export type DiceRollPayload = {
  sessionId: string;
  roll: {
    id: string;
    sessionId: string;
    username: string;
    characterName: string | null;
    rollExpression: string;
    rollResults: unknown;
    visibility: 'public' | 'gm_only' | 'self';
    plotDiceResults: unknown;
    createdAt: string;
  };
};

export type DiceRollHistoryClearedPayload = {
  sessionId: string;
};

export type ActiveMapPayload = {
  sessionId: string;
  mapId: string;
};

let tokenChannel: RealtimeChannel | null = null;
let activeSessionId: string | null = null;
let tokenChannelReady: Promise<void> | null = null;

const CHANNEL_READY_TIMEOUT_MS = 3000;

export const getTokenBroadcastChannel = (sessionId: string) => {
  if (!tokenChannel || activeSessionId !== sessionId) {
    if (tokenChannel) {
      supabase.removeChannel(tokenChannel);
    }

    tokenChannel = supabase.channel(`token-moves:${sessionId}`, {
      config: { broadcast: { self: false } },
    });
    // Settle on any terminal status and on a timeout. Callers await this in
    // save paths (token drops, map switches); if the websocket never joins they
    // must still finish, release their token lock and report the saved result.
    tokenChannelReady = new Promise((resolve) => {
      const timeout = setTimeout(resolve, CHANNEL_READY_TIMEOUT_MS);
      tokenChannel?.subscribe((status) => {
        if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    activeSessionId = sessionId;
  }

  return tokenChannel;
};

export const clearTokenBroadcastChannel = () => {
  if (tokenChannel) {
    supabase.removeChannel(tokenChannel);
  }
  tokenChannel = null;
  activeSessionId = null;
  tokenChannelReady = null;
};

const ensureTokenBroadcastReady = async (sessionId: string) => {
  getTokenBroadcastChannel(sessionId);
  if (tokenChannelReady) {
    await tokenChannelReady;
  }
};

export type MapPingPayload = {
  sessionId: string;
  mapId: string;
  x: number;
  y: number;
  id: string;
  username?: string;
};

/** Where tokens are while someone is still holding them. Never saved. */
export type TokenDragPayload = {
  sessionId: string;
  mapId: string;
  username: string;
  tokens: Array<{ tokenId: string; tokenType: 'character' | 'npc'; x: number; y: number }>;
};

export type TokenConditionsPayload = {
  sessionId: string;
  tokenId: string;
  tokenType: 'character' | 'npc';
  conditions: string[];
};

/**
 * Something was deleted. Postgres change events cannot carry this: a DELETE is
 * matched against the subscription filter using only the primary key, so a
 * subscription filtered on session_id never hears about it.
 */
export type RecordsDeletedPayload = {
  sessionId: string;
  kind: 'map' | 'character' | 'npc_instance' | 'npc_template' | 'player' | 'initiative_entry';
  ids: string[];
};

export type InitiativeTurnPayload = {
  sessionId: string;
  turn: { entryId: string | null; round: number } | null;
};

const send = async (event: string, payload: { sessionId: string }) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({ type: 'broadcast', event, payload });
};

/**
 * Tell the table about something that is already saved. The database is the
 * record and its own change event follows, so a dropped broadcast must never
 * turn a successful save into a reported failure.
 */
const announce = async (event: string, payload: { sessionId: string }) => {
  try {
    await send(event, payload);
  } catch (error) {
    console.warn(`Could not announce ${event}:`, error);
  }
};

export const broadcastTokenMove = (payload: TokenMovePayload) => announce('token_move', payload);
export const broadcastTokenDrag = (payload: TokenDragPayload) => announce('token_drag', payload);
export const broadcastTokenConditions = (payload: TokenConditionsPayload) =>
  announce('token_conditions', payload);
export const broadcastRecordsDeleted = (payload: RecordsDeletedPayload) =>
  announce('records_deleted', payload);
export const broadcastInitiativeTurn = (payload: InitiativeTurnPayload) =>
  announce('initiative_turn', payload);
export const broadcastActiveMap = (payload: ActiveMapPayload) => announce('active_map', payload);
export const broadcastTokenLock = (payload: TokenLockPayload) => send('token_lock', payload);
export const broadcastTokenUnlock = (payload: TokenLockPayload) => send('token_unlock', payload);
export const broadcastChatMessage = (payload: ChatMessagePayload) => send('chat_message', payload);
export const broadcastDiceRoll = (payload: DiceRollPayload) => send('dice_roll', payload);
export const broadcastDiceRollHistoryCleared = (payload: DiceRollHistoryClearedPayload) =>
  send('dice_rolls_cleared', payload);
export const broadcastMapPing = (payload: MapPingPayload) => send('map_ping', payload);
