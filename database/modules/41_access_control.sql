-- =============================================================================
-- EduNestIO :: Module 41 - School access control
-- The school admin creates logins (teacher, accountant, receptionist, ...) and decides
-- what each person can see and do, using system roles or custom roles built from
-- individual permissions.
--
--   * core.role.tenant_id     : NULL = system role; set = custom role of that school.
--   * core.role.display_name  : what users see for a custom role. The internal name stays
--                               unique ("c<tenant>:<random>") so the global unique name rule holds.
--   * access.manage           : permission that opens the Access Control screen (SchoolAdmin).
--
-- Safety rules enforced here (not only in the UI):
--   * Nobody can grant a permission they do not hold themselves (no privilege escalation).
--   * platform.* permissions can never be given to a school role.
--   * Usernames are unique across all schools (sign-in takes only a username).
--   * The last active SchoolAdmin cannot be disabled or demoted. Nobody can disable themselves.
--   * Disabling a login or resetting its password ends its open sessions.
-- Safe to re-run.
-- =============================================================================
ALTER TABLE core.role ADD COLUMN IF NOT EXISTS display_name varchar(80) NULL;
ALTER TABLE core.role ADD COLUMN IF NOT EXISTS tenant_id integer NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE;
ALTER TABLE core.role ADD COLUMN IF NOT EXISTS created_by bigint NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_role_tenant_display ON core.role (tenant_id, lower(display_name)) WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_user_role_role ON core.user_role (role_id);

INSERT INTO core.permission (code, module, description) VALUES
 ('access.manage', 'Access', 'Create logins and roles, and choose what each person can see and do')
ON CONFLICT (code) DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name = 'SchoolAdmin' AND p.code = 'access.manage'
ON CONFLICT DO NOTHING;

-- ---- helpers ----------------------------------------------------------------
-- Permissions a user holds (platform.* never counts: it cannot be delegated).
CREATE OR REPLACE FUNCTION core._access_perms(p_user bigint) RETURNS text[]
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(array_agg(DISTINCT p.code), ARRAY[]::text[])
      FROM core.user_role ur
      JOIN core.role_permission rp ON rp.role_id = ur.role_id
      JOIN core.permission p ON p.permission_id = rp.permission_id
     WHERE ur.user_id = p_user AND p.code NOT LIKE 'platform.%';
$$;

-- Roles that never appear in the school's role list.
CREATE OR REPLACE FUNCTION core._access_hidden_roles() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$ SELECT ARRAY['SaaSSuperAdmin','PlatformOwner','Student','Guardian']::text[]; $$;

