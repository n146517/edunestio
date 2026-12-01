-- =============================================================================
-- EduNestIO :: Module 42 - Staff onboarding
-- The school admin hires a person in one guided flow: personal details, post, salary, login and
-- access, and a joining-documents checklist that is tracked until the onboarding is complete.
--
--   * academics.teacher.onboarding_status : InProgress | Complete (all existing staff are Complete).
--   * academics.staff_onboarding_item     : the joining checklist of one staff member.
--   * core.app_user.must_change_password  : a temporary password must be replaced at first sign-in.
--
-- The hire itself reuses academics.fn_teacher_save (profile, login, post role, subjects, class teacher,
-- default salary), so one hire is one transaction: any failure undoes everything.
-- Safe to re-run.
-- =============================================================================
ALTER TABLE core.app_user ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE academics.teacher ADD COLUMN IF NOT EXISTS onboarding_status varchar(12) NOT NULL DEFAULT 'Complete';
ALTER TABLE academics.teacher ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz NULL;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_teacher_onboarding') THEN
        ALTER TABLE academics.teacher ADD CONSTRAINT ck_teacher_onboarding CHECK (onboarding_status IN ('InProgress','Complete'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS academics.staff_onboarding_item (
    item_id     bigserial    PRIMARY KEY,
    tenant_id   integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id  bigint       NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    item_key    varchar(40)  NOT NULL,
    label       varchar(150) NOT NULL,
    is_required boolean      NOT NULL DEFAULT true,
    status      varchar(10)  NOT NULL DEFAULT 'Pending',    -- Pending | Received | Waived
    received_on date         NULL,
    note        varchar(300) NULL,
    updated_by  bigint       NULL,
    updated_at  timestamptz  NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_onboarding_item UNIQUE (teacher_id, item_key),
    CONSTRAINT ck_onboarding_item_status CHECK (status IN ('Pending','Received','Waived'))
);
CREATE INDEX IF NOT EXISTS ix_onboarding_item_tenant ON academics.staff_onboarding_item (tenant_id, teacher_id);

-- Standard joining documents. Qualification proof is required only for teaching posts.
CREATE OR REPLACE FUNCTION academics.onboarding_default_items(p_teaching boolean)
RETURNS TABLE (item_key text, label text, is_required boolean) LANGUAGE sql IMMUTABLE AS $$
    SELECT * FROM (VALUES
        ('id_proof',      'Photo ID proof (Aadhaar / PAN / Passport)', true),
        ('address_proof', 'Address proof',                              true),
        ('photo',         'Passport-size photo',                        true),
        ('qualification', 'Qualification certificates',                 p_teaching),
        ('experience',    'Experience / relieving letter',              false),
        ('bank',          'Bank account details (for salary)',          true),
        ('appointment',   'Signed appointment letter',                  true),
        ('police',        'Police verification',                        false)
    ) v(item_key, label, is_required);
$$;

-- ---- username availability ---------------------------------------------------
-- Sign-in takes only a username, so it must be unique across all schools. Payload: {username}
CREATE OR REPLACE FUNCTION core.fn_username_available(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v text := trim(COALESCE(p_payload->>'username',''));
BEGIN
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'username', v,
        'valid', v ~ '^[A-Za-z0-9._@-]{3,60}$',
        'available', NOT EXISTS (SELECT 1 FROM core.app_user WHERE lower(username) = lower(v))));
END; $$;

-- ---- hire --------------------------------------------------------------------
-- Payload = TeacherVO fields (PascalCase, incl. PasswordHash/PasswordSalt when CreateLogin) plus:
--   MustChangePassword?, ExtraRoleIds[] (custom roles of this school), Salary{Basic,Hra,Transport,OtherAllowance,Pf,Tax,OtherDeduction,Note}?,
--   Documents[]{Key,Status}?, ActorUserId, ActorCanGrantAccess
CREATE OR REPLACE FUNCTION academics.fn_staff_onboard(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_actor bigint := NULLIF(p_payload->>'ActorUserId','')::bigint;
    v_login boolean := COALESCE((p_payload->>'CreateLogin')::boolean, false);
    v_username text := trim(COALESCE(p_payload->>'Username',''));
    v_roles integer[] := ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(p_payload->'ExtraRoleIds','[]'::jsonb))::integer);
    v_res jsonb; v_tid bigint; v_uid bigint; v_t academics.teacher; v_pos academics.staff_position;
    v_sal jsonb := p_payload->'Salary'; v_missing text; v_n int; v_name text; v_doc jsonb; v_status text;
