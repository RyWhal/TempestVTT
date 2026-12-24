import { supabase } from './supabase';
import { generateSessionCode } from './sessionCode';
import type { DbSession } from '../types';

/**
 * Who you are at a table. A person is a Supabase anonymous user: no email or
 * password, only an id kept in this browser. Joining with the table code links
 * that id to the table, and once migration 022 is applied the database answers
 * only to people who are linked.
 *
 * All of this is optional until then. With anonymous sign-ins off, or without
 * migration 021, the calls here do nothing and the app works as it always did.
 */

let signingIn: Promise<string | null> | null = null;

/** Sign in once per browser. Resolves to a problem to show, or null. */
export const ensureSignedIn = (): Promise<string | null> => {
  signingIn ??= (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) return null;
      const { error } = await supabase.auth.signInAnonymously();
      if (!error) return null;
      // Turned off for this project: do not ask again on this page.
      if (error.code === 'anonymous_provider_disabled') return null;
      signingIn = null;
      return error.status === 429
        ? 'Too many people have joined from this network in the last hour. Try again later.'
        : error.message;
    } catch (error) {
      signingIn = null;
      return error instanceof Error ? error.message : 'Unable to sign in';
    }
  })();
  return signingIn;
};

/** Link this browser to a table. Resolves to a problem to show, or null. */
export const enterTable = async (code: string, username: string): Promise<string | null> => {
  const problem = await ensureSignedIn();
  if (problem) return problem;
  // An error here only matters if the table then turns out to be closed, and
  // the caller finds that out by reading it.
  await supabase.rpc('join_table', { p_code: code, p_username: username });
  return null;
};

/** Missing before migration 021; refused while anonymous sign-ins are off. */
const isNotAvailable = (code: string) => code === 'PGRST202' || code === '42501';

/** Make a new table with this browser as its GM. Null means: do it the old way. */
export const createTable = async (
  name: string,
  username: string
): Promise<{ session: DbSession } | { error: string } | null> => {
  const problem = await ensureSignedIn();
  if (problem) return { error: problem };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data, error } = await supabase.rpc('create_table', {
      p_code: generateSessionCode(), p_name: name, p_username: username,
    });
    if (!error) return { session: data as DbSession };
    if (isNotAvailable(error.code)) return null;
    // 23505: that code is taken, so draw another.
    if (error.code !== '23505') return { error: error.message };
  }
  return { error: 'Could not find a free session code. Try again.' };
};

export const leaveTable = async (sessionId: string, username: string): Promise<void> => {
  await supabase.rpc('leave_table', { p_session_id: sessionId, p_username: username });
};

export interface TablePreview {
  name: string;
  players: Array<{ username: string; isGm: boolean }>;
}

/** Who sits at a table, for someone holding its code. Null when there is no such table. */
export const peekTable = async (code: string): Promise<TablePreview | null> => {
  const { data, error } = await supabase.rpc('peek_table', { p_code: code });
  if (!error) {
    if (!data) return null;
    const table = data as { name: string; players: Array<{ username: string; is_gm: boolean }> };
    return { name: table.name, players: table.players.map((p) => ({ username: p.username, isGm: p.is_gm })) };
  }

  // Migration 021 has not been applied: read the tables directly.
  const { data: session } = await supabase
    .from('sessions').select('id, name, current_gm_username').eq('code', code).maybeSingle();
  if (!session) return null;
  const { data: players } = await supabase
    .from('session_players').select('username').eq('session_id', session.id).order('username');
  return {
    name: session.name,
    players: (players ?? []).map((p) => ({ username: p.username, isGm: p.username === session.current_gm_username })),
  };
};
