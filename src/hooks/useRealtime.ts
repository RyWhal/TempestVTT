import { useEffect, useRef } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useSessionStore } from '../stores/sessionStore';
import { useMapStore } from '../stores/mapStore';
import { useChatStore } from '../stores/chatStore';
import { useInitiativeStore } from '../stores/initiativeStore';
import { useSession } from './useSession';
import { playDiceRollSound, playRollHighlightSound } from '../lib/audio';
import { getRollHighlight } from '../components/dice/dicePresentation';
import { applyCharacterPlacement, type CharacterPlacement } from '../lib/characterPlacement';
import { cleanConditions } from '../lib/conditions';
import { reconcileDrawings } from '../lib/drawingSync';
import { hasRecentWrite, writeKeys } from '../lib/writeQueue';
import { applyTokenConditions } from './useTokenConditions';
import { announceTurn } from './useTurn';
import {
  dbSessionToSessionPatch,
  dbMapToMap,
  dbMapToMapPatch,
  dbCharacterToCharacter,
  dbCharacterToCharacterPatch,
  dbNPCInstanceToNPCInstance,
  dbNPCInstanceToNPCInstancePatch,
  dbNPCTemplateToNPCTemplate,
  dbSessionPlayerToSessionPlayer,
  dbChatMessageToChatMessage,
  dbDiceRollToDiceRoll,
  dbInitiativeEntryToInitiativeEntry,
  dbInitiativeRollLogToInitiativeRollLog,
  type DbSession,
  type DbMap,
  type DbCharacter,
  type DbNPCInstance,
  type DbNPCTemplate,
  type DbSessionPlayer,
  type DbChatMessage,
  type DbDiceRoll,
  type DbInitiativeEntry,
  type DbInitiativeRollLog,
  type ChatMessage,
  type DiceRoll,
} from '../types';
import {
  clearTokenBroadcastChannel,
  getTokenBroadcastChannel,
  type InitiativeTurnPayload,
  type RecordsDeletedPayload,
  type TokenConditionsPayload,
  type TokenDragPayload,
} from '../lib/tokenBroadcast';
import { useShallow } from 'zustand/react/shallow';

/**
 * A token stays reserved while its holder keeps sending drag updates. If they
 * lose their connection mid-drag no unlock ever comes, so it frees itself.
 */
const TOKEN_LOCK_TIMEOUT_MS = 15_000;

/** Positions from the database are older than a drag this recent. */
const LIVE_DRAG_MS = 600;

const isMissingRelationError = (error: { code?: string; message?: string } | null) =>
  error?.code === '42P01' || error?.message?.toLowerCase().includes('does not exist');

const initiativeRealtimeTableAvailability = new Map<
  'initiative_entries' | 'initiative_roll_logs',
  boolean
>();

export const resetInitiativeRealtimeAvailabilityForTests = () => {
  initiativeRealtimeTableAvailability.clear();
};

export const canUseInitiativeRealtimeTable = async (
  table: 'initiative_entries' | 'initiative_roll_logs'
) => {
  const cachedAvailability = initiativeRealtimeTableAvailability.get(table);
  if (cachedAvailability !== undefined) {
    return cachedAvailability;
  }

  const { error } = await supabase.from(table).select('id').limit(1);
  const isAvailable = !isMissingRelationError(error);
  initiativeRealtimeTableAvailability.set(table, isAvailable);
  return isAvailable;
};

