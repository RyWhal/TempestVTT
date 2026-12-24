-- Additive only: nothing an older frontend relies on changes, so this can run
-- before or after the frontend that uses it is deployed.

-- 1. Token conditions (prone, stunned, ...) survive a reload.
ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.npc_instances
  ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Add one drawing under Postgres' row lock, so two people drawing at the
--    same moment both keep their lines. The partner of erase_map_drawings (017).
--    Sending the same drawing twice adds it once.
CREATE OR REPLACE FUNCTION public.append_map_drawing(p_map_id uuid, p_drawing jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  UPDATE public.maps
  SET drawing_data = COALESCE(drawing_data, '[]'::jsonb) || jsonb_build_array(p_drawing)
  WHERE id = p_map_id
    AND NOT COALESCE(drawing_data, '[]'::jsonb)
      @> jsonb_build_array(jsonb_build_object('id', p_drawing->'id'));
$$;
REVOKE ALL ON FUNCTION public.append_map_drawing(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.append_map_drawing(uuid, jsonb) TO anon, authenticated;

-- 3. Pin search_path on the two trigger functions the database linter flags.
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.sync_npc_instance_session_id() SET search_path = public;

-- 4. Remember who is at which table. Nothing is enforced yet: migration 022
--    does that. Recording it first means people already playing are known by
--    the time the doors close.
--
--    A person is a Supabase anonymous user: no email or password, just an id
--    kept in their browser. Knowing the table code is what lets them in. One
--    person may hold more than one name at a table, such as a GM testing in a
--    second tab.
CREATE TABLE IF NOT EXISTS public.session_members (
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, user_id, username)
);
CREATE INDEX IF NOT EXISTS session_members_user_idx ON public.session_members(user_id, session_id);
ALTER TABLE public.session_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_members FROM anon, authenticated;

-- Look at a table before sitting down: only for someone who has its code.
CREATE OR REPLACE FUNCTION public.peek_table(p_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'name', s.name,
    'players', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('username', p.username, 'is_gm', p.username = s.current_gm_username)
                       ORDER BY p.username)
      FROM public.session_players p WHERE p.session_id = s.id
    ), '[]'::jsonb)
  )
  FROM public.sessions s WHERE s.code = upper(trim(p_code));
$$;

CREATE OR REPLACE FUNCTION public.join_table(p_code text, p_username text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_session_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_username IS NULL OR length(trim(p_username)) NOT BETWEEN 2 AND 50 THEN
    RAISE EXCEPTION 'Username must be 2 to 50 characters';
  END IF;
  SELECT id INTO v_session_id FROM public.sessions WHERE code = upper(trim(p_code));
  IF v_session_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.session_members (session_id, user_id, username)
  VALUES (v_session_id, auth.uid(), p_username)
  ON CONFLICT DO NOTHING;
  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_table(p_code text, p_name text, p_username text)
RETURNS public.sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_session public.sessions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  -- The same alphabet as src/lib/sessionCode.ts, so nobody can pick an easy code.
  IF p_code IS NULL OR p_code !~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid session code';
  END IF;
  IF p_username IS NULL OR length(trim(p_username)) NOT BETWEEN 2 AND 50 THEN
    RAISE EXCEPTION 'Username must be 2 to 50 characters';
  END IF;
  INSERT INTO public.sessions (code, name, current_gm_username)
  VALUES (p_code, p_name, p_username)
  RETURNING * INTO v_session;
  INSERT INTO public.session_players (session_id, username, is_gm)
  VALUES (v_session.id, p_username, true);
  INSERT INTO public.session_members (session_id, user_id, username)
  VALUES (v_session.id, auth.uid(), p_username);
  RETURN v_session;
END;
$$;

-- Give up a name at a table. The caller's own row only.
CREATE OR REPLACE FUNCTION public.leave_table(p_session_id uuid, p_username text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.session_members
  WHERE session_id = p_session_id AND user_id = auth.uid() AND username = p_username;
$$;

-- Supabase grants new functions to anon by default, so name it as well.
REVOKE ALL ON FUNCTION public.peek_table(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.join_table(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_table(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_table(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.peek_table(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_table(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_table(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_table(uuid, text) TO authenticated;
