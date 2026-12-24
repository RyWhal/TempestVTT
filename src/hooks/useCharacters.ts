import { useCallback } from 'react';
import { supabase, uploadFile, deleteFile, STORAGE_BUCKETS } from '../lib/supabase';
import { useSessionStore } from '../stores/sessionStore';
import { useMapStore } from '../stores/mapStore';
import { useInitiativeStore } from '../stores/initiativeStore';
import { dbCharacterToCharacter, type DbCharacter, type Character, type InventoryItem } from '../types';
import { nanoid } from 'nanoid';
import { applyCharacterPlacement, currentCharacterPlacement } from '../lib/characterPlacement';
import { changedBack, saveLatest, writeKeys } from '../lib/writeQueue';
import { broadcastRecordsDeleted, broadcastTokenMove } from '../lib/tokenBroadcast';
import { useShallow } from 'zustand/react/shallow';
import { getOwnedStoragePath } from '../lib/storagePaths';

export const useCharacters = () => {
  const session = useSessionStore((state) => state.session);
  const currentUser = useSessionStore((state) => state.currentUser);
  const activeMap = useMapStore((state) => state.activeMap);
  const { characters, addCharacter, updateCharacter, removeCharacter } = useMapStore(
    useShallow((state) => ({
      characters: state.characters,
      addCharacter: state.addCharacter,
      updateCharacter: state.updateCharacter,
      removeCharacter: state.removeCharacter,
    }))
  );
  const renameInitiativeSource = useInitiativeStore((state) => state.renameSource);

  /**
   * Create a new character
   */
  const createCharacter = useCallback(
    async (
      name: string,
      tokenFile?: File
    ): Promise<{ success: boolean; character?: Character; error?: string }> => {
      if (!session) {
        return { success: false, error: 'Not in a session' };
      }

      try {
        let tokenUrl: string | null = null;

        // Upload token if provided
        if (tokenFile) {
          const fileId = nanoid();
          const extension = tokenFile.name.split('.').pop() || 'png';
          const storagePath = `characters/${session.id}/${fileId}.${extension}`;

          const uploadResult = await uploadFile(STORAGE_BUCKETS.TOKENS, storagePath, tokenFile);
          if ('error' in uploadResult) {
            return { success: false, error: uploadResult.error };
          }
          tokenUrl = uploadResult.url;
        }

        // Create character record
        const { data, error } = await supabase
          .from('characters')
          .insert({
            session_id: session.id,
            name,
            token_url: tokenUrl,
            size: 'medium',
          })
          .select()
          .single();

        if (error || !data) {
          return { success: false, error: error?.message || 'Failed to create character' };
        }

        const newCharacter = dbCharacterToCharacter(data as DbCharacter);
        addCharacter(newCharacter);

        return { success: true, character: newCharacter };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, addCharacter]
  );

  /**
   * Update character details
   */
  const updateCharacterDetails = useCallback(
    async (
      characterId: string,
      updates: Partial<Pick<Character, 'name' | 'notes' | 'size' | 'statusRingColor'>>
    ): Promise<{ success: boolean; error?: string }> => {
      // Show it at once; put back only what this edit changed if saving fails.
      const before = characters.find((c) => c.id === characterId);
      const revert = () => {
        const now = useMapStore.getState().characters.find((c) => c.id === characterId);
        if (before && now) updateCharacter(characterId, changedBack(before, now, updates));
      };
      updateCharacter(characterId, updates);

      try {
        const dbUpdates: Record<string, unknown> = {};
        if (updates.name !== undefined) dbUpdates.name = updates.name;
        if (updates.notes !== undefined) dbUpdates.notes = updates.notes;
        if (updates.size !== undefined) dbUpdates.size = updates.size;
        if (updates.statusRingColor !== undefined) {
          dbUpdates.status_ring_color = updates.statusRingColor;
        }

        const { error } = await supabase
          .from('characters')
          .update(dbUpdates)
          .eq('id', characterId);

        if (error) {
          revert();
          return { success: false, error: error.message };
        }

        let initiativeErrorMessage: string | null = null;
        if (updates.name !== undefined) {
          const [entriesResult, logsResult] = await Promise.all([
            supabase
              .from('initiative_entries')
              .update({ source_name: updates.name })
              .eq('source_type', 'player')
              .eq('source_id', characterId),
            supabase
              .from('initiative_roll_logs')
              .update({ source_name: updates.name })
              .eq('source_type', 'player')
              .eq('source_id', characterId),
          ]);

          if (entriesResult.error || logsResult.error) {
            initiativeErrorMessage = entriesResult.error?.message || logsResult.error?.message || null;
          } else {
            renameInitiativeSource('player', characterId, updates.name);
          }
        }

        if (initiativeErrorMessage) {
          return { success: false, error: initiativeErrorMessage };
        }

        return { success: true };
      } catch (error) {
        revert();
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [characters, renameInitiativeSource, updateCharacter]
  );

  /**
   * Update character token
   */
  const updateCharacterToken = useCallback(
    async (
      characterId: string,
      tokenFile: File
    ): Promise<{ success: boolean; error?: string }> => {
      if (!session) {
        return { success: false, error: 'Not in a session' };
      }

      try {
        const fileId = nanoid();
        const extension = tokenFile.name.split('.').pop() || 'png';
        const storagePath = `characters/${session.id}/${fileId}.${extension}`;

        const uploadResult = await uploadFile(STORAGE_BUCKETS.TOKENS, storagePath, tokenFile);
        if ('error' in uploadResult) {
          return { success: false, error: uploadResult.error };
        }

        const { error } = await supabase
          .from('characters')
          .update({ token_url: uploadResult.url })
          .eq('id', characterId);

        if (error) {
          return { success: false, error: error.message };
        }

        const replaced = getOwnedStoragePath(
          STORAGE_BUCKETS.TOKENS,
          useMapStore.getState().characters.find((c) => c.id === characterId)?.tokenUrl ?? null,
          `characters/${session.id}/`
        );
        updateCharacter(characterId, { tokenUrl: uploadResult.url });
        if (replaced) void deleteFile(STORAGE_BUCKETS.TOKENS, replaced);
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, updateCharacter]
  );

  /**
   * Claim a character
   */
  const claimCharacter = useCallback(
    async (characterId: string): Promise<{ success: boolean; error?: string }> => {
      if (!currentUser) {
        return { success: false, error: 'Not logged in' };
      }

      try {
        // Only a free character: two players can press Claim at the same moment.
        const { data: claimed, error } = await supabase
          .from('characters')
          .update({
            is_claimed: true,
            claimed_by_username: currentUser.username,
          })
          .eq('id', characterId)
          .eq('is_claimed', false)
          .select('id');

        if (error) {
          return { success: false, error: error.message };
        }
        if (!claimed?.length) {
          return { success: false, error: 'Someone else just claimed that character' };
        }

        updateCharacter(characterId, {
          isClaimed: true,
          claimedByUsername: currentUser.username,
        });

        // Update session player record
        const sessionStore = useSessionStore.getState();
        if (sessionStore.session) {
          await supabase
            .from('session_players')
            .update({ character_id: characterId })
            .eq('session_id', sessionStore.session.id)
            .eq('username', currentUser.username);
        }

        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [currentUser, updateCharacter]
  );

  /**
   * Release a character
   */
  const releaseCharacter = useCallback(
    async (characterId: string): Promise<{ success: boolean; error?: string }> => {
      try {
        const { error } = await supabase
          .from('characters')
          .update({
            is_claimed: false,
            claimed_by_username: null,
          })
          .eq('id', characterId);

        if (error) {
          return { success: false, error: error.message };
        }

        updateCharacter(characterId, {
          isClaimed: false,
          claimedByUsername: null,
        });

        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [updateCharacter]
  );

  /**
   * Move character position
   */
  const moveCharacterPosition = useCallback(
    async (
      characterId: string,
      x: number,
      y: number,
      mapId = activeMap?.id,
      isPlaced = true
    ): Promise<{ success: boolean; error?: string }> => {
      if (!session || !mapId) {
        return { success: false, error: 'Select a map first' };
      }

      const placement = {
        session_id: session.id, map_id: mapId, character_id: characterId,
        position_x: x, position_y: y, is_placed: isPlaced,
      };
      const announcePosition = (row: typeof placement) =>
        void broadcastTokenMove({
          sessionId: session.id, tokenId: characterId, tokenType: 'character',
          mapId, x: row.position_x, y: row.position_y,
        });
      const previous = currentCharacterPlacement(session.id, mapId, characterId);

      const result = await saveLatest(writeKeys.placement(mapId, characterId), {
        current: previous,
        next: placement,
        apply: (row) => {
          // A slow save can finish after this player has left the table.
          if (useSessionStore.getState().session?.id === session.id) applyCharacterPlacement(row);
        },
        persist: async (row) => {
          const { error } = await supabase
            .from('character_map_placements')
            .upsert(row, { onConflict: 'map_id,character_id' });
          return error?.message ?? null;
        },
      });

      if (result.success) {
        if (isPlaced) announcePosition(placement);
      } else {
        // Others may have watched the drag live; show them it went back.
        const actual = currentCharacterPlacement(session.id, mapId, characterId);
        if (actual.is_placed) announcePosition(actual);
      }
      return result;
    },
    [session, activeMap?.id]
  );

  const removeCharacterFromMap = useCallback(
    (characterId: string, mapId = activeMap?.id) =>
      moveCharacterPosition(characterId, 0, 0, mapId, false),
    [moveCharacterPosition, activeMap?.id]
  );

  /**
   * Update character inventory
   */
  const updateInventory = useCallback(
    async (
      characterId: string,
      inventory: InventoryItem[]
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const { error } = await supabase
          .from('characters')
          .update({ inventory })
          .eq('id', characterId);

        if (error) {
          return { success: false, error: error.message };
        }

        updateCharacter(characterId, { inventory });
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [updateCharacter]
  );

  /**
   * Delete a character
   */
  const deleteCharacter = useCallback(
    async (characterId: string): Promise<{ success: boolean; error?: string }> => {
      const character = characters.find((c) => c.id === characterId);
      if (!character) {
        return { success: false, error: 'Character not found' };
      }

      try {
        const { error } = await supabase.from('characters').delete().eq('id', characterId);

        if (error) {
          return { success: false, error: error.message };
        }

        // Delete the token image only if this session uploaded it for a character.
        const storagePath = getOwnedStoragePath(
          STORAGE_BUCKETS.TOKENS,
          character.tokenUrl,
          `characters/${character.sessionId}/`
        );
        if (storagePath) {
          await deleteFile(STORAGE_BUCKETS.TOKENS, storagePath);
        }

        removeCharacter(characterId);
        void broadcastRecordsDeleted({
          sessionId: character.sessionId, kind: 'character', ids: [characterId],
        });
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [characters, removeCharacter]
  );

  // Get character for current user
  const myCharacter = characters.find(
    (c) => c.claimedByUsername === currentUser?.username
  );

  return {
    characters,
    myCharacter,
    createCharacter,
    updateCharacterDetails,
    updateCharacterToken,
    claimCharacter,
    releaseCharacter,
    moveCharacterPosition,
    removeCharacterFromMap,
    updateInventory,
    deleteCharacter,
  };
};