export const useRealtime = () => {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const initiativeChannelRef = useRef<RealtimeChannel | null>(null);
  const shouldResyncRef = useRef(false);
  const currentUserRef = useRef<{
    username: string;
    characterId: string | null;
    isGm: boolean;
  } | null>(null);
  const { loadSessionData } = useSession();
  const {
    session,
    currentUser,
    updateSession,
    addPlayer,
    removePlayer,
    updatePlayer,
    setConnectionStatus,
  } = useSessionStore(
    useShallow((state) => ({
      session: state.session,
      currentUser: state.currentUser,
      updateSession: state.updateSession,
      addPlayer: state.addPlayer,
      removePlayer: state.removePlayer,
      updatePlayer: state.updatePlayer,
      setConnectionStatus: state.setConnectionStatus,
    }))
  );
  const {
    setCharacters,
    setNPCInstances,
    updateMap,
    addMap,
    removeMap,
    setActiveMap,
    updateCharacter,
    addCharacter,
    removeCharacter,
    moveCharacter,
    updateNPCInstance,
    addNPCInstance,
    removeNPCInstance,
    moveNPCInstance,
    setTokenLock,
    clearTokenLock,
  } = useMapStore(
    useShallow((state) => ({
      setCharacters: state.setCharacters,
      setNPCInstances: state.setNPCInstances,
      updateMap: state.updateMap,
      addMap: state.addMap,
      removeMap: state.removeMap,
      setActiveMap: state.setActiveMap,
      updateCharacter: state.updateCharacter,
      addCharacter: state.addCharacter,
      removeCharacter: state.removeCharacter,
      moveCharacter: state.moveCharacter,
      updateNPCInstance: state.updateNPCInstance,
      addNPCInstance: state.addNPCInstance,
      removeNPCInstance: state.removeNPCInstance,
      moveNPCInstance: state.moveNPCInstance,
      setTokenLock: state.setTokenLock,
      clearTokenLock: state.clearTokenLock,
    }))
  );
  const { addMessage, addDiceRoll, clearDiceRolls, announceRemoteRoll } = useChatStore(
    useShallow((state) => ({
      addMessage: state.addMessage,
      addDiceRoll: state.addDiceRoll,
      clearDiceRolls: state.clearDiceRolls,
      announceRemoteRoll: state.announceRemoteRoll,
    }))
  );
  const { upsertEntry, removeEntry, addRollLog } = useInitiativeStore(
    useShallow((state) => ({
      upsertEntry: state.upsertEntry,
      removeEntry: state.removeEntry,
      addRollLog: state.addRollLog,
    }))
  );

  useEffect(() => {
    if (!session?.id || !currentUser?.isGm) {
      useMapStore.getState().setNPCTemplates([]);
      return;
    }
    const channel = supabase.channel(`npc-library:${session.id}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'npc_templates', filter: `session_id=eq.${session.id}`,
      }, (payload) => {
        if (!useSessionStore.getState().currentUser?.isGm) return;
        const store = useMapStore.getState();
        if (payload.eventType === 'DELETE') store.removeNPCTemplate((payload.old as { id: string }).id);
        else store.addNPCTemplate(dbNPCTemplateToNPCTemplate(payload.new as DbNPCTemplate));
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.id, currentUser?.isGm]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    if (!session?.id) {
      setConnectionStatus('disconnected');
      return;
    }

    setConnectionStatus('connecting');

    const sessionId = session.id;
    shouldResyncRef.current = false;
    let cancelled = false;

    // Someone else's roll: queue the small map popup and, for a natural 20 or
    // natural 1, play the sting just after their dice clatter. The same roll
    // arrives twice (broadcast, then the database echo); only the first counts.
    const highlightTimers = new Set<ReturnType<typeof setTimeout>>();
    const announceOtherPlayersRoll = (roll: DiceRoll) => {
      if (roll.username === currentUserRef.current?.username) return;
      if (!announceRemoteRoll(roll)) return;
      const highlight = getRollHighlight(roll);
      if (!highlight) return;
      const timer = setTimeout(() => {
        highlightTimers.delete(timer);
        playRollHighlightSound(highlight);
      }, 450);
      highlightTimers.add(timer);
    };

    const lastDragged = new Map<string, number>();
    const isBeingDragged = (type: 'character' | 'npc', id: string) =>
      Date.now() - (lastDragged.get(`${type}:${id}`) ?? 0) < LIVE_DRAG_MS;

    const channel = supabase.channel(`session:${sessionId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: currentUser?.username || 'anonymous' },
      },
    });

    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'sessions',
        filter: `id=eq.${sessionId}`,
      },
      (payload) => {
        const updated = dbSessionToSessionPatch(payload.new as DbSession);
        updateSession(updated);
        // Someone else taking the GM seat must take the powers with it.
        useSessionStore.getState().reconcileGmRole();

        // The subscription can outlive session hydration and map switches.
        // Settings updates must not re-activate a map and reset zoom/selection.
        if (updated.activeMapId !== (useMapStore.getState().activeMap?.id ?? null)) {
          const activeMap = useMapStore.getState().maps.find((m) => m.id === updated.activeMapId);
          // A map this client has not received yet is activated when it arrives.
          if (activeMap || !updated.activeMapId) setActiveMap(activeMap ?? null);
        }
      }
    );

    for (const event of ['INSERT', 'UPDATE'] as const) {
      channel.on('postgres_changes', {
        event, schema: 'public', table: 'character_map_placements',
        filter: `session_id=eq.${sessionId}`,
      }, (payload) => {
        const placement = payload.new as CharacterPlacement;
        // Our own save coming back; a newer move may already be on screen.
        if (hasRecentWrite(writeKeys.placement(placement.map_id, placement.character_id))) return;
        if (placement.is_placed && isBeingDragged('character', placement.character_id)) return;
        applyCharacterPlacement(placement);
      });
    }

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'maps',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const map = dbMapToMap(payload.new as DbMap);
          if (useMapStore.getState().maps.some((known) => known.id === map.id)) return;
          addMap(map);
          if (useSessionStore.getState().session?.activeMapId === map.id) setActiveMap(map);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'maps',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const updated = dbMapToMapPatch(payload.new as DbMap);
          if (hasRecentWrite(writeKeys.fog(updated.id))) delete updated.fogData;
          if (hasRecentWrite(writeKeys.effects(updated.id))) delete updated.effectData;
          if (updated.drawingData) {
            const local = useMapStore.getState().maps.find((map) => map.id === updated.id);
            updated.drawingData = reconcileDrawings(local?.drawingData ?? [], updated.drawingData);
          }
          updateMap(updated.id, updated);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'maps',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          removeMap((payload.old as { id: string }).id);
        }
      );


    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'characters',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const character = dbCharacterToCharacter(payload.new as DbCharacter);
          if (useMapStore.getState().characters.some((known) => known.id === character.id)) return;
          addCharacter(character);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'characters',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const updated = dbCharacterToCharacterPatch(payload.new as DbCharacter);
          if (hasRecentWrite(writeKeys.conditions('character', updated.id))) delete updated.conditions;
          const position = useMapStore.getState().tokenPositionsByMap[
            useMapStore.getState().activeMap?.id ?? ''
          ]?.characters[updated.id];
          updateCharacter(updated.id, position
            ? { ...updated, positionX: position.x, positionY: position.y }
            : updated);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'characters',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          removeCharacter((payload.old as { id: string }).id);
        }
      );


    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'npc_instances',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const instance = dbNPCInstanceToNPCInstance(payload.new as DbNPCInstance);
          if (useMapStore.getState().npcInstances.some((known) => known.id === instance.id)) return;
          addNPCInstance(instance);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'npc_instances',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const updated = dbNPCInstanceToNPCInstancePatch(payload.new as DbNPCInstance);
          if (hasRecentWrite(writeKeys.npcPosition(updated.id)) || isBeingDragged('npc', updated.id)) {
            delete updated.positionX;
            delete updated.positionY;
          }
          if (hasRecentWrite(writeKeys.conditions('npc', updated.id))) delete updated.conditions;
          updateNPCInstance(updated.id, updated);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'npc_instances',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          removeNPCInstance((payload.old as { id: string }).id);
        }
      );

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'session_players',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          addPlayer(dbSessionPlayerToSessionPlayer(payload.new as DbSessionPlayer));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'session_players',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const updatedPlayer = dbSessionPlayerToSessionPlayer(payload.new as DbSessionPlayer);
          updatePlayer(updatedPlayer.id, updatedPlayer);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'session_players',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          removePlayer((payload.old as { id: string }).id);
        }
      );

    channel.on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        addMessage(dbChatMessageToChatMessage(payload.new as DbChatMessage));
      }
    );

    channel.on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'dice_rolls',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        const roll = dbDiceRollToDiceRoll(payload.new as DbDiceRoll);
        const activeUser = currentUserRef.current;
        if (roll.visibility === 'public') {
          addDiceRoll(roll, false);
          announceOtherPlayersRoll(roll);
        } else if (roll.visibility === 'gm_only' && activeUser?.isGm) {
          addDiceRoll(roll, false);
          announceOtherPlayersRoll(roll);
        } else if (roll.visibility === 'self' && roll.username === activeUser?.username) {
          addDiceRoll(roll, false);
        }
      }
    );

    const resyncSessionState = async () => {
      await loadSessionData(sessionId);
    };

    const username = currentUser?.username;
    const turnTimers = new Set<ReturnType<typeof setTimeout>>();
    channel
      .on('presence', { event: 'sync' }, () => {
        useSessionStore.getState().setOnlineUsernames(Object.keys(channel.presenceState()));
      })
      .on('presence', { event: 'join' }, ({ key }) => {
        // The turn is not stored, so the GM tells whoever sits down mid-fight,
        // once their own channels have had a moment to open.
        const { turn } = useInitiativeStore.getState();
        if (turn && key !== username) turnTimers.add(setTimeout(() => announceTurn(useInitiativeStore.getState().turn), 2000));
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        // They cannot be holding a token any more, unless another tab is open.
        if (!(key in channel.presenceState())) useMapStore.getState().clearTokenLocksHeldBy(key);
      });

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setConnectionStatus('connected');
        if (username) void channel.track({ onlineAt: new Date().toISOString() });
        if (shouldResyncRef.current) {
          shouldResyncRef.current = false;
          void resyncSessionState();
        }
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
        setConnectionStatus('reconnecting');
        shouldResyncRef.current = true;
      }
    });

    channelRef.current = channel;
    const tokenChannel = getTokenBroadcastChannel(sessionId);
    const buildTokenKey = (type: 'character' | 'npc', id: string) => `${type}:${id}`;

    const lockTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const releaseLock = (tokenKey: string) => {
      clearTimeout(lockTimers.get(tokenKey));
      lockTimers.delete(tokenKey);
      clearTokenLock(tokenKey);
    };
    const holdLock = (tokenKey: string, holder: string) => {
      clearTimeout(lockTimers.get(tokenKey));
      lockTimers.set(tokenKey, setTimeout(() => releaseLock(tokenKey), TOKEN_LOCK_TIMEOUT_MS));
      if (useMapStore.getState().tokenLocks[tokenKey] !== holder) setTokenLock(tokenKey, holder);
    };

    tokenChannel.on('broadcast', { event: 'token_move' }, ({ payload }) => {
      const movePayload = payload as {
        sessionId: string;
        tokenId: string;
        tokenType: 'character' | 'npc';
        mapId?: string;
        x: number;
        y: number;
      };

      if (movePayload.sessionId !== sessionId) return;

      if (movePayload.tokenType === 'character') {
        moveCharacter(movePayload.tokenId, movePayload.x, movePayload.y, movePayload.mapId);
      } else {
        moveNPCInstance(movePayload.tokenId, movePayload.x, movePayload.y, movePayload.mapId);
      }
    });

    tokenChannel.on('broadcast', { event: 'token_lock' }, ({ payload }) => {
      const lockPayload = payload as {
        sessionId: string;
        tokenId: string;
        tokenType: 'character' | 'npc';
        username: string;
      };

      if (lockPayload.sessionId !== sessionId) return;
      holdLock(buildTokenKey(lockPayload.tokenType, lockPayload.tokenId), lockPayload.username);
    });

    tokenChannel.on('broadcast', { event: 'token_unlock' }, ({ payload }) => {
      const lockPayload = payload as {
        sessionId: string;
        tokenId: string;
        tokenType: 'character' | 'npc';
        username: string;
      };

      if (lockPayload.sessionId !== sessionId) return;
      releaseLock(buildTokenKey(lockPayload.tokenType, lockPayload.tokenId));
    });

    // Where a token is while someone still holds it. Shown, never saved.
    tokenChannel.on('broadcast', { event: 'token_drag' }, ({ payload }) => {
      const drag = payload as TokenDragPayload;
      if (drag?.sessionId !== sessionId || typeof drag.mapId !== 'string' || !Array.isArray(drag.tokens)) return;
      const tokens = drag.tokens.filter((token) =>
        Number.isFinite(token?.x) && Number.isFinite(token?.y) &&
        (token.tokenType === 'character' || token.tokenType === 'npc'));
      useMapStore.getState().moveTokens(
        drag.mapId,
        tokens.map(({ tokenId, tokenType, x, y }) => ({ id: tokenId, type: tokenType, x, y }))
      );
      tokens.forEach(({ tokenId, tokenType }) => {
        const tokenKey = buildTokenKey(tokenType, tokenId);
        lastDragged.set(tokenKey, Date.now());
        holdLock(tokenKey, drag.username);
      });
    });

    tokenChannel.on('broadcast', { event: 'token_conditions' }, ({ payload }) => {
      const update = payload as TokenConditionsPayload;
      if (update?.sessionId !== sessionId) return;
      if (update.tokenType !== 'character' && update.tokenType !== 'npc') return;
      applyTokenConditions(update.tokenType, update.tokenId, cleanConditions(update.conditions));
    });

    tokenChannel.on('broadcast', { event: 'records_deleted' }, ({ payload }) => {
      const deleted = payload as RecordsDeletedPayload;
      if (deleted?.sessionId !== sessionId || !Array.isArray(deleted.ids)) return;
      const remove = {
        map: removeMap,
        character: removeCharacter,
        npc_instance: removeNPCInstance,
        npc_template: useMapStore.getState().removeNPCTemplate,
        player: removePlayer,
        initiative_entry: removeEntry,
      }[deleted.kind];
      if (remove) deleted.ids.forEach((id) => remove(id));
    });

    tokenChannel.on('broadcast', { event: 'initiative_turn' }, ({ payload }) => {
      const update = payload as InitiativeTurnPayload;
      if (update?.sessionId !== sessionId) return;
      const { turn } = update;
      if (turn !== null && (!Number.isInteger(turn?.round) || (turn.entryId !== null && typeof turn.entryId !== 'string'))) return;
      useInitiativeStore.getState().setTurn(turn && { entryId: turn.entryId, round: turn.round });
    });

    tokenChannel.on('broadcast', { event: 'chat_message' }, ({ payload }) => {
      const chatPayload = payload as {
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

      if (chatPayload.sessionId !== sessionId) return;
      addMessage(chatPayload.message as ChatMessage);
    });

    tokenChannel.on('broadcast', { event: 'dice_roll' }, ({ payload }) => {
      const rollPayload = payload as {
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

      if (rollPayload.sessionId !== sessionId) return;
      const roll = rollPayload.roll as DiceRoll;
      const activeUser = currentUserRef.current;
      if (roll.visibility === 'public') {
        addDiceRoll(roll, false);
        playDiceRollSound();
        announceOtherPlayersRoll(roll);
      } else if (roll.visibility === 'gm_only' && activeUser?.isGm) {
        addDiceRoll(roll, false);
        playDiceRollSound();
        announceOtherPlayersRoll(roll);
      } else if (roll.visibility === 'self' && roll.username === activeUser?.username) {
        addDiceRoll(roll, false);
        playDiceRollSound();
      }
    });

    tokenChannel.on('broadcast', { event: 'dice_rolls_cleared' }, ({ payload }) => {
      const clearPayload = payload as {
        sessionId: string;
      };

      if (clearPayload.sessionId !== sessionId) return;
      clearDiceRolls();
    });

    tokenChannel.on('broadcast', { event: 'active_map' }, ({ payload }) => {
      const mapPayload = payload as {
        sessionId: string;
        mapId: string;
      };

      if (mapPayload.sessionId !== sessionId) return;
      const nextMap = useMapStore.getState().maps.find((map) => map.id === mapPayload.mapId);
      if (!nextMap) {
        // Not received yet: remember it, so it opens as soon as it arrives.
        updateSession({ activeMapId: mapPayload.mapId });
      } else if (useMapStore.getState().activeMap?.id !== nextMap.id) {
        setActiveMap(nextMap);
      }
    });

    tokenChannel.on('broadcast', { event: 'map_ping' }, ({ payload }) => {
      const pingPayload = payload as {
        sessionId: string;
        mapId: string;
        x: number;
        y: number;
        id: string;
        username?: string;
      };

      if (!pingPayload || pingPayload.sessionId !== sessionId || typeof pingPayload.mapId !== 'string'
          || !Number.isFinite(pingPayload.x) || !Number.isFinite(pingPayload.y)) return;
      useMapStore.getState().addPing({
        id: pingPayload.id || `ping_${Date.now()}_${Math.random()}`,
        mapId: pingPayload.mapId,
        x: pingPayload.x,
        y: pingPayload.y,
        createdAt: Date.now(),
        username: typeof pingPayload.username === 'string' ? pingPayload.username.slice(0, 80) : undefined,
      });
    });

    const connectInitiativeChannel = async () => {
      const hasInitiativeEntriesTable = await canUseInitiativeRealtimeTable('initiative_entries');
      if (!hasInitiativeEntriesTable || cancelled) {
        return;
      }

      const initiativeChannel = supabase.channel(`initiative:${sessionId}`);

      initiativeChannel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'initiative_entries',
            filter: `session_id=eq.${sessionId}`,
          },
          (payload) => {
            upsertEntry(dbInitiativeEntryToInitiativeEntry(payload.new as DbInitiativeEntry));
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'initiative_entries',
            filter: `session_id=eq.${sessionId}`,
          },
          (payload) => {
            upsertEntry(dbInitiativeEntryToInitiativeEntry(payload.new as DbInitiativeEntry));
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'DELETE',
            schema: 'public',
            table: 'initiative_entries',
            filter: `session_id=eq.${sessionId}`,
          },
          (payload) => {
            removeEntry((payload.old as { id: string }).id);
          }
        );

      const hasInitiativeLogsTable = await canUseInitiativeRealtimeTable('initiative_roll_logs');
      if (hasInitiativeLogsTable) {
        initiativeChannel.on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'initiative_roll_logs',
            filter: `session_id=eq.${sessionId}`,
          },
          (payload) => {
            addRollLog(dbInitiativeRollLogToInitiativeRollLog(payload.new as DbInitiativeRollLog));
          }
        );
      }

      initiativeChannel.subscribe();
      initiativeChannelRef.current = initiativeChannel;
    };

    void connectInitiativeChannel();

    return () => {
      cancelled = true;
      highlightTimers.forEach((timer) => clearTimeout(timer));
      highlightTimers.clear();
      lockTimers.forEach((timer) => clearTimeout(timer));
      lockTimers.clear();
      turnTimers.forEach((timer) => clearTimeout(timer));
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (initiativeChannelRef.current) {
        supabase.removeChannel(initiativeChannelRef.current);
        initiativeChannelRef.current = null;
      }
      clearTokenBroadcastChannel();
    };
  }, [
    session?.id,
    currentUser?.username,
    updateSession,
    addPlayer,
    removePlayer,
    updatePlayer,
    setCharacters,
    setNPCInstances,
    updateMap,
    addMap,
    removeMap,
    setActiveMap,
    updateCharacter,
    addCharacter,
    removeCharacter,
    moveCharacter,
    updateNPCInstance,
    addNPCInstance,
    removeNPCInstance,
    moveNPCInstance,
    setTokenLock,
    clearTokenLock,
    addMessage,
    addDiceRoll,
    clearDiceRolls,
    announceRemoteRoll,
    upsertEntry,
    removeEntry,
    addRollLog,
    setConnectionStatus,
    loadSessionData,
  ]);

  return {
    isConnected: useSessionStore((state) => state.connectionStatus === 'connected'),
  };
};