-- True when the actor holds every permission the target holds (so the actor may change the target).
CREATE OR REPLACE FUNCTION core._access_can_manage(p_actor bigint, p_target bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT core._access_perms(p_target) <@ core._access_perms(p_actor);
$$;

CREATE OR REPLACE FUNCTION core._access_active_admins(p_tenant integer, p_excluding bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT count(DISTINCT u.user_id)::int
      FROM core.app_user u JOIN core.user_role ur ON ur.user_id = u.user_id JOIN core.role r ON r.role_id = ur.role_id
     WHERE u.tenant_id = p_tenant AND u.is_active AND r.name = 'SchoolAdmin' AND u.user_id <> COALESCE(p_excluding, 0);
$$;

CREATE OR REPLACE FUNCTION core._access_audit(p_tenant integer, p_actor bigint, p_action text, p_entity_id text, p_changes jsonb) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO core.audit_log (tenant_id, actor_user_id, action, entity, entity_id, changes)
    VALUES (p_tenant, p_actor, p_action, 'access', p_entity_id, p_changes);
$$;

-- ---- permission catalog (what the caller may hand out) -----------------------
-- Payload: {actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_catalog(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_actor bigint := (p_payload->>'actor_user_id')::bigint; v_mods jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('module', x.module, 'permissions', x.perms) ORDER BY x.module), '[]'::jsonb) INTO v_mods
      FROM (SELECT p.module, jsonb_agg(jsonb_build_object('code', p.code, 'description', p.description) ORDER BY p.code) AS perms
              FROM core.permission p WHERE p.code = ANY (core._access_perms(v_actor)) GROUP BY p.module) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('modules', v_mods));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- ---- roles ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.fn_access_role_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'role_id', r.role_id, 'name', COALESCE(r.display_name, r.name), 'description', r.description,
               'is_custom', r.tenant_id IS NOT NULL,
               'permissions', COALESCE((SELECT jsonb_agg(p.code ORDER BY p.code) FROM core.role_permission rp JOIN core.permission p ON p.permission_id = rp.permission_id
                                         WHERE rp.role_id = r.role_id AND p.code NOT LIKE 'platform.%'), '[]'::jsonb),
               'user_count', (SELECT count(*) FROM core.user_role ur JOIN core.app_user u ON u.user_id = ur.user_id WHERE ur.role_id = r.role_id AND u.tenant_id = p_tenant_id)
           ) ORDER BY (r.tenant_id IS NOT NULL), COALESCE(r.display_name, r.name)), '[]'::jsonb) INTO v_items
      FROM core.role r
     WHERE r.tenant_id = p_tenant_id OR (r.tenant_id IS NULL AND NOT (r.name = ANY (core._access_hidden_roles())));
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {role_id?, name, description?, permissions[], actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_role_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_id integer := NULLIF(p_payload->>'role_id','')::integer;
    v_actor bigint := (p_payload->>'actor_user_id')::bigint;
    v_name text := trim(COALESCE(p_payload->>'name',''));
    v_desc text := NULLIF(trim(COALESCE(p_payload->>'description','')),'');
    v_codes text[] := ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(p_payload->'permissions','[]'::jsonb)));
    v_mine text[] := core._access_perms(v_actor);
    v_found int; v_bad text;
