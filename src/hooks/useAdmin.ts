import { useCallback, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAdminStore } from '../stores/adminStore';
import {
  dbSessionToSession,
  type DbSession,
  type Session,
  type SessionPlayer,
} from '../types';

export interface SessionWithDetails extends Session {
  playerCount: number;
  mapCount: number;
  characterCount: number;
  lastActivity: string;
}

export interface AdminLog {
  id: string;
  action: string;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface GlobalAsset {
  id: string;
  assetType: 'token' | 'map';
  name: string;
  description: string;
  imageUrl: string;
  defaultSize?: string;
  category?: string;
  width?: number;
  height?: number;
  tags: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

type RpcError = { message?: string };

type AdminResult<T> = { ok: true; data: T } | { ok: false; error: string };

type DbGlobalAsset = {
  id: string;
  asset_type: 'token' | 'map';
  name: string;
  description: string | null;
  image_url: string;
  default_size: string | null;
  category: string | null;
  width: number | null;
  height: number | null;
  tags: string[] | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type DbAdminSessionPlayer = {
  id: string;
  session_id: string;
  username: string;
  character_id: string | null;
  is_gm: boolean;
  initiative_modifier: number | null;
  last_seen: string;
};

type DbAdminLog = {
  id: string;
  action: string;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
};

const SESSION_EXPIRED = 'Session expired';

const getRpcErrorMessage = (error: RpcError | null, fallback: string): string => {
  if (!error?.message) return fallback;
  if (error.message.toLowerCase().includes('invalid or expired')) {
    return SESSION_EXPIRED;
  }
  return error.message;
};

const dbGlobalAssetToGlobalAsset = (asset: DbGlobalAsset): GlobalAsset => ({
  id: asset.id,
  assetType: asset.asset_type,
  name: asset.name,
  description: asset.description ?? '',
  imageUrl: asset.image_url,
  defaultSize: asset.default_size ?? undefined,
  category: asset.category ?? undefined,
  width: asset.width ?? undefined,
  height: asset.height ?? undefined,
  tags: asset.tags || [],
  isActive: asset.is_active,
  createdAt: asset.created_at,
  updatedAt: asset.updated_at,
});

export const useAdmin = () => {
  const { sessionToken, setSessionToken, updateActivity, logout } = useAdminStore();
  const [isLoading, setIsLoading] = useState(false);

  /**
   * Every admin action is a single RPC that validates the token, performs the
   * work and writes the audit log inside the database (migration 020). Nothing
   * here reads or writes admin-only data with the anon key directly.
   */
  const callAdminRpc = useCallback(
    async <T,>(
      fn: string,
      args: Record<string, unknown>,
      fallbackError: string
    ): Promise<AdminResult<T>> => {
      if (!sessionToken) {
        return { ok: false, error: SESSION_EXPIRED };
      }

      try {
        const { data, error } = await supabase.rpc(fn, { p_token: sessionToken, ...args });

        if (error) {
          const message = getRpcErrorMessage(error, fallbackError);
          if (message === SESSION_EXPIRED) logout();
          return { ok: false, error: message };
        }

        updateActivity();
        return { ok: true, data: data as T };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
    [sessionToken, logout, updateActivity]
  );

  const login = useCallback(
    async (password: string): Promise<{ success: boolean; error?: string }> => {
      setIsLoading(true);

      try {
        const { data, error } = await supabase.rpc('app_admin_login', {
          p_password: password,
        });

        if (error) {
          return { success: false, error: getRpcErrorMessage(error, 'Failed to verify password') };
        }

        if (!data || typeof data !== 'string') {
          return { success: false, error: 'Invalid password' };
        }

        setSessionToken(data);
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      } finally {
        setIsLoading(false);
      }
    },
    [setSessionToken]
  );

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ success: boolean; error?: string }> => {
      const result = await callAdminRpc<boolean>(
        'app_admin_change_password',
        { p_current_password: currentPassword, p_new_password: newPassword },
        'Failed to change password'
      );

      if (!result.ok) return { success: false, error: result.error };
      if (!result.data) return { success: false, error: 'Current password is incorrect' };
      return { success: true };
    },
    [callAdminRpc]
  );

  const getSessions = useCallback(async (): Promise<SessionWithDetails[]> => {
    const result = await callAdminRpc<
      Array<
        DbSession & {
          player_count: number;
          map_count: number;
          character_count: number;
          last_activity: string;
        }
      >
    >('app_admin_get_sessions_with_counts', {}, 'Failed to load sessions');

    if (!result.ok) return [];

    return (result.data || []).map((session) => ({
      ...dbSessionToSession(session),
      playerCount: Number(session.player_count) || 0,
      mapCount: Number(session.map_count) || 0,
      characterCount: Number(session.character_count) || 0,
      lastActivity: session.last_activity,
    }));
  }, [callAdminRpc]);

  const getSessionPlayers = useCallback(
    async (sessionId: string): Promise<SessionPlayer[]> => {
      const result = await callAdminRpc<DbAdminSessionPlayer[]>(
        'app_admin_get_session_players',
        { p_session_id: sessionId },
        'Failed to load players'
      );

      if (!result.ok) return [];

      return (result.data || []).map((player) => ({
        id: player.id,
        sessionId: player.session_id,
        username: player.username,
        characterId: player.character_id,
        isGm: player.is_gm,
        initiativeModifier: player.initiative_modifier ?? 0,
        lastSeen: player.last_seen,
      }));
    },
    [callAdminRpc]
  );

  const deleteSession = useCallback(
    async (sessionId: string): Promise<{ success: boolean; error?: string }> => {
      const result = await callAdminRpc<null>(
        'app_admin_delete_session',
        { p_session_id: sessionId },
        'Failed to delete session'
      );
      return result.ok ? { success: true } : { success: false, error: result.error };
    },
    [callAdminRpc]
  );

  const removePlayer = useCallback(
    async (
      sessionId: string,
      playerId: string
    ): Promise<{ success: boolean; error?: string }> => {
      const result = await callAdminRpc<null>(
        'app_admin_remove_player',
        { p_session_id: sessionId, p_player_id: playerId },
        'Failed to remove player'
      );
      return result.ok ? { success: true } : { success: false, error: result.error };
    },
    [callAdminRpc]
  );

  const getAdminLogs = useCallback(
    async (limit = 100): Promise<AdminLog[]> => {
      const result = await callAdminRpc<DbAdminLog[]>(
        'app_admin_get_logs',
        { p_limit: limit },
        'Failed to load logs'
      );

      if (!result.ok) return [];

      return (result.data || []).map((log) => ({
        id: log.id,
        action: log.action,
        details: log.details,
        ipAddress: log.ip_address,
        createdAt: log.created_at,
      }));
    },
    [callAdminRpc]
  );

  const getGlobalAssets = useCallback(
    async (type?: 'token' | 'map'): Promise<GlobalAsset[]> => {
      const result = await callAdminRpc<DbGlobalAsset[]>(
        'app_admin_get_global_assets',
        {},
        'Failed to load assets'
      );

      if (!result.ok) return [];

      const assets = (result.data || []).map(dbGlobalAssetToGlobalAsset);
      return type ? assets.filter((asset) => asset.assetType === type) : assets;
    },
    [callAdminRpc]
  );

  const createGlobalAsset = useCallback(
    async (
      asset: Omit<GlobalAsset, 'id' | 'createdAt' | 'updatedAt'>
    ): Promise<{ success: boolean; asset?: GlobalAsset; error?: string }> => {
      const result = await callAdminRpc<DbGlobalAsset>(
        'app_admin_create_global_asset',
        {
          p_asset_type: asset.assetType,
          p_name: asset.name,
          p_description: asset.description,
          p_image_url: asset.imageUrl,
          p_default_size: asset.defaultSize ?? null,
          p_category: asset.category ?? null,
          p_width: asset.width ?? null,
          p_height: asset.height ?? null,
          p_tags: asset.tags,
          p_is_active: asset.isActive,
        },
        'Failed to create asset'
      );

      if (!result.ok) return { success: false, error: result.error };
      if (!result.data) return { success: false, error: 'Failed to create asset' };
      return { success: true, asset: dbGlobalAssetToGlobalAsset(result.data) };
    },
    [callAdminRpc]
  );

  const deleteGlobalAsset = useCallback(
    async (assetId: string): Promise<{ success: boolean; error?: string }> => {
      const result = await callAdminRpc<null>(
        'app_admin_delete_global_asset',
        { p_asset_id: assetId },
        'Failed to delete asset'
      );
      return result.ok ? { success: true } : { success: false, error: result.error };
    },
    [callAdminRpc]
  );

  const adminLogout = useCallback(() => {
    if (sessionToken) {
      void supabase.rpc('app_admin_logout', { p_token: sessionToken });
    }
    logout();
  }, [sessionToken, logout]);

  return {
    isAuthenticated: Boolean(sessionToken),
    isLoading,
    login,
    logout: adminLogout,
    changePassword,
    getSessions,
    getSessionPlayers,
    deleteSession,
    removePlayer,
    getAdminLogs,
    getGlobalAssets,
    createGlobalAsset,
    deleteGlobalAsset,
  };
};