BEGIN
    IF COALESCE((p_payload->>'TeacherId'),'') <> '' THEN
        RETURN jsonb_build_object('result_code',3,'message','Onboarding is for new staff only','data',NULL); END IF;
    IF cardinality(v_roles) > 0 AND NOT COALESCE((p_payload->>'ActorCanGrantAccess')::boolean, false) THEN
        RETURN jsonb_build_object('result_code',6,'message','You are not allowed to give extra access','data',NULL); END IF;
    IF cardinality(v_roles) > 0 AND NOT v_login THEN
        RETURN jsonb_build_object('result_code',3,'message','Extra access needs a login','data',NULL); END IF;
    IF v_login AND v_username !~ '^[A-Za-z0-9._@-]{3,60}$' THEN
        RETURN jsonb_build_object('result_code',3,'message','Username must be 3 to 60 letters, digits or . _ @ -','data',NULL); END IF;
    -- Extra access: custom roles of this school whose permissions the hiring admin holds.
    IF cardinality(v_roles) > 0 THEN
        SELECT count(*) INTO v_n FROM core.role WHERE role_id = ANY (v_roles) AND tenant_id = p_tenant_id;
        IF v_n <> cardinality(v_roles) THEN RETURN jsonb_build_object('result_code',3,'message','One of the chosen access roles cannot be used','data',NULL); END IF;
        SELECT string_agg(DISTINCT p.code, ', ') INTO v_missing
          FROM core.role_permission rp JOIN core.permission p ON p.permission_id = rp.permission_id
         WHERE rp.role_id = ANY (v_roles) AND p.code NOT LIKE 'platform.%' AND NOT (p.code = ANY (core._access_perms(v_actor)));
        IF v_missing IS NOT NULL THEN RETURN jsonb_build_object('result_code',6,'message','You cannot give access you do not have: ' || v_missing,'data',NULL); END IF;
    END IF;
    IF v_sal IS NOT NULL AND jsonb_typeof(v_sal) = 'object' AND COALESCE(NULLIF(v_sal->>'Basic','')::numeric, 0) <= 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Basic salary must be more than 0','data',NULL); END IF;

    v_res := academics.fn_teacher_save(p_tenant_id, p_payload);
    IF (v_res->>'result_code')::int <> 0 THEN RETURN v_res; END IF;
    v_tid := (v_res->'data'->>'teacher_id')::bigint;
    v_uid := NULLIF(v_res->'data'->>'user_id','')::bigint;
    SELECT * INTO v_t FROM academics.teacher WHERE teacher_id = v_tid;
    SELECT * INTO v_pos FROM academics.staff_position WHERE position_id = v_t.position_id;
    v_name := trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,''));

    UPDATE academics.teacher SET onboarding_status = 'InProgress', onboarding_completed_at = NULL WHERE teacher_id = v_tid;

    -- A custom salary replaces the post's default salary (the BL turns ApplyDefaultSalary off when one is sent).
    IF v_sal IS NOT NULL AND jsonb_typeof(v_sal) = 'object' THEN
        INSERT INTO academics.teacher_salary (tenant_id, teacher_id, effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction, note, created_by)
        VALUES (p_tenant_id, v_tid, COALESCE(v_t.joining_date, current_date), (v_sal->>'Basic')::numeric,
                COALESCE(NULLIF(v_sal->>'Hra','')::numeric,0), COALESCE(NULLIF(v_sal->>'Transport','')::numeric,0), COALESCE(NULLIF(v_sal->>'OtherAllowance','')::numeric,0),
                COALESCE(NULLIF(v_sal->>'Pf','')::numeric,0), COALESCE(NULLIF(v_sal->>'Tax','')::numeric,0), COALESCE(NULLIF(v_sal->>'OtherDeduction','')::numeric,0),
                COALESCE(NULLIF(left(v_sal->>'Note',300),''), 'Set at hiring'), v_actor);
    END IF;

    IF v_uid IS NOT NULL THEN
        IF COALESCE((p_payload->>'MustChangePassword')::boolean, false) THEN
            UPDATE core.app_user SET must_change_password = true WHERE user_id = v_uid; END IF;
        IF cardinality(v_roles) > 0 THEN
            INSERT INTO core.user_role (user_id, role_id) SELECT v_uid, x FROM unnest(v_roles) x ON CONFLICT DO NOTHING; END IF;
        PERFORM core.inbox_push_user(p_tenant_id, v_uid, 'Welcome', 'Welcome to ' || COALESCE((SELECT name FROM core.tenant WHERE tenant_id = p_tenant_id), 'the school'),
            'Your onboarding has started. Please complete your profile and hand over your joining documents.', '/my-profile');
    END IF;

    -- Joining checklist, with what has already been received at the desk.
    INSERT INTO academics.staff_onboarding_item (tenant_id, teacher_id, item_key, label, is_required)
    SELECT p_tenant_id, v_tid, d.item_key, d.label, d.is_required FROM academics.onboarding_default_items(COALESCE(v_pos.is_teaching, true)) d;
    IF jsonb_typeof(p_payload->'Documents') = 'array' THEN
        FOR v_doc IN SELECT * FROM jsonb_array_elements(p_payload->'Documents') LOOP
            v_status := v_doc->>'Status';
            IF v_status IN ('Received','Waived') THEN
                UPDATE academics.staff_onboarding_item SET status = v_status, received_on = CASE WHEN v_status = 'Received' THEN current_date END,
                       updated_by = v_actor, updated_at = now()
                 WHERE teacher_id = v_tid AND item_key = v_doc->>'Key';
            END IF;
        END LOOP;
    END IF;

    PERFORM core._access_audit(p_tenant_id, v_actor, 'staff.onboard', v_tid::text,
        jsonb_build_object('name', v_name, 'position', v_pos.name, 'login', v_uid IS NOT NULL, 'extra_roles', to_jsonb(v_roles)));
    RETURN jsonb_build_object('result_code',0,'message','Staff onboarded','data',jsonb_build_object(
        'teacher_id', v_tid, 'user_id', v_uid, 'employee_code', v_t.employee_code, 'name', v_name,
        'username', (SELECT username FROM core.app_user WHERE user_id = v_uid), 'position', v_pos.name,
        'phone', v_t.phone, 'joining_date', v_t.joining_date));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- ---- checklist ---------------------------------------------------------------