BEGIN
    IF length(v_name) < 2 OR length(v_name) > 60 THEN RETURN jsonb_build_object('result_code',3,'message','Role name must be 2 to 60 characters','data',NULL); END IF;
    IF cardinality(v_codes) = 0 THEN RETURN jsonb_build_object('result_code',3,'message','Choose at least one permission','data',NULL); END IF;
    SELECT count(*) INTO v_found FROM core.permission WHERE code = ANY (v_codes) AND code NOT LIKE 'platform.%';
    IF v_found <> cardinality(v_codes) THEN RETURN jsonb_build_object('result_code',3,'message','Unknown permission in the list','data',NULL); END IF;
    SELECT string_agg(c, ', ') INTO v_bad FROM unnest(v_codes) c WHERE NOT (c = ANY (v_mine));
    IF v_bad IS NOT NULL THEN RETURN jsonb_build_object('result_code',6,'message','You cannot grant access you do not have: ' || v_bad,'data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM core.role WHERE tenant_id IS NULL AND lower(name) = lower(v_name)) THEN
        RETURN jsonb_build_object('result_code',7,'message','That name is used by a built-in role. Choose another name','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM core.role WHERE tenant_id = p_tenant_id AND lower(display_name) = lower(v_name) AND role_id IS DISTINCT FROM v_id) THEN
        RETURN jsonb_build_object('result_code',7,'message','A role with this name already exists','data',NULL); END IF;
    IF v_id IS NULL THEN
        INSERT INTO core.role (name, display_name, description, is_system, tenant_id, created_by)
        VALUES ('c' || p_tenant_id || ':' || left(md5(clock_timestamp()::text || random()::text), 12), v_name, v_desc, false, p_tenant_id, v_actor)
        RETURNING role_id INTO v_id;
    ELSE
        PERFORM 1 FROM core.role WHERE role_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Role not found (built-in roles cannot be edited)','data',NULL); END IF;
        UPDATE core.role SET display_name = v_name, description = v_desc WHERE role_id = v_id;
    END IF;
    -- Only permissions the caller holds can be removed; the rest of the role stays as it was.
    DELETE FROM core.role_permission rp USING core.permission p
     WHERE rp.role_id = v_id AND p.permission_id = rp.permission_id AND p.code = ANY (v_mine) AND NOT (p.code = ANY (v_codes));
    INSERT INTO core.role_permission (role_id, permission_id)
    SELECT v_id, p.permission_id FROM core.permission p WHERE p.code = ANY (v_codes) ON CONFLICT DO NOTHING;
    PERFORM core._access_audit(p_tenant_id, v_actor, 'role.save', v_id::text, jsonb_build_object('name', v_name, 'permissions', to_jsonb(v_codes)));
    RETURN jsonb_build_object('result_code',0,'message','Role saved','data',jsonb_build_object('role_id', v_id));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {role_id, actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_role_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id integer := (p_payload->>'role_id')::integer; v_actor bigint := (p_payload->>'actor_user_id')::bigint; v_n int;
BEGIN
    PERFORM 1 FROM core.role WHERE role_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Role not found (built-in roles cannot be deleted)','data',NULL); END IF;
    SELECT count(*) INTO v_n FROM core.user_role WHERE role_id = v_id;
    IF v_n > 0 THEN RETURN jsonb_build_object('result_code',3,'message','This role is given to ' || v_n || ' login(s). Move them to another role first','data',NULL); END IF;
    DELETE FROM core.role WHERE role_id = v_id AND tenant_id = p_tenant_id;
    PERFORM core._access_audit(p_tenant_id, v_actor, 'role.delete', v_id::text, NULL);
    RETURN jsonb_build_object('result_code',0,'message','Role deleted','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- ---- users ------------------------------------------------------------------
-- Payload: {search?}. Students and guardians are managed from their own screens, so they are not listed.
CREATE OR REPLACE FUNCTION core.fn_access_user_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_s text := NULLIF(trim(COALESCE(p_payload->>'search','')),''); v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'user_id', u.user_id, 'username', u.username, 'full_name', u.full_name, 'email', u.email, 'is_active', u.is_active,
               'last_login_at', u.last_login_at, 'created_at', u.created_at,
               'roles', COALESCE((SELECT jsonb_agg(jsonb_build_object('role_id', r.role_id, 'name', COALESCE(r.display_name, r.name)) ORDER BY COALESCE(r.display_name, r.name))
                                    FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id), '[]'::jsonb)
           ) ORDER BY u.is_active DESC, lower(COALESCE(u.full_name, u.username))), '[]'::jsonb) INTO v_items
      FROM (SELECT * FROM core.app_user x WHERE x.tenant_id = p_tenant_id
               AND NOT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = x.user_id AND r.name IN ('Student','Guardian'))
               AND (v_s IS NULL OR x.username ILIKE '%' || v_s || '%' OR x.full_name ILIKE '%' || v_s || '%' OR x.email ILIKE '%' || v_s || '%')
             ORDER BY x.user_id LIMIT 500) u;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {user_id?, username (create), full_name, email?, role_ids[], password_hash/password_salt (create), actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_user_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_id bigint := NULLIF(p_payload->>'user_id','')::bigint;
    v_actor bigint := (p_payload->>'actor_user_id')::bigint;
    v_username text := trim(COALESCE(p_payload->>'username',''));
    v_full text := trim(COALESCE(p_payload->>'full_name',''));
    v_email text := NULLIF(trim(COALESCE(p_payload->>'email','')),'');
    v_roles integer[] := ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(p_payload->'role_ids','[]'::jsonb))::integer);
    v_valid int; v_missing text; v_target_is_admin boolean; v_new_is_admin boolean;
