-- Enforce admin actions in the database instead of in the browser.
--
-- Before this migration the admin dashboard called app_require_admin_session()
-- and then wrote to global_assets / sessions / session_players directly with the
-- public anon key. The check and the write were two separate requests, so anyone
-- holding the anon key (it ships in the JS bundle) could skip the check.
--
-- Session-scoped tables stay trust-based (see 001). This migration closes the
-- cross-session surface: the global asset library and the admin audit trail.

-- 1. Pin search_path on the SECURITY DEFINER functions from 012/015 so objects
--    created in another schema cannot shadow the tables and pgcrypto calls.
ALTER FUNCTION app_is_valid_admin_session(TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_require_admin_session(TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_admin_login(TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_admin_logout(TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_admin_log_action(TEXT, TEXT, JSONB) SET search_path = public, extensions;
ALTER FUNCTION app_admin_change_password(TEXT, TEXT, TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_admin_get_sessions_with_counts(TEXT) SET search_path = public, extensions;
ALTER FUNCTION app_admin_get_logs(TEXT, INT) SET search_path = public, extensions;

-- 2. Global assets: everyone may read active assets, nobody writes directly.
DROP POLICY IF EXISTS "Allow all on global_assets" ON global_assets;
DROP POLICY IF EXISTS "Read active global assets" ON global_assets;
CREATE POLICY "Read active global assets" ON global_assets
  FOR SELECT TO anon, authenticated USING (is_active);
REVOKE INSERT, UPDATE, DELETE ON global_assets FROM anon, authenticated;

CREATE OR REPLACE FUNCTION app_admin_get_global_assets(p_token TEXT)
RETURNS SETOF global_assets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM app_require_admin_session(p_token);
  RETURN QUERY SELECT * FROM global_assets ORDER BY created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION app_admin_create_global_asset(
  p_token TEXT,
  p_asset_type TEXT,
  p_name TEXT,
  p_description TEXT,
  p_image_url TEXT,
  p_default_size TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_width INT DEFAULT NULL,
  p_height INT DEFAULT NULL,
  p_tags TEXT[] DEFAULT '{}',
  p_is_active BOOLEAN DEFAULT TRUE
)
RETURNS global_assets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_asset global_assets;
BEGIN
  PERFORM app_require_admin_session(p_token);

  IF p_asset_type NOT IN ('token', 'map') THEN
    RAISE EXCEPTION 'Asset type must be token or map';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Asset name is required';
  END IF;
  IF p_image_url IS NULL OR p_image_url !~* '^https?://' THEN
    RAISE EXCEPTION 'Asset image must be an http(s) URL';
  END IF;

  INSERT INTO global_assets (
    asset_type, name, description, image_url, default_size,
    category, width, height, tags, is_active
  )
  VALUES (
    p_asset_type, trim(p_name), COALESCE(p_description, ''), p_image_url,
    COALESCE(p_default_size, 'medium'), p_category, p_width, p_height,
    COALESCE(p_tags, '{}'), COALESCE(p_is_active, TRUE)
  )
  RETURNING * INTO v_asset;

  INSERT INTO admin_logs (action, details)
  VALUES ('asset_created', jsonb_build_object('assetId', v_asset.id, 'name', v_asset.name));

  RETURN v_asset;
END;
$$;

CREATE OR REPLACE FUNCTION app_admin_delete_global_asset(p_token TEXT, p_asset_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM app_require_admin_session(p_token);

  DELETE FROM global_assets WHERE id = p_asset_id;

  INSERT INTO admin_logs (action, details)
  VALUES ('asset_deleted', jsonb_build_object('assetId', p_asset_id));
END;
$$;

-- 3. Session administration: one request that checks the token, acts and logs.
CREATE OR REPLACE FUNCTION app_admin_get_session_players(p_token TEXT, p_session_id UUID)
RETURNS SETOF session_players
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM app_require_admin_session(p_token);
  RETURN QUERY SELECT * FROM session_players WHERE session_id = p_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_admin_delete_session(p_token TEXT, p_session_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM app_require_admin_session(p_token);

  DELETE FROM sessions WHERE id = p_session_id;

  INSERT INTO admin_logs (action, details)
  VALUES ('session_deleted', jsonb_build_object('sessionId', p_session_id));
END;
$$;

CREATE OR REPLACE FUNCTION app_admin_remove_player(
  p_token TEXT,
  p_session_id UUID,
  p_player_id UUID
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM app_require_admin_session(p_token);

  DELETE FROM session_players WHERE id = p_player_id AND session_id = p_session_id;

  INSERT INTO admin_logs (action, details)
  VALUES ('player_removed', jsonb_build_object('sessionId', p_session_id, 'playerId', p_player_id));
END;
$$;

-- 4. Reject short admin passwords in the database, not only in the form.
CREATE OR REPLACE FUNCTION app_admin_change_password(
  p_token TEXT,
  p_current_password TEXT,
  p_new_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_password_hash TEXT;
BEGIN
  PERFORM app_require_admin_session(p_token);

  IF p_new_password IS NULL OR length(p_new_password) < 12 THEN
    RAISE EXCEPTION 'New password must be at least 12 characters';
  END IF;

  SELECT value INTO v_password_hash
  FROM system_settings
  WHERE key = 'admin_password';

  IF v_password_hash IS NULL OR crypt(p_current_password, v_password_hash) <> v_password_hash THEN
    RETURN FALSE;
  END IF;

  UPDATE system_settings
  SET value = crypt(p_new_password, gen_salt('bf'))
  WHERE key = 'admin_password';

  -- Changing the password signs out every other admin session.
  DELETE FROM admin_sessions
  WHERE token_hash <> encode(digest(p_token, 'sha256'), 'hex');

  INSERT INTO admin_logs (action, details)
  VALUES ('password_changed', '{}'::jsonb);

  RETURN TRUE;
END;
$$;

-- 5. Enforce upload limits in Storage itself. The browser checks in
--    src/lib/validation.ts are advisory; these are not.
UPDATE storage.buckets
SET file_size_limit = 25 * 1024 * 1024,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'maps';

UPDATE storage.buckets
SET file_size_limit = 2 * 1024 * 1024,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
WHERE id = 'tokens';

UPDATE storage.buckets
SET file_size_limit = 10 * 1024 * 1024,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'handouts';
