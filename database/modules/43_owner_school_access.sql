-- =============================================================================
-- EduNestIO :: Module 43 - Single platform account + owner "open a school portal"
-- 1) One platform role: PlatformOwner. The unused SaaSSuperAdmin role is removed.
-- 2) The platform account's username becomes "superadmin" (was "platform.owner").
-- 3) The owner can open any school's portal. The chosen school is stored on the
--    owner's own session (core.user_session.tenant_id). While a school is open the
--    session resolves to that tenant with SchoolAdmin permissions. Every switch is
--    written to core.audit_log. Idempotent.
-- =============================================================================

-- 1) Single platform role ------------------------------------------------------
DELETE FROM core.role_permission rp USING core.role r
 WHERE rp.role_id = r.role_id AND r.name = 'SaaSSuperAdmin';
DELETE FROM core.role r
 WHERE r.name = 'SaaSSuperAdmin'
   AND NOT EXISTS (SELECT 1 FROM core.user_role ur WHERE ur.role_id = r.role_id);
-- PlatformOwner keeps owner-portal access and also holds platform.tenant.manage.
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name = 'PlatformOwner' AND p.code IN ('platform.owner', 'platform.tenant.manage')
ON CONFLICT DO NOTHING;
UPDATE core.role SET description = 'Platform owner (superadmin): owner portal, all schools, can open any school portal'
 WHERE name = 'PlatformOwner';

-- 2) Rename the platform account ----------------------------------------------
UPDATE core.app_user u SET username = 'superadmin', full_name = COALESCE(NULLIF(u.full_name, 'Platform Owner'), 'Super Admin')
 WHERE u.tenant_id IS NULL AND lower(u.username) = 'platform.owner'
   AND NOT EXISTS (SELECT 1 FROM core.app_user x WHERE x.tenant_id IS NULL AND lower(x.username) = 'superadmin');

-- 3) Session resolves to the opened school for the owner -----------------------
CREATE OR REPLACE FUNCTION core._is_platform_owner(p_user bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id
                    WHERE ur.user_id = p_user AND r.name = 'PlatformOwner');
$$;

CREATE OR REPLACE FUNCTION core.fn_validate_session(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_token text := p_payload->>'token';
    v_sess  core.user_session%ROWTYPE;
    v_user  core.app_user%ROWTYPE;
    v_roles jsonb; v_perms jsonb; v_student_id bigint;
    v_tenant integer;
BEGIN
    SELECT * INTO v_sess FROM core.user_session
     WHERE token = v_token AND revoked_at IS NULL AND expires_at > now();
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result_code', 5, 'message', 'Invalid or expired token', 'data', NULL);
    END IF;
    SELECT * INTO v_user FROM core.app_user WHERE user_id = v_sess.user_id AND is_active = true;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result_code', 5, 'message', 'User inactive', 'data', NULL);
    END IF;
    IF v_user.tenant_id IS NOT NULL AND EXISTS (SELECT 1 FROM core.tenant WHERE tenant_id = v_user.tenant_id AND status = 'Suspended') THEN
        RETURN jsonb_build_object('result_code', 5, 'message', 'School access disabled', 'data', NULL);
    END IF;

    IF v_user.tenant_id IS NULL AND v_sess.tenant_id IS NOT NULL AND core._is_platform_owner(v_user.user_id) THEN
        -- Owner viewing a school: that tenant, with the SchoolAdmin permission set.
        v_tenant := v_sess.tenant_id;
        v_roles := jsonb_build_array('PlatformOwner', 'SchoolAdmin');
        SELECT jsonb_agg(DISTINCT p.code) INTO v_perms
          FROM core.role r
          JOIN core.role_permission rp ON rp.role_id = r.role_id
          JOIN core.permission p ON p.permission_id = rp.permission_id
         WHERE (r.name = 'SchoolAdmin' AND p.code NOT LIKE 'platform.%')
            OR (r.name = 'PlatformOwner');
    ELSE
        v_tenant := v_user.tenant_id;
        -- to_jsonb(r) keeps this working before and after module 41 adds display_name.
        SELECT jsonb_agg(COALESCE(to_jsonb(r)->>'display_name', r.name)) INTO v_roles
          FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = v_user.user_id;
        SELECT jsonb_agg(DISTINCT p.code) INTO v_perms
          FROM core.user_role ur
          JOIN core.role_permission rp ON rp.role_id = ur.role_id
          JOIN core.permission p ON p.permission_id = rp.permission_id
         WHERE ur.user_id = v_user.user_id;
        SELECT student_id INTO v_student_id
          FROM academics.student WHERE user_id = v_user.user_id AND tenant_id = v_user.tenant_id LIMIT 1;
    END IF;

    RETURN jsonb_build_object('result_code', 0, 'message', 'Success',
        'data', jsonb_build_object(
            'user_id', v_user.user_id, 'tenant_id', v_tenant, 'username', v_user.username,
            'email', v_user.email, 'student_id', v_student_id,
            'roles', COALESCE(v_roles,'[]'::jsonb), 'permissions', COALESCE(v_perms,'[]'::jsonb)));
END;
$$;

-- -----------------------------------------------------------------------------
-- core.fn_session_set_tenant : owner opens a school (tenant_id > 0) or returns to
-- the owner portal (tenant_id 0/null) on the current session.
-- Inputs : p_tenant_id (ignored), p_payload { token, tenant_id, correlation_id }
-- Returns: data { tenant_id, tenant_name }
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.fn_session_set_tenant(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_token  text    := p_payload->>'token';
    v_target integer := NULLIF(COALESCE((p_payload->>'tenant_id')::integer, 0), 0);
    v_sess   core.user_session%ROWTYPE;
    v_name   text;
BEGIN
    SELECT * INTO v_sess FROM core.user_session
     WHERE token = v_token AND revoked_at IS NULL AND expires_at > now();
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result_code', 5, 'message', 'Invalid or expired token', 'data', NULL);
    END IF;
    IF NOT core._is_platform_owner(v_sess.user_id)
       OR EXISTS (SELECT 1 FROM core.app_user WHERE user_id = v_sess.user_id AND tenant_id IS NOT NULL) THEN
        RETURN jsonb_build_object('result_code', 6, 'message', 'Only the platform owner can open a school portal.', 'data', NULL);
    END IF;
    IF v_target IS NOT NULL THEN
        SELECT name INTO v_name FROM core.tenant WHERE tenant_id = v_target;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('result_code', 4, 'message', 'School not found.', 'data', NULL);
        END IF;
    END IF;

    UPDATE core.user_session SET tenant_id = v_target WHERE session_id = v_sess.session_id;

    INSERT INTO core.audit_log (tenant_id, actor_user_id, action, entity, entity_id, correlation_id, changes)
    VALUES (COALESCE(v_target, v_sess.tenant_id), v_sess.user_id,
            CASE WHEN v_target IS NULL THEN 'OwnerExitSchool' ELSE 'OwnerEnterSchool' END,
            'tenant', COALESCE(v_target, v_sess.tenant_id)::text, p_payload->>'correlation_id',
            jsonb_build_object('from_tenant', v_sess.tenant_id, 'to_tenant', v_target));

    RETURN jsonb_build_object('result_code', 0, 'message', 'Success',
        'data', jsonb_build_object('tenant_id', COALESCE(v_target, 0), 'tenant_name', v_name));
END;
$$;
