-- Undo 022: every table is open to anyone with the public key again, as before.
-- Migration 021 can stay.
DO $$
DECLARE
  p record;
  t text;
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

  FOREACH t IN ARRAY ARRAY[
    'sessions', 'maps', 'characters', 'session_players', 'npc_templates', 'npc_instances',
    'dice_rolls', 'chat_messages', 'initiative_entries', 'initiative_roll_logs', 'handouts',
    'map_folders', 'token_folders']
  LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('CREATE POLICY "Allow all operations" ON public.%I FOR ALL USING (true) WITH CHECK (true)', t);
  END LOOP;

  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND concat(qual, ' ', with_check) ~ '''(maps|tokens|handouts)'''
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', p.policyname);
  END LOOP;
END $$;

CREATE POLICY "Table participants manage placements" ON public.character_map_placements
  FOR ALL USING (true) WITH CHECK (
    EXISTS (SELECT 1 FROM public.maps m WHERE m.id = map_id AND m.session_id = character_map_placements.session_id)
    AND EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.session_id = character_map_placements.session_id)
  );
CREATE POLICY "Read active accent reservations" ON public.session_player_accents
  FOR SELECT TO anon, authenticated USING (expires_at > now());
CREATE POLICY "Open table files" ON storage.objects
  FOR ALL USING (bucket_id IN ('maps', 'tokens', 'handouts'))
  WITH CHECK (bucket_id IN ('maps', 'tokens', 'handouts'));