BEGIN
    IF length(v_full) < 2 THEN RETURN jsonb_build_object('result_code',3,'message','Enter the person''s full name','data',NULL); END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN jsonb_build_object('result_code',3,'message','Enter a valid email address','data',NULL); END IF;
    IF v_id IS NULL THEN
        IF v_username !~ '^[A-Za-z0-9._@-]{3,60}$' THEN
            RETURN jsonb_build_object('result_code',3,'message','Username must be 3 to 60 letters, digits or . _ @ -','data',NULL); END IF;
        IF COALESCE(p_payload->>'password_hash','') = '' THEN RETURN jsonb_build_object('result_code',3,'message','Password is required','data',NULL); END IF;
        IF EXISTS (SELECT 1 FROM core.app_user WHERE lower(username) = lower(v_username)) THEN
            RETURN jsonb_build_object('result_code',7,'message','This username is already taken. Choose another one','data',NULL); END IF;
    END IF;
    IF cardinality(v_roles) = 0 THEN RETURN jsonb_build_object('result_code',3,'message','Choose at least one role','data',NULL); END IF;
    SELECT count(*) INTO v_valid FROM core.role r
     WHERE r.role_id = ANY (v_roles) AND (r.tenant_id = p_tenant_id OR (r.tenant_id IS NULL AND NOT (r.name = ANY (core._access_hidden_roles()))));
    IF v_valid <> cardinality(v_roles) THEN RETURN jsonb_build_object('result_code',3,'message','One of the chosen roles cannot be used','data',NULL); END IF;
    -- No privilege escalation: every permission of the chosen roles must be one the caller holds.
    SELECT string_agg(DISTINCT p.code, ', ') INTO v_missing
      FROM core.role_permission rp JOIN core.permission p ON p.permission_id = rp.permission_id
     WHERE rp.role_id = ANY (v_roles) AND p.code NOT LIKE 'platform.%' AND NOT (p.code = ANY (core._access_perms(v_actor)));
    IF v_missing IS NOT NULL THEN RETURN jsonb_build_object('result_code',6,'message','You cannot give access you do not have: ' || v_missing,'data',NULL); END IF;
    SELECT EXISTS (SELECT 1 FROM core.role WHERE role_id = ANY (v_roles) AND name = 'SchoolAdmin') INTO v_new_is_admin;

    IF v_id IS NULL THEN
        INSERT INTO core.app_user (tenant_id, username, email, full_name, password_hash, password_salt, is_active, created_by)
        VALUES (p_tenant_id, v_username, v_email, v_full, p_payload->>'password_hash', p_payload->>'password_salt', true, v_actor)
        RETURNING user_id INTO v_id;
        INSERT INTO core.user_role (user_id, role_id) SELECT v_id, x FROM unnest(v_roles) x ON CONFLICT DO NOTHING;
        PERFORM core._access_audit(p_tenant_id, v_actor, 'user.create', v_id::text, jsonb_build_object('username', v_username, 'roles', to_jsonb(v_roles)));
        RETURN jsonb_build_object('result_code',0,'message','Login created','data',jsonb_build_object('user_id', v_id));
    END IF;

    PERFORM 1 FROM core.app_user u WHERE u.user_id = v_id AND u.tenant_id = p_tenant_id
        AND NOT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('Student','Guardian'));
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Login not found','data',NULL); END IF;
    IF NOT core._access_can_manage(v_actor, v_id) THEN
        RETURN jsonb_build_object('result_code',6,'message','This login has more access than you. You cannot change it','data',NULL); END IF;
    UPDATE core.app_user SET full_name = v_full, email = v_email, updated_at = now(), updated_by = v_actor WHERE user_id = v_id;
    IF v_id = v_actor THEN
        -- A person cannot change their own roles (prevents locking out the only admin).
        RETURN jsonb_build_object('result_code',0,'message','Profile saved. You cannot change your own roles','data',jsonb_build_object('user_id', v_id));
    END IF;
    SELECT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = v_id AND r.name = 'SchoolAdmin') INTO v_target_is_admin;
    IF v_target_is_admin AND NOT v_new_is_admin AND core._access_active_admins(p_tenant_id, v_id) = 0 THEN
        RAISE EXCEPTION 'The school needs at least one active School Admin';
    END IF;
    -- Replace only the roles this screen manages; any other role of the login is left alone.
    DELETE FROM core.user_role ur USING core.role r
     WHERE ur.user_id = v_id AND r.role_id = ur.role_id AND NOT (ur.role_id = ANY (v_roles))
       AND (r.tenant_id = p_tenant_id OR (r.tenant_id IS NULL AND NOT (r.name = ANY (core._access_hidden_roles()))));
    INSERT INTO core.user_role (user_id, role_id) SELECT v_id, x FROM unnest(v_roles) x ON CONFLICT DO NOTHING;
    PERFORM core._access_audit(p_tenant_id, v_actor, 'user.update', v_id::text, jsonb_build_object('roles', to_jsonb(v_roles)));
    RETURN jsonb_build_object('result_code',0,'message','Login saved. New access applies the next time this person signs in','data',jsonb_build_object('user_id', v_id));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {user_id, active, actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_user_set_active(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'user_id')::bigint; v_actor bigint := (p_payload->>'actor_user_id')::bigint;
        v_active boolean := COALESCE((p_payload->>'active')::boolean, true); v_admin boolean;
BEGIN
    PERFORM 1 FROM core.app_user u WHERE u.user_id = v_id AND u.tenant_id = p_tenant_id
        AND NOT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('Student','Guardian'));
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Login not found','data',NULL); END IF;
    IF NOT v_active THEN
        IF v_id = v_actor THEN RETURN jsonb_build_object('result_code',3,'message','You cannot disable your own login','data',NULL); END IF;
        IF NOT core._access_can_manage(v_actor, v_id) THEN RETURN jsonb_build_object('result_code',6,'message','This login has more access than you. You cannot change it','data',NULL); END IF;
        SELECT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = v_id AND r.name = 'SchoolAdmin') INTO v_admin;
        IF v_admin AND core._access_active_admins(p_tenant_id, v_id) = 0 THEN
            RETURN jsonb_build_object('result_code',3,'message','The school needs at least one active School Admin','data',NULL); END IF;
    ELSIF NOT core._access_can_manage(v_actor, v_id) THEN
        RETURN jsonb_build_object('result_code',6,'message','This login has more access than you. You cannot change it','data',NULL);
    END IF;
    UPDATE core.app_user SET is_active = v_active, failed_attempts = 0, locked_until = NULL, updated_at = now(), updated_by = v_actor WHERE user_id = v_id;
    IF NOT v_active THEN UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_id AND revoked_at IS NULL; END IF;
    PERFORM core._access_audit(p_tenant_id, v_actor, CASE WHEN v_active THEN 'user.enable' ELSE 'user.disable' END, v_id::text, NULL);
    RETURN jsonb_build_object('result_code',0,'message', CASE WHEN v_active THEN 'Login enabled' ELSE 'Login disabled' END,'data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {user_id, password_hash, password_salt, actor_user_id}
CREATE OR REPLACE FUNCTION core.fn_access_user_reset_password(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'user_id')::bigint; v_actor bigint := (p_payload->>'actor_user_id')::bigint;
BEGIN
    PERFORM 1 FROM core.app_user u WHERE u.user_id = v_id AND u.tenant_id = p_tenant_id
        AND NOT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('Student','Guardian'));
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Login not found','data',NULL); END IF;
    IF NOT core._access_can_manage(v_actor, v_id) THEN
        RETURN jsonb_build_object('result_code',6,'message','This login has more access than you. You cannot change it','data',NULL); END IF;
    UPDATE core.app_user SET password_hash = p_payload->>'password_hash', password_salt = p_payload->>'password_salt',
           failed_attempts = 0, locked_until = NULL, updated_at = now(), updated_by = v_actor WHERE user_id = v_id;
    IF v_id <> v_actor THEN UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_id AND revoked_at IS NULL; END IF;
    PERFORM core._access_audit(p_tenant_id, v_actor, 'user.reset_password', v_id::text, NULL);
    RETURN jsonb_build_object('result_code',0,'message','Password changed','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;
