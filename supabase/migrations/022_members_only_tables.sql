-- Close the tables to strangers. Until now anyone holding the public key, which
-- ships in the page, could list every session and read, change or delete it.
-- From here on a person reaches a table only after joining it with its code.
--
-- DO NOT APPLY BEFORE ALL OF THESE:
--   1. Migration 021 is live.
--   2. The frontend that calls join_table and create_table is deployed.
--   3. Anonymous sign-ins are turned on (Supabase dashboard, Authentication,
--      Sign In / Providers). Without them nobody can join any table.
-- Pages left open from before need one reload. Undo with
-- supabase/rollback/022_members_only_tables.down.sql.
--
-- What this does not do: people at the same table still trust each other. A
-- player who reads the network traffic can see hidden NPCs, NPC notes and
-- fogged areas of their own table, and anyone with the code can take any name.

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.my_session_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT session_id FROM public.session_members WHERE user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION private.is_seated_as(p_session_id uuid, p_username text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.session_members
    WHERE session_id = p_session_id AND user_id = auth.uid() AND username = p_username
  );
$$;

CREATE OR REPLACE FUNCTION private.is_gm(p_session_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.session_members m
    JOIN public.sessions s ON s.id = m.session_id AND s.current_gm_username = m.username
    WHERE m.session_id = p_session_id AND m.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION private.my_session_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_seated_as(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_gm(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.my_session_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_seated_as(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_gm(uuid) TO authenticated;

-- Remove every policy on the session tables, whatever it is called: some were
-- made by hand in the dashboard. One left behind would keep the table open.
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN (
      'sessions', 'maps', 'characters', 'session_players', 'npc_templates', 'npc_instances',
      'dice_rolls', 'chat_messages', 'initiative_entries', 'initiative_roll_logs', 'handouts',
      'map_folders', 'token_folders', 'character_map_placements', 'session_player_accents')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Everything on the table belongs to everyone sitting at it. Migration 013
-- drops the folder tables, but the live database still has them, so skip
-- whatever is not there.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'maps', 'characters', 'session_players', 'npc_templates', 'npc_instances',
    'initiative_entries', 'initiative_roll_logs', 'handouts', 'map_folders', 'token_folders']
  LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format(
      'CREATE POLICY "Members only" ON public.%I FOR ALL TO authenticated
         USING (session_id IN (SELECT private.my_session_ids()))
         WITH CHECK (session_id IN (SELECT private.my_session_ids()))', t);
  END LOOP;
END $$;

-- Sessions are made by create_table and removed by an admin, so members may
-- only read and change them.
CREATE POLICY "Members read their table" ON public.sessions
  FOR SELECT TO authenticated USING (id IN (SELECT private.my_session_ids()));
CREATE POLICY "Members change their table" ON public.sessions
  FOR UPDATE TO authenticated
  USING (id IN (SELECT private.my_session_ids()))
  WITH CHECK (id IN (SELECT private.my_session_ids()));

CREATE POLICY "Members only" ON public.character_map_placements
  FOR ALL TO authenticated
  USING (session_id IN (SELECT private.my_session_ids()))
  WITH CHECK (
    session_id IN (SELECT private.my_session_ids())
    AND EXISTS (SELECT 1 FROM public.maps m WHERE m.id = map_id AND m.session_id = character_map_placements.session_id)
    AND EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.session_id = character_map_placements.session_id)
  );

CREATE POLICY "Members read active accents" ON public.session_player_accents
  FOR SELECT TO authenticated
  USING (expires_at > now() AND session_id IN (SELECT private.my_session_ids()));

-- Rolls: the database keeps the secret ones, and nobody can roll as someone else.
CREATE POLICY "Members read rolls meant for them" ON public.dice_rolls
  FOR SELECT TO authenticated USING (
    session_id IN (SELECT private.my_session_ids())
    AND (
      COALESCE(visibility, 'public') = 'public'
      OR private.is_seated_as(session_id, username)
      OR (visibility = 'gm_only' AND private.is_gm(session_id))
    )
  );
CREATE POLICY "Members roll as themselves" ON public.dice_rolls
  FOR INSERT TO authenticated WITH CHECK (private.is_seated_as(session_id, username));
CREATE POLICY "The GM clears rolls" ON public.dice_rolls
  FOR DELETE TO authenticated USING (private.is_gm(session_id));

CREATE POLICY "Members read chat" ON public.chat_messages
  FOR SELECT TO authenticated USING (session_id IN (SELECT private.my_session_ids()));
CREATE POLICY "Members chat as themselves" ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (
    private.is_seated_as(session_id, username)
    AND (NOT COALESCE(is_gm_announcement, false) OR private.is_gm(session_id))
  );

-- Files. The buckets are public, so pictures load by address without a policy;
-- these policies only govern listing, uploading and deleting. A file is never
-- overwritten, so there is no UPDATE policy.
--   maps/<session>/file, tokens/{characters,npcs}/<session>/file,
--   handouts/<session>/file, and global/file for the shared library.
CREATE OR REPLACE FUNCTION private.is_my_file(p_bucket text, p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.session_members
    WHERE user_id = auth.uid()
      AND session_id::text = split_part(p_name, '/', CASE WHEN p_bucket = 'tokens' THEN 2 ELSE 1 END)
  );
$$;
REVOKE ALL ON FUNCTION private.is_my_file(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_my_file(text, text) TO authenticated;

DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND concat(qual, ' ', with_check) ~ '''(maps|tokens|handouts)'''
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', p.policyname);
  END LOOP;
END $$;

CREATE POLICY "Members see their table's files" ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id IN ('maps', 'tokens', 'handouts') AND private.is_my_file(bucket_id, name));
CREATE POLICY "Members delete their table's files" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id IN ('maps', 'tokens', 'handouts') AND private.is_my_file(bucket_id, name));
CREATE POLICY "Members upload to their table" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id IN ('maps', 'tokens', 'handouts') AND private.is_my_file(bucket_id, name));
-- The admin page signs in by its own token, which Storage cannot see. A stray
-- file here is harmless: the library lists only rows an admin has added.
CREATE POLICY "Uploads for the shared library" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id IN ('maps', 'tokens') AND name LIKE 'global/%');
