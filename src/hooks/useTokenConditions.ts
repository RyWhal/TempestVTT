import { useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useMapStore } from '../stores/mapStore';
import { useSessionStore } from '../stores/sessionStore';
import { cleanConditions } from '../lib/conditions';
import { saveLatest, writeKeys, type SaveResult } from '../lib/writeQueue';
import { broadcastTokenConditions } from '../lib/tokenBroadcast';

type TokenType = 'character' | 'npc';

/** PostgREST's code for an unknown column: migration 021 has not been applied. */
const MISSING_COLUMN = 'PGRST204';

export const applyTokenConditions = (type: TokenType, id: string, conditions: string[]) => {
  const store = useMapStore.getState();
  if (type === 'character') store.updateCharacter(id, { conditions });
  else store.updateNPCInstance(id, { conditions });
};

const conditionsOf = (type: TokenType, id: string): string[] => {
  const { characters, npcInstances } = useMapStore.getState();
  const token = type === 'character'
    ? characters.find((character) => character.id === id)
    : npcInstances.find((npc) => npc.id === id);
  return token?.conditions ?? [];
};

/** Set a token's conditions for everyone at the table. */
export function useSetTokenConditions() {
  return useCallback(async (type: TokenType, id: string, wanted: string[]): Promise<SaveResult & { unsaved?: boolean }> => {
    const sessionId = useSessionStore.getState().session?.id;
    if (!sessionId) return { success: false, error: 'Not in a session' };

    let unsaved = false;
    const next = cleanConditions(wanted);
    const announceCurrent = () => void broadcastTokenConditions({
      sessionId, tokenId: id, tokenType: type, conditions: conditionsOf(type, id),
    });
    const saving = saveLatest(writeKeys.conditions(type, id), {
      current: conditionsOf(type, id),
      next,
      apply: (conditions) => applyTokenConditions(type, id, conditions),
      persist: async (conditions) => {
        const { error } = await supabase
          .from(type === 'character' ? 'characters' : 'npc_instances')
          .update({ conditions })
          .eq('id', id);
        // Without the column the table still sees the badge through the
        // broadcast; it just does not outlive a reload.
        if (error?.code === MISSING_COLUMN) {
          unsaved = true;
          return null;
        }
        return error?.message ?? null;
      },
    });
    announceCurrent();
    const result = await saving;
    if (!result.success) announceCurrent();
    return { ...result, unsaved };
  }, []);
}