-- Payload: {teacher_id}
CREATE OR REPLACE FUNCTION academics.fn_staff_onboarding_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'teacher_id')::bigint; t academics.teacher; v_items jsonb;
BEGIN
    SELECT * INTO t FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Staff member not found','data',NULL); END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'item_key', i.item_key, 'label', i.label, 'is_required', i.is_required,
               'status', i.status, 'received_on', i.received_on, 'note', i.note) ORDER BY i.item_id), '[]'::jsonb) INTO v_items
      FROM academics.staff_onboarding_item i WHERE i.teacher_id = v_id AND i.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'teacher_id', t.teacher_id, 'employee_code', t.employee_code, 'name', trim(t.first_name || ' ' || COALESCE(t.last_name,'')),
        'phone', t.phone, 'joining_date', t.joining_date, 'onboarding_status', t.onboarding_status, 'onboarding_completed_at', t.onboarding_completed_at,
        'position', (SELECT name FROM academics.staff_position WHERE position_id = t.position_id),
        'has_login', t.user_id IS NOT NULL,
        'username', (SELECT username FROM core.app_user WHERE user_id = t.user_id),
        'must_change_password', COALESCE((SELECT must_change_password FROM core.app_user WHERE user_id = t.user_id), false),
        'last_login_at', (SELECT last_login_at FROM core.app_user WHERE user_id = t.user_id),
        'items', v_items));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {status?: 'InProgress'|'Complete', search?}
