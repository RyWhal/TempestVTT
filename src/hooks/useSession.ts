import { useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { createTable, ensureSignedIn, enterTable, leaveTable } from '../lib/membership';
import { canSeeRoll, visibleRollsFilter } from '../lib/rollVisibility';
import { generateSessionCode } from '../lib/sessionCode';
import { useSessionStore } from '../stores/sessionStore';
import { useMapStore } from '../stores/mapStore';
import { useChatStore } from '../stores/chatStore';
import { useInitiativeStore } from '../stores/initiativeStore';
import { hydrateCharacterPlacements, type CharacterPlacement } from '../lib/characterPlacement';
import {
  dbSessionToSession,
  dbMapToMap,
  dbCharacterToCharacter,
  dbNPCTemplateToNPCTemplate,
  dbNPCInstanceToNPCInstance,
  dbSessionPlayerToSessionPlayer,
  dbChatMessageToChatMessage,
  dbDiceRollToDiceRoll,
  dbInitiativeEntryToInitiativeEntry,
  dbInitiativeRollLogToInitiativeRollLog,
  type DbSession,
  type DbMap,
  type DbCharacter,
  type DbNPCTemplate,
  type DbNPCInstance,
  type DbSessionPlayer,
  type DbChatMessage,
  type DbDiceRoll,
  type DbInitiativeEntry,
  type DbInitiativeRollLog,
  type Session,
} from '../types';
import { useShallow } from 'zustand/react/shallow';
import { broadcastRecordsDeleted } from '../lib/tokenBroadcast';

const inFlightSessionLoads = new Map<string, Promise<void>>();
const pendingSessionReloads = new Set<string>();

export const resetSessionLoadQueueForTests = () => {
  inFlightSessionLoads.clear();
  pendingSessionReloads.clear();
};

export const runDedupedSessionLoad = (
  key: string,
  loader: () => Promise<void>,
  options?: { rerunIfRequested?: boolean }
) => {
  const existingLoad = inFlightSessionLoads.get(key);
  if (existingLoad) {
    if (options?.rerunIfRequested) {
      pendingSessionReloads.add(key);
    }
    return existingLoad;
  }

  let loadPromise: Promise<void> = Promise.resolve();
  loadPromise = (async () => {
    try {
      await loader();
    } finally {
      if (inFlightSessionLoads.get(key) === loadPromise) {
        inFlightSessionLoads.delete(key);
      }

       if (pendingSessionReloads.delete(key)) {
        void runDedupedSessionLoad(key, loader, options);
      }
    }
  })();

  inFlightSessionLoads.set(key, loadPromise);
  return loadPromise;
};

const isMissingRelationError = (error: { code?: string; message?: string } | null) =>
  error?.code === '42P01' || error?.message?.toLowerCase().includes('does not exist');

const resolveSessionId = (explicitSessionId?: string | null) =>
  explicitSessionId ?? useSessionStore.getState().session?.id ?? null;

export const useSession = () => {
  const {
    session,
    currentUser,
    setSession,
    updateSession,
    setCurrentUser,
    setPlayers,
    clearSession,
  } = useSessionStore(
    useShallow((state) => ({
      session: state.session,
      currentUser: state.currentUser,
      setSession: state.setSession,
      updateSession: state.updateSession,
      setCurrentUser: state.setCurrentUser,
      setPlayers: state.setPlayers,
      clearSession: state.clearSession,
    }))
  );

  const {
    setMaps,
    setActiveMap,
    setCharacters,
    setNPCTemplates,
    setNPCInstances,
    clearMapState,
  } = useMapStore(
    useShallow((state) => ({
      setMaps: state.setMaps,
      setActiveMap: state.setActiveMap,
      setCharacters: state.setCharacters,
      setNPCTemplates: state.setNPCTemplates,
      setNPCInstances: state.setNPCInstances,
      clearMapState: state.clearMapState,
    }))
  );

  const { setMessages, setDiceRolls, clearChatState } = useChatStore(
    useShallow((state) => ({
      setMessages: state.setMessages,
      setDiceRolls: state.setDiceRolls,
      clearChatState: state.clearChatState,
    }))
  );
  const { setEntries, setRollLogs, clearInitiativeState } = useInitiativeStore(
    useShallow((state) => ({
      setEntries: state.setEntries,
      setRollLogs: state.setRollLogs,
      clearInitiativeState: state.clearInitiativeState,
    }))
  );

  const createSession = useCallback(
    async (
      sessionName: string,
      username: string,
      options?: { activateSession?: boolean }
    ): Promise<{
      success: boolean;
      code?: string;
      error?: string;
      session?: Session;
      currentUser?: { username: string; characterId: string | null; isGm: boolean };
    }> => {
      try {
        const activateSession = options?.activateSession ?? true;
        // A failed sign-in only matters if the table then can't be reached.
        const problem = await ensureSignedIn();
        const made = problem ? null : await createTable(sessionName, username);
        if (made) {
          if ('error' in made) return { success: false, error: made.error };
          const session = dbSessionToSession(made.session);
          const creator = { username, characterId: null, isGm: true };
          if (activateSession) {
            setSession(session);
            setCurrentUser(creator);
          }
          return { success: true, code: session.code, session, currentUser: creator };
        }

        // No create_table yet (migration 021), or nobody is signed in.
        let code = generateSessionCode();
        let attempts = 0;
        while (attempts < 5) {
          const { data: existing } = await supabase
            .from('sessions')
            .select('id')
            .eq('code', code)
            .single();

          if (!existing) break;
          code = generateSessionCode();
          attempts++;
        }

        const { data: sessionData, error: sessionError } = await supabase
          .from('sessions')
          .insert({
            code,
            name: sessionName,
            current_gm_username: username,
          })
          .select()
          .single();

        if (sessionError || !sessionData) {
          return { success: false, error: problem || sessionError?.message || 'Failed to create session' };
        }

        const newSession = dbSessionToSession(sessionData as DbSession);
        const newCurrentUser = { username, characterId: null, isGm: true };

        const { error: playerError } = await supabase.from('session_players').insert({
          session_id: newSession.id,
          username,
          is_gm: true,
        });

        if (playerError) {
          await supabase.from('sessions').delete().eq('id', newSession.id);
          return { success: false, error: playerError.message };
        }

        if (activateSession) {
          setSession(newSession);
          setCurrentUser(newCurrentUser);
        }

        return {
          success: true,
          code,
          session: newSession,
          currentUser: newCurrentUser,
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [setSession, setCurrentUser]
  );

  const joinSession = useCallback(
    async (
      code: string,
      username: string,
      options?: { hydrateSession?: boolean }
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const hydrateSession = options?.hydrateSession ?? true;
        const problem = await enterTable(code, username);
        const { data: sessionData, error: sessionError } = await supabase
          .from('sessions')
          .select('*')
          .eq('code', code.toUpperCase())
          .single();

        if (sessionError || !sessionData) {
          return { success: false, error: problem || 'Session not found' };
        }

        const joinedSession = dbSessionToSession(sessionData as DbSession);

        const { data: existingPlayer } = await supabase
          .from('session_players')
          .select('id, character_id')
          .eq('session_id', joinedSession.id)
          .eq('username', username)
          .single();

        if (existingPlayer) {
          await supabase
            .from('session_players')
            .update({ last_seen: new Date().toISOString() })
            .eq('id', existingPlayer.id);
        } else {
          const { error: playerError } = await supabase
            .from('session_players')
            .insert({
              session_id: joinedSession.id,
              username,
              is_gm: false,
            });

          if (playerError) {
            return { success: false, error: playerError.message };
          }
        }

        // Coming from another table: its map, chat and initiative stay behind.
        if (useSessionStore.getState().session?.id !== joinedSession.id) {
          clearMapState();
          clearChatState();
          clearInitiativeState();
        }
        setSession(joinedSession);
        // The seat on the session decides, not the player row: the row of a GM
        // who was replaced while away can still carry the old flag.
        const isGm = joinedSession.currentGmUsername === username;
        setCurrentUser({
          username,
          characterId: existingPlayer?.character_id ?? null,
          isGm,
        });

        if (hydrateSession) {
          await loadSessionData(joinedSession.id);
        }

        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [setSession, setCurrentUser, clearMapState, clearChatState, clearInitiativeState]
  );

  const loadSessionData = useCallback(
    async (sessionId: string) => {
      await runDedupedSessionLoad(`core:${sessionId}`, async () => {
        try {
          // Fetch both before touching any store. supabase-js reports failures
          // in `error` rather than throwing, and this runs on every reconnect,
          // exactly when the network is flaky: a failed query must not be read
          // as "this table has no maps" and blank the board.
          const [mapsResult, sessionResult] = await Promise.all([
            supabase
              .from('maps')
              .select('*')
              .eq('session_id', sessionId)
              .order('sort_order', { ascending: true }),
            supabase.from('sessions').select('*').eq('id', sessionId).single(),
          ]);
          if (mapsResult.error) throw new Error(`maps: ${mapsResult.error.message}`);
          if (sessionResult.error) throw new Error(`session: ${sessionResult.error.message}`);

          const mapsData = mapsResult.data;
          const sessionData = sessionResult.data;
          const uploadedMaps = ((mapsData as DbMap[] | null) ?? []).map(dbMapToMap);
          setMaps(uploadedMaps);

          const uploadedSession =
            sessionData && 'id' in sessionData
              ? dbSessionToSession(sessionData as DbSession)
              : null;
          if (uploadedSession) {
            updateSession(uploadedSession);
            useSessionStore.getState().reconcileGmRole();
          }

          const uploadedActiveMapId =
            uploadedSession?.activeMapId ?? sessionData?.active_map_id ?? null;
          const uploadedActiveMap = uploadedActiveMapId
            ? uploadedMaps.find((map) => map.id === uploadedActiveMapId) ?? null
            : null;
          // Activating a map clears the selection and refits the view. On a
          // resync where the active map has not changed, refresh its contents
          // in place so a reconnect does not throw away the user's zoom and pan.
          const currentActiveMapId = useMapStore.getState().activeMap?.id ?? null;
          if (uploadedActiveMap && uploadedActiveMap.id === currentActiveMapId) {
            useMapStore.getState().updateMap(uploadedActiveMap.id, uploadedActiveMap);
          } else {
            setActiveMap(uploadedActiveMap);
          }

          // Independent of each other, so one round trip instead of four. A
          // failed one keeps what is on screen and is reported, not hidden.
          const uploadedMapIds = uploadedMaps.map((map) => map.id);
          const [characters, placements, npcs, players] = await Promise.all([
            supabase.from('characters').select('*').eq('session_id', sessionId),
            supabase.from('character_map_placements')
              .select('session_id,map_id,character_id,position_x,position_y,is_placed')
              .eq('session_id', sessionId),
            uploadedMapIds.length > 0
              ? supabase.from('npc_instances').select('*').in('map_id', uploadedMapIds)
              : Promise.resolve({ data: [], error: null }),
            supabase.from('session_players').select('*').eq('session_id', sessionId),
          ]);

          if (characters.data) {
            setCharacters((characters.data as DbCharacter[]).map(dbCharacterToCharacter));
          }
          if (placements.error) {
            console.error('Unable to load PC placements. Apply migration 016.', placements.error.message);
          } else {
            hydrateCharacterPlacements((placements.data ?? []) as CharacterPlacement[]);
          }
          if (npcs.data) {
            setNPCInstances((npcs.data as DbNPCInstance[]).map(dbNPCInstanceToNPCInstance));
          }
          if (players.data) {
            setPlayers((players.data as DbSessionPlayer[]).map(dbSessionPlayerToSessionPlayer));
          }
          for (const [table, result] of Object.entries({ characters, npcs, players })) {
            if (result.error) console.error(`Unable to load ${table}:`, result.error.message);
          }
        } catch (error) {
          console.error('Error loading session data:', error);
        }
      });
    },
    [setMaps, setActiveMap, setCharacters, setNPCInstances, setPlayers, updateSession]
  );

  const loadNpcTemplateData = useCallback(
    async (explicitSessionId?: string) => {
      const sessionId = resolveSessionId(explicitSessionId);
      if (!sessionId || !useSessionStore.getState().currentUser?.isGm) {
        return;
      }

      await runDedupedSessionLoad(`npc_templates:${sessionId}`, async () => {
        try {
          const { data: templatesData } = await supabase
            .from('npc_templates')
            .select('*')
            .eq('session_id', sessionId);

          if (templatesData && useSessionStore.getState().currentUser?.isGm &&
              useSessionStore.getState().session?.id === sessionId) {
            setNPCTemplates((templatesData as DbNPCTemplate[]).map(dbNPCTemplateToNPCTemplate));
          }
        } catch (error) {
          console.error('Error loading NPC template data:', error);
        }
      });
    },
    [setNPCTemplates]
  );

  const loadChatData = useCallback(
    async (explicitSessionId?: string) => {
      const sessionId = resolveSessionId(explicitSessionId);
      if (!sessionId) {
        return;
      }

      await runDedupedSessionLoad(`chat:${sessionId}`, async () => {
        try {
          const [messagesResult, rollsResult] = await Promise.all([
            supabase
              .from('chat_messages')
              .select('*')
              .eq('session_id', sessionId)
              .order('created_at', { ascending: false })
              .limit(100),
            supabase
              .from('dice_rolls')
              .select('*')
              .eq('session_id', sessionId)
              .or(visibleRollsFilter(useSessionStore.getState().currentUser))
              .order('created_at', { ascending: false })
              .limit(50),
          ]);

          if (messagesResult.data) {
            setMessages(
              (messagesResult.data as DbChatMessage[]).map(dbChatMessageToChatMessage).reverse()
            );
          }

          if (rollsResult.data) {
            const viewer = useSessionStore.getState().currentUser;
            setDiceRolls(
              (rollsResult.data as DbDiceRoll[]).map(dbDiceRollToDiceRoll)
                .filter((roll) => canSeeRoll(roll, viewer)).reverse()
            );
          }
        } catch (error) {
          console.error('Error loading chat data:', error);
        }
      });
    },
    [setMessages, setDiceRolls]
  );

  const loadInitiativeData = useCallback(
    async (explicitSessionId?: string) => {
      const sessionId = resolveSessionId(explicitSessionId);
      if (!sessionId) {
        return;
      }

      await runDedupedSessionLoad(`initiative:${sessionId}`, async () => {
        try {
          const [initiativeResult, initiativeLogsResult] = await Promise.all([
            supabase
              .from('initiative_entries')
              .select('*')
              .eq('session_id', sessionId)
              .order('created_at', { ascending: true }),
            supabase
              .from('initiative_roll_logs')
              .select('*')
              .eq('session_id', sessionId)
              .order('created_at', { ascending: false })
              .limit(200),
          ]);

          if (!isMissingRelationError(initiativeResult.error) && initiativeResult.data) {
            setEntries(
              (initiativeResult.data as DbInitiativeEntry[]).map(dbInitiativeEntryToInitiativeEntry)
            );
          }

          if (!isMissingRelationError(initiativeLogsResult.error) && initiativeLogsResult.data) {
            setRollLogs(
              (initiativeLogsResult.data as DbInitiativeRollLog[]).map(
                dbInitiativeRollLogToInitiativeRollLog
              )
            );
          }

          if (
            isMissingRelationError(initiativeResult.error) ||
            isMissingRelationError(initiativeLogsResult.error)
          ) {
            console.warn('Initiative tables are not available yet; skipping initiative hydration.');
          }
        } catch (error) {
          console.error('Error loading initiative data:', error);
        }
      });
    },
    [setEntries, setRollLogs]
  );

  const claimGM = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (!session || !currentUser) {
      return { success: false, error: 'Not in a session' };
    }

    try {
      const { error } = await supabase
        .from('sessions')
        .update({ current_gm_username: currentUser.username })
        .eq('id', session.id);

      if (error) {
        return { success: false, error: error.message };
      }

      // One GM at a time: clear the flag on whoever held the seat before.
      await supabase
        .from('session_players')
        .update({ is_gm: false })
        .eq('session_id', session.id)
        .eq('is_gm', true)
        .neq('username', currentUser.username);
      await supabase
        .from('session_players')
        .update({ is_gm: true })
        .eq('session_id', session.id)
        .eq('username', currentUser.username);

      updateSession({ currentGmUsername: currentUser.username });
      setCurrentUser({ ...currentUser, isGm: true });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }, [session, currentUser, updateSession, setCurrentUser]);

  const releaseGM = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (!session || !currentUser) {
      return { success: false, error: 'Not in a session' };
    }

    try {
      const { data, error } = await supabase
        .from('sessions')
        .update({ current_gm_username: null })
        .eq('id', session.id)
        .eq('current_gm_username', currentUser.username)
        .select();

      if (error) {
        return { success: false, error: error.message };
      }

      await supabase
        .from('session_players')
        .update({ is_gm: false })
        .eq('session_id', session.id)
        .eq('username', currentUser.username);

      if (data && data.length > 0) {
        updateSession({ currentGmUsername: null });
      }
      setCurrentUser({ ...currentUser, isGm: false });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }, [session, currentUser, updateSession, setCurrentUser]);

  const leaveSession = useCallback(async () => {
    if (session && currentUser) {
      const { data: left } = await supabase
        .from('session_players')
        .delete()
        .eq('session_id', session.id)
        .eq('username', currentUser.username)
        .select('id');
      if (left?.length) {
        await broadcastRecordsDeleted({
          sessionId: session.id, kind: 'player', ids: left.map(({ id }) => id as string),
        });
      }

      if (currentUser.isGm) {
        // Only vacate the GM seat if it is still ours; someone else may have
        // claimed it since this client last heard.
        await supabase
          .from('sessions')
          .update({ current_gm_username: null })
          .eq('id', session.id)
          .eq('current_gm_username', currentUser.username);
      }

      await supabase
        .from('characters')
        .update({ is_claimed: false, claimed_by_username: null })
        .eq('session_id', session.id)
        .eq('claimed_by_username', currentUser.username);
      // Last: from here on the table no longer answers to this browser.
      await leaveTable(session.id, currentUser.username);
    }

    clearSession();
    clearMapState();
    clearChatState();
    clearInitiativeState();
  }, [session, currentUser, clearSession, clearMapState, clearChatState, clearInitiativeState]);

  const updateNotepad = useCallback(
    async (content: string) => {
      if (!session) return;

      await supabase
        .from('sessions')
        .update({ notepad_content: content })
        .eq('id', session.id);

      updateSession({ notepadContent: content });
    },
    [session, updateSession]
  );

  const updateSessionSettings = useCallback(
    async (
      settings: Partial<
        Pick<
          Session,
          | 'allowPlayersRenameNpcs'
          | 'allowPlayersRenamePcs'
          | 'allowPlayersMoveNpcs'
          | 'enableInitiativePhase'
          | 'enablePlotDice'
          | 'allowPlayersDrawings'
          | 'tokenOpacity'
        >
      >
    ) => {
      if (!session) return { success: false, error: 'Not in a session' };

      if (settings.tokenOpacity !== undefined) {
        if (!currentUser?.isGm) return { success: false, error: 'GM only' };
        if (!Number.isFinite(settings.tokenOpacity) || settings.tokenOpacity < 0 || settings.tokenOpacity > 1) {
          return { success: false, error: 'Token name opacity must be between 0 and 1.' };
        }
      }

      try {
        const dbUpdates: Record<string, unknown> = {};
        if (settings.allowPlayersRenameNpcs !== undefined) {
          dbUpdates.allow_players_rename_npcs = settings.allowPlayersRenameNpcs;
        }
        if (settings.allowPlayersRenamePcs !== undefined) {
          dbUpdates.allow_players_rename_pcs = settings.allowPlayersRenamePcs;
        }
        if (settings.allowPlayersMoveNpcs !== undefined) {
          dbUpdates.allow_players_move_npcs = settings.allowPlayersMoveNpcs;
        }

        if (settings.enableInitiativePhase !== undefined) {
          dbUpdates.enable_initiative_phase = settings.enableInitiativePhase;
        }
        if (settings.enablePlotDice !== undefined) {
          dbUpdates.enable_plot_dice = settings.enablePlotDice;
        }
        if (settings.allowPlayersDrawings !== undefined) {
          dbUpdates.allow_players_drawings = settings.allowPlayersDrawings;
        }
        if (settings.tokenOpacity !== undefined) {
          dbUpdates.token_opacity = settings.tokenOpacity;
        }

        const { error } = await supabase.from('sessions').update(dbUpdates).eq('id', session.id);
        if (error) return { success: false, error: error.message };

        if (useSessionStore.getState().session?.id === session.id) updateSession(settings);
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, currentUser?.isGm, updateSession]
  );

  return {
    session,
    currentUser,
    createSession,
    joinSession,
    loadSessionData,
    loadNpcTemplateData,
    loadChatData,
    loadInitiativeData,
    claimGM,
    releaseGM,
    leaveSession,
    updateNotepad,
    updateSessionSettings,
  };
};
