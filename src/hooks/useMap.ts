import { useCallback } from 'react';
import { supabase, uploadFile, deleteFile, STORAGE_BUCKETS } from '../lib/supabase';
import { useSessionStore } from '../stores/sessionStore';
import { useMapStore } from '../stores/mapStore';
import { dbMapToMap, type DbMap, type Map, type FogRegion, type DrawingRegion, type MapEffectTile } from '../types';
import { nanoid } from 'nanoid';
import { broadcastActiveMap, broadcastRecordsDeleted } from '../lib/tokenBroadcast';
import { enqueueWrite, saveLatest, writeKeys } from '../lib/writeQueue';
import { markDrawingsAdded, markDrawingsErased } from '../lib/drawingSync';
import { useShallow } from 'zustand/react/shallow';
import { getOwnedStoragePath } from '../lib/storagePaths';

const getMapSettingsErrorMessage = (message: string, code?: string) => {
  if (
    code === 'PGRST204' &&
    (
      message.includes('medium_token_scale') ||
      message.includes('token_size_override_enabled') ||
      message.includes('medium_token_size_px')
    )
  ) {
    return 'Database schema is missing token size override support. Run supabase/migrations/014_map_medium_token_scale.sql and try again.';
  }

  return message;
};

/** PostgREST's code for "no such function", i.e. a migration is missing. */
const isMissingFunctionError = (error: { code?: string }) =>
  error.code === 'PGRST202' || error.code === '42883';