CREATE OR REPLACE FUNCTION academics.fn_staff_onboarding_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_status text := NULLIF(p_payload->>'status',''); v_s text := NULLIF(trim(COALESCE(p_payload->>'search','')),''); v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(q.x ORDER BY q.sort_key DESC), '[]'::jsonb) INTO v_items FROM (
        SELECT jsonb_build_object(
                   'teacher_id', t.teacher_id, 'employee_code', t.employee_code, 'name', trim(t.first_name || ' ' || COALESCE(t.last_name,'')),
                   'position', sp.name, 'phone', t.phone, 'joining_date', t.joining_date, 'status', t.status,
                   'onboarding_status', t.onboarding_status, 'onboarding_completed_at', t.onboarding_completed_at,
                   'has_login', t.user_id IS NOT NULL, 'must_change_password', COALESCE(u.must_change_password, false),
                   'total_items', (SELECT count(*) FROM academics.staff_onboarding_item i WHERE i.teacher_id = t.teacher_id),
                   'done_items', (SELECT count(*) FROM academics.staff_onboarding_item i WHERE i.teacher_id = t.teacher_id AND i.status <> 'Pending'),
                   'pending_required', (SELECT count(*) FROM academics.staff_onboarding_item i WHERE i.teacher_id = t.teacher_id AND i.is_required AND i.status = 'Pending')) AS x,
               t.created_at AS sort_key
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
          LEFT JOIN core.app_user u ON u.user_id = t.user_id
         WHERE t.tenant_id = p_tenant_id
           AND EXISTS (SELECT 1 FROM academics.staff_onboarding_item i WHERE i.teacher_id = t.teacher_id)
           AND (v_status IS NULL OR t.onboarding_status = v_status)
           AND (v_s IS NULL OR t.first_name ILIKE '%' || v_s || '%' OR t.last_name ILIKE '%' || v_s || '%' OR t.employee_code ILIKE '%' || v_s || '%')
         ORDER BY t.created_at DESC LIMIT 300) q;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {teacher_id, item_id, status: Pending|Received|Waived, note?, actor_user_id}
