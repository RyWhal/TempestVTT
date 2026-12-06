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

export const broadcastTokenMove = async (payload: TokenMovePayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'token_move',
    payload,
  });
};

export const broadcastTokenLock = async (payload: TokenLockPayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'token_lock',
    payload,
  });
};

export const broadcastTokenUnlock = async (payload: TokenLockPayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'token_unlock',
    payload,
  });
};

export const broadcastChatMessage = async (payload: ChatMessagePayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'chat_message',
    payload,
  });
};

export const broadcastDiceRoll = async (payload: DiceRollPayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'dice_roll',
    payload,
  });
};

export const broadcastDiceRollHistoryCleared = async (
  payload: DiceRollHistoryClearedPayload
) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'dice_rolls_cleared',
    payload,
  });
};

export type MapPingPayload = {
  sessionId: string;
  mapId: string;
  x: number;
  y: number;
  id: string;
  username?: string;
};

export const broadcastActiveMap = async (payload: ActiveMapPayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'active_map',
    payload,
  });
};

export const broadcastMapPing = async (payload: MapPingPayload) => {
  await ensureTokenBroadcastReady(payload.sessionId);
  const channel = getTokenBroadcastChannel(payload.sessionId);
  await channel.send({
    type: 'broadcast',
    event: 'map_ping',
    payload,
  });
};