export const useMap = () => {
  const session = useSessionStore((state) => state.session);
  const { maps, activeMap, setActiveMap, addMap, updateMap, removeMap } = useMapStore(
    useShallow((state) => ({
      maps: state.maps,
      activeMap: state.activeMap,
      setActiveMap: state.setActiveMap,
      addMap: state.addMap,
      updateMap: state.updateMap,
      removeMap: state.removeMap,
    }))
  );

  /**
   * Upload a new map
   */
  const uploadMap = useCallback(
    async (
      file: File,
      name: string,
      width: number,
      height: number
    ): Promise<{ success: boolean; map?: Map; error?: string }> => {
      if (!session) {
        return { success: false, error: 'Not in a session' };
      }

      try {
        // Upload image to storage
        const fileId = nanoid();
        const extension = file.name.split('.').pop() || 'png';
        const storagePath = `${session.id}/${fileId}.${extension}`;

        const uploadResult = await uploadFile(STORAGE_BUCKETS.MAPS, storagePath, file);
        if ('error' in uploadResult) {
          return { success: false, error: uploadResult.error };
        }

        // Create map record
        const { data, error } = await supabase
          .from('maps')
          .insert({
            session_id: session.id,
            name,
            image_url: uploadResult.url,
            width,
            height,
            sort_order: maps.length,
          })
          .select()
          .single();

        if (error || !data) {
          // Cleanup uploaded file
          await deleteFile(STORAGE_BUCKETS.MAPS, storagePath);
          return { success: false, error: error?.message || 'Failed to create map' };
        }

        const newMap = dbMapToMap(data as DbMap);
        addMap(newMap);

        // If this is the first map, set it as active
        if (maps.length === 0) {
          await setMapActive(newMap.id);
        }

        return { success: true, map: newMap };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, maps, addMap]
  );

  /**
   * Add a map from a global asset (pre-existing URL)
   */
  const addMapFromGlobalAsset = useCallback(
    async (
      name: string,
      imageUrl: string,
      width: number,
      height: number
    ): Promise<{ success: boolean; map?: Map; error?: string }> => {
      if (!session) {
        return { success: false, error: 'Not in a session' };
      }

      try {
        // Create map record with existing URL
        const { data, error } = await supabase
          .from('maps')
          .insert({
            session_id: session.id,
            name,
            image_url: imageUrl,
            width,
            height,
            sort_order: maps.length,
          })
          .select()
          .single();

        if (error || !data) {
          return { success: false, error: error?.message || 'Failed to create map' };
        }

        const newMap = dbMapToMap(data as DbMap);
        addMap(newMap);

        // If this is the first map, set it as active
        if (maps.length === 0) {
          await setMapActive(newMap.id);
        }

        return { success: true, map: newMap };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, maps, addMap]
  );

  /**
   * Set a map as active
   */
  const setMapActive = useCallback(
    async (mapId: string): Promise<{ success: boolean; error?: string }> => {
      if (!session) {
        return { success: false, error: 'Not in a session' };
      }

      // Read the live store: a map added a moment ago (first upload, or the next
      // map after a delete) is not in this render's `maps` closure yet.
      const map = useMapStore.getState().maps.find((m) => m.id === mapId) ?? maps.find((m) => m.id === mapId);
      if (!map) {
        return { success: false, error: 'Map not found' };
      }

      try {
        const { error } = await supabase
          .from('sessions')
          .update({ active_map_id: mapId })
          .eq('id', session.id);

        if (error) {
          return { success: false, error: error.message };
        }

        setActiveMap(map);
        await broadcastActiveMap({ sessionId: session.id, mapId });
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [session, maps, setActiveMap]
  );

  /**
   * Update map settings
   */
  const updateMapSettings = useCallback(
    async (
      mapId: string,
      settings: Partial<
        Pick<
          Map,
          | 'name'
          | 'gridEnabled'
          | 'gridOffsetX'
          | 'gridOffsetY'
          | 'gridCellSize'
          | 'gridColor'
          | 'tokenSizeOverrideEnabled'
          | 'mediumTokenSizePx'
          | 'fogEnabled'
          | 'fogDefaultState'
          | 'showPlayerTokens'
          | 'effectsEnabled'
        >
      >
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const dbSettings: Record<string, unknown> = {};
        if (settings.name !== undefined) dbSettings.name = settings.name;
        if (settings.gridEnabled !== undefined) dbSettings.grid_enabled = settings.gridEnabled;
        if (settings.gridOffsetX !== undefined) dbSettings.grid_offset_x = settings.gridOffsetX;
        if (settings.gridOffsetY !== undefined) dbSettings.grid_offset_y = settings.gridOffsetY;
        if (settings.gridCellSize !== undefined) dbSettings.grid_cell_size = settings.gridCellSize;
        if (settings.gridColor !== undefined) dbSettings.grid_color = settings.gridColor;
        if (settings.tokenSizeOverrideEnabled !== undefined) {
          dbSettings.token_size_override_enabled = settings.tokenSizeOverrideEnabled;
        }
        if (settings.mediumTokenSizePx !== undefined) {
          dbSettings.medium_token_size_px = settings.mediumTokenSizePx;
        }
        if (settings.fogEnabled !== undefined) dbSettings.fog_enabled = settings.fogEnabled;
        if (settings.fogDefaultState !== undefined) dbSettings.fog_default_state = settings.fogDefaultState;
        if (settings.showPlayerTokens !== undefined) dbSettings.show_player_tokens = settings.showPlayerTokens;
        if (settings.effectsEnabled !== undefined) dbSettings.effects_enabled = settings.effectsEnabled;

        const { error } = await supabase
          .from('maps')
          .update(dbSettings)
          .eq('id', mapId);

        if (error) {
          return { success: false, error: getMapSettingsErrorMessage(error.message, error.code) };
        }

        updateMap(mapId, settings);
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [updateMap]
  );

  /**
   * Update fog data
   */
  const updateFogData = useCallback(
    (mapId: string, fogData: FogRegion[]) =>
      saveLatest(writeKeys.fog(mapId), {
        current: useMapStore.getState().maps.find((map) => map.id === mapId)?.fogData ?? [],
        next: fogData,
        apply: (value) => updateMap(mapId, { fogData: value }),
        persist: async (value) => {
          const { error } = await supabase.from('maps').update({ fog_data: value }).eq('id', mapId);
          return error?.message ?? null;
        },
      }),
    [updateMap]
  );

  /**
   * Update map effect tiles
   */
  const updateEffectData = useCallback(
    (mapId: string, effectData: MapEffectTile[]) =>
      saveLatest(writeKeys.effects(mapId), {
        current: useMapStore.getState().maps.find((map) => map.id === mapId)?.effectData ?? [],
        next: effectData,
        apply: (value) => updateMap(mapId, { effectData: value }),
        persist: async (value) => {
          const { error } = await supabase.from('maps').update({ effect_data: value }).eq('id', mapId);
          return error?.message ?? null;
        },
      }),
    [updateMap]
  );

  /**
   * Add one drawing. Only the new stroke is sent, so two people drawing at the
   * same moment both keep their lines.
   */
  const addDrawing = useCallback(
    async (mapId: string, drawing: DrawingRegion): Promise<{ success: boolean; error?: string }> => {
      const settle = markDrawingsAdded([drawing.id]);
      useMapStore.getState().addDrawingRegion(mapId, drawing);

      const result = await enqueueWrite(writeKeys.drawings(mapId), async () => {
        try {
          const { error } = await supabase.rpc('append_map_drawing', {
            p_map_id: mapId,
            p_drawing: drawing,
          });
          if (!error) return { success: true };
          if (!isMissingFunctionError(error)) return { success: false, error: error.message };

          // Migration 021 has not been applied: read the latest list right
          // before writing, which narrows the race without closing it.
          const latest = await supabase.from('maps').select('drawing_data').eq('id', mapId).single();
          if (latest.error) return { success: false, error: latest.error.message };
          const saved = (latest.data as Pick<DbMap, 'drawing_data'>).drawing_data ?? [];
          const { error: updateError } = await supabase
            .from('maps')
            .update({ drawing_data: [...saved.filter((item) => item.id !== drawing.id), drawing] })
            .eq('id', mapId);
          return updateError ? { success: false, error: updateError.message } : { success: true };
        } catch (error) {
          return { success: false, error: error instanceof Error ? error.message : 'Unable to save drawing' };
        }
      });

      settle(result.success);
      if (!result.success) useMapStore.getState().removeDrawingRegion(mapId, drawing.id);
      return result;
    },
    []
  );

  const eraseDrawingRegions = useCallback(
    async (mapId: string, ids: string[]): Promise<{ success: boolean; error?: string }> => {
      const settle = markDrawingsErased(ids);
      const drawingsNow = () =>
        useMapStore.getState().maps.find((map) => map.id === mapId)?.drawingData ?? [];
      const removed = drawingsNow().filter((drawing) => ids.includes(drawing.id));
      updateMap(mapId, { drawingData: drawingsNow().filter((drawing) => !ids.includes(drawing.id)) });

      const result = await enqueueWrite(writeKeys.drawings(mapId), async () => {
        try {
          const { error } = await supabase.rpc('erase_map_drawings', { p_map_id: mapId, p_drawing_ids: ids });
          return error ? { success: false, error: error.message } : { success: true };
        } catch (error) {
          return { success: false, error: error instanceof Error ? error.message : 'Unable to erase drawings' };
        }
      });

      settle(result.success);
      if (!result.success) {
        const current = drawingsNow();
        const missing = removed.filter((drawing) => !current.some((item) => item.id === drawing.id));
        updateMap(mapId, { drawingData: [...missing, ...current] });
      }
      return result;
    },
    [updateMap]
  );

  /**
   * Delete a map
   */
  const deleteMap = useCallback(
    async (mapId: string): Promise<{ success: boolean; error?: string }> => {
      const map = maps.find((m) => m.id === mapId);
      if (!map) {
        return { success: false, error: 'Map not found' };
      }

      try {
        // Delete map record (cascade will handle NPCs)
        const { error } = await supabase.from('maps').delete().eq('id', mapId);

        if (error) {
          return { success: false, error: error.message };
        }

        // Delete the image only if this session uploaded it. Maps added from the
        // global library share one file with the library and every other table.
        const storagePath = getOwnedStoragePath(STORAGE_BUCKETS.MAPS, map.imageUrl, `${map.sessionId}/`);
        if (storagePath) {
          await deleteFile(STORAGE_BUCKETS.MAPS, storagePath);
        }

        removeMap(mapId);
        void broadcastRecordsDeleted({ sessionId: map.sessionId, kind: 'map', ids: [mapId] });

        // If this was the active map, clear active or set to first available
        if (activeMap?.id === mapId) {
          const remaining = maps.filter((m) => m.id !== mapId);
          if (remaining.length > 0) {
            await setMapActive(remaining[0].id);
          } else {
            setActiveMap(null);
          }
        }

        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [maps, activeMap, removeMap, setActiveMap, setMapActive]
  );

  return {
    maps,
    activeMap,
    uploadMap,
    addMapFromGlobalAsset,
    setMapActive,
    updateMapSettings,
    updateFogData,
    addDrawing,
    eraseDrawingRegions,
    updateEffectData,
    deleteMap,
  };
};