CREATE OR REPLACE FUNCTION academics.fn_staff_onboarding_item_set(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_status text := p_payload->>'status'; v_n int;
BEGIN
    IF v_status NOT IN ('Pending','Received','Waived') THEN RETURN jsonb_build_object('result_code',3,'message','Unknown status','data',NULL); END IF;
    UPDATE academics.staff_onboarding_item SET status = v_status,
           received_on = CASE WHEN v_status = 'Received' THEN COALESCE(received_on, current_date) ELSE NULL END,
           note = CASE WHEN p_payload ? 'note' THEN NULLIF(left(trim(p_payload->>'note'),300),'') ELSE note END,
           updated_by = NULLIF(p_payload->>'actor_user_id','')::bigint, updated_at = now()
     WHERE item_id = (p_payload->>'item_id')::bigint AND teacher_id = (p_payload->>'teacher_id')::bigint AND tenant_id = p_tenant_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN RETURN jsonb_build_object('result_code',4,'message','Checklist item not found','data',NULL); END IF;
    -- A completed onboarding reopens when a required item goes back to pending.
    IF v_status = 'Pending' THEN
        UPDATE academics.teacher SET onboarding_status = 'InProgress', onboarding_completed_at = NULL
         WHERE teacher_id = (p_payload->>'teacher_id')::bigint AND tenant_id = p_tenant_id AND onboarding_status = 'Complete'
           AND EXISTS (SELECT 1 FROM academics.staff_onboarding_item WHERE item_id = (p_payload->>'item_id')::bigint AND is_required);
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {teacher_id, label, required?, actor_user_id}
CREATE OR REPLACE FUNCTION academics.fn_staff_onboarding_item_add(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_label text := trim(COALESCE(p_payload->>'label','')); v_id bigint := (p_payload->>'teacher_id')::bigint;
BEGIN
    IF length(v_label) < 2 OR length(v_label) > 150 THEN RETURN jsonb_build_object('result_code',3,'message','Enter a name for the item (2 to 150 characters)','data',NULL); END IF;
    IF NOT EXISTS (SELECT 1 FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',4,'message','Staff member not found','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM academics.staff_onboarding_item WHERE teacher_id = v_id AND lower(label) = lower(v_label)) THEN
        RETURN jsonb_build_object('result_code',7,'message','This item is already on the checklist','data',NULL); END IF;
    INSERT INTO academics.staff_onboarding_item (tenant_id, teacher_id, item_key, label, is_required, updated_by)
    VALUES (p_tenant_id, v_id, 'custom:' || left(md5(clock_timestamp()::text || random()::text), 10), v_label,
            COALESCE((p_payload->>'required')::boolean, false), NULLIF(p_payload->>'actor_user_id','')::bigint);
    RETURN jsonb_build_object('result_code',0,'message','Item added','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {teacher_id, force?, actor_user_id}. Without force, every required item must be Received or Waived.
CREATE OR REPLACE FUNCTION academics.fn_staff_onboarding_complete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'teacher_id')::bigint; v_force boolean := COALESCE((p_payload->>'force')::boolean, false);
        v_pending text; t academics.teacher; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO t FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Staff member not found','data',NULL); END IF;
    IF t.onboarding_status = 'Complete' THEN RETURN jsonb_build_object('result_code',0,'message','Already complete','data',NULL); END IF;
    SELECT string_agg(label, ', ' ORDER BY item_id) INTO v_pending
      FROM academics.staff_onboarding_item WHERE teacher_id = v_id AND is_required AND status = 'Pending';
    IF v_pending IS NOT NULL AND NOT v_force THEN
        RETURN jsonb_build_object('result_code',3,'message','Still pending: ' || v_pending,'data',NULL); END IF;
    UPDATE academics.teacher SET onboarding_status = 'Complete', onboarding_completed_at = now() WHERE teacher_id = v_id;
    IF t.user_id IS NOT NULL THEN
        PERFORM core.inbox_push_user(p_tenant_id, t.user_id, 'Welcome', 'Your onboarding is complete', 'Thank you. All your joining formalities are done.', '/my-profile');
    END IF;
    PERFORM core._access_audit(p_tenant_id, v_actor, 'staff.onboarding_complete', v_id::text, jsonb_build_object('forced', v_force AND v_pending IS NOT NULL, 'pending', v_pending));
    RETURN jsonb_build_object('result_code',0,'message','Onboarding complete','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- ---- password change ---------------------------------------------------------
-- Payload: {user_id, password_hash, password_salt}. Clears the "must change" flag.
CREATE OR REPLACE FUNCTION core.fn_user_set_password(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE core.app_user SET password_hash = p_payload->>'password_hash', password_salt = p_payload->>'password_salt',
           must_change_password = false, failed_attempts = 0, locked_until = NULL, updated_at = now()
     WHERE user_id = (p_payload->>'user_id')::bigint AND tenant_id IS NOT DISTINCT FROM NULLIF(p_tenant_id, 0);
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','User not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Password changed','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;
