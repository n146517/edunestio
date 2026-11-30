-- =============================================================================
-- EduNestIO :: Module — Staff positions (37_staff_positions.sql)
-- Every school defines its OWN posts (Teacher, Accountant, HR, Guard, ...) and
-- for each post: access role, work week, shift/late rule, self-attendance,
-- paid leave quota per type and default salary. Staff (teaching or not) are rows
-- in academics.teacher with a position_id, so attendance, leave and payroll
-- (module 36) work for everyone. A staff login gets the access of their post.
-- Replaces several module 36 functions to make them position-aware.
-- Idempotent. Apply after modules 34 and 36.
-- =============================================================================

-- ---- Role for staff with no special access (guard, peon, driver, ...) -------
INSERT INTO core.role (name, description, is_system) VALUES ('Staff', 'General staff: self-service only', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Staff','Accountant','HRPayrollManager','Receptionist','Librarian','TransportManager','AdmissionOfficer','Principal')
   AND p.code = 'teacher.self'
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Staff','Librarian','TransportManager','AdmissionOfficer','HRPayrollManager') AND p.code = 'communication.view'
ON CONFLICT DO NOTHING;

-- ---- Positions --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academics.staff_position (
    position_id        bigserial    PRIMARY KEY,
    tenant_id          integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    name               varchar(100) NOT NULL,
    category           varchar(20)  NOT NULL DEFAULT 'Support',   -- Teaching|Administrative|Support
    is_teaching        boolean      NOT NULL DEFAULT false,
    role_name          varchar(40)  NOT NULL DEFAULT 'Staff',
    description        varchar(300) NULL,
    work_days_per_week smallint     NOT NULL DEFAULT 6 CHECK (work_days_per_week IN (5,6)),
    shift_start        time         NULL,
    grace_minutes      smallint     NOT NULL DEFAULT 15 CHECK (grace_minutes BETWEEN 0 AND 180),
    self_attendance    boolean      NOT NULL DEFAULT true,
    casual_leave       smallint     NULL CHECK (casual_leave IS NULL OR casual_leave BETWEEN 0 AND 365),  -- NULL = unlimited
    sick_leave         smallint     NULL CHECK (sick_leave   IS NULL OR sick_leave   BETWEEN 0 AND 365),
    earned_leave       smallint     NULL CHECK (earned_leave IS NULL OR earned_leave BETWEEN 0 AND 365),
    basic              numeric(12,2) NULL CHECK (basic IS NULL OR basic > 0),
    hra                numeric(12,2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
    transport          numeric(12,2) NOT NULL DEFAULT 0 CHECK (transport >= 0),
    other_allowance    numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_allowance >= 0),
    pf                 numeric(12,2) NOT NULL DEFAULT 0 CHECK (pf >= 0),
    tax                numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
    other_deduction    numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_deduction >= 0),
    is_active          boolean      NOT NULL DEFAULT true,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    updated_at         timestamptz  NULL,
    CONSTRAINT ck_position_category CHECK (category IN ('Teaching','Administrative','Support'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_position_name ON academics.staff_position (tenant_id, lower(name));

ALTER TABLE academics.teacher ADD COLUMN IF NOT EXISTS position_id bigint NULL REFERENCES academics.staff_position(position_id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS ix_teacher_position ON academics.teacher (tenant_id, position_id);

-- Every existing school gets a "Teacher" post; existing staff are attached to it.
INSERT INTO academics.staff_position (tenant_id, name, category, is_teaching, role_name, casual_leave, sick_leave, earned_leave)
SELECT t.tenant_id, 'Teacher', 'Teaching', true, 'Teacher', 12, 10, NULL FROM core.tenant t
ON CONFLICT (tenant_id, lower(name)) DO NOTHING;
UPDATE academics.teacher te SET position_id = sp.position_id
  FROM academics.staff_position sp WHERE sp.tenant_id = te.tenant_id AND lower(sp.name) = 'teacher' AND te.position_id IS NULL;

-- =============================================================================
-- Helpers
-- =============================================================================
CREATE OR REPLACE FUNCTION academics.is_off_day(p_date date, p_dpw integer)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT extract(isodow FROM p_date) >= CASE WHEN p_dpw <= 5 THEN 6 ELSE 7 END;
$$;

CREATE OR REPLACE FUNCTION academics.working_days(p_from date, p_to date, p_dpw integer)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT count(*)::int FROM generate_series(p_from, p_to, interval '1 day') d
     WHERE extract(isodow FROM d) < CASE WHEN p_dpw <= 5 THEN 6 ELSE 7 END;
$$;

-- work days per week for a staff member (default 6)
CREATE OR REPLACE FUNCTION academics.staff_dpw(p_teacher bigint)
RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT sp.work_days_per_week FROM academics.teacher t JOIN academics.staff_position sp ON sp.position_id = t.position_id
                      WHERE t.teacher_id = p_teacher), 6)::int;
$$;

-- Give a staff login the system role of their post.
CREATE OR REPLACE FUNCTION academics.sync_staff_roles(p_teacher bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE t academics.teacher; p academics.staff_position; v_role text;
BEGIN
    SELECT * INTO t FROM academics.teacher WHERE teacher_id = p_teacher;
    IF t.user_id IS NULL THEN RETURN; END IF;
    SELECT * INTO p FROM academics.staff_position WHERE position_id = t.position_id;
    v_role := CASE WHEN p.position_id IS NULL OR p.is_teaching
                   THEN (CASE WHEN t.class_teacher_class_id IS NULL THEN 'Teacher' ELSE 'ClassTeacher' END)
                   ELSE p.role_name END;
    DELETE FROM core.user_role ur USING core.role r
     WHERE ur.role_id = r.role_id AND ur.user_id = t.user_id::int
       AND r.name IN ('Teacher','ClassTeacher','Accountant','HRPayrollManager','Receptionist','Librarian','TransportManager','AdmissionOfficer','Principal','Staff');
    INSERT INTO core.user_role (user_id, role_id) SELECT t.user_id::int, role_id FROM core.role WHERE name = v_role ON CONFLICT DO NOTHING;
END; $$;

-- Paid leave balance of a staff member for a year.
CREATE OR REPLACE FUNCTION academics.leave_balance(p_teacher bigint, p_year integer)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE p academics.staff_position; v jsonb := '{}'::jsonb; k text; q int; u numeric; pend numeric;
BEGIN
    SELECT sp.* INTO p FROM academics.teacher t JOIN academics.staff_position sp ON sp.position_id = t.position_id WHERE t.teacher_id = p_teacher;
    FOREACH k IN ARRAY ARRAY['Casual','Sick','Earned','Unpaid','Other'] LOOP
        q := CASE k WHEN 'Casual' THEN p.casual_leave WHEN 'Sick' THEN p.sick_leave WHEN 'Earned' THEN p.earned_leave ELSE NULL END;
        SELECT COALESCE(sum(days) FILTER (WHERE status = 'Approved'),0), COALESCE(sum(days) FILTER (WHERE status = 'Pending'),0)
          INTO u, pend FROM academics.teacher_leave WHERE teacher_id = p_teacher AND leave_type = k AND extract(year FROM from_date) = p_year;
        v := v || jsonb_build_object(k, jsonb_build_object('quota', q, 'used', u, 'pending', pend,
                  'remaining', CASE WHEN q IS NULL THEN NULL ELSE GREATEST(q - u - pend, 0) END));
    END LOOP;
    RETURN v;
END; $$;

-- =============================================================================
-- Positions CRUD
-- =============================================================================
-- Roles an admin may attach to a post, with their permission codes (for the UI).
CREATE OR REPLACE FUNCTION academics.fn_position_roles(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('role', r.name, 'permissions', COALESCE((
              SELECT jsonb_agg(p.code ORDER BY p.code) FROM core.role_permission rp JOIN core.permission p ON p.permission_id = rp.permission_id
               WHERE rp.role_id = r.role_id), '[]'::jsonb)) ORDER BY r.name),'[]'::jsonb) INTO v
      FROM core.role r WHERE r.name IN ('Staff','Accountant','HRPayrollManager','Receptionist','Librarian','TransportManager','AdmissionOfficer','Principal');
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Payload (PascalCase): PositionId?, Name, Category, IsTeaching, RoleName, Description?, WorkDaysPerWeek, ShiftStart?, GraceMinutes,
--   SelfAttendance, CasualLeave?, SickLeave?, EarnedLeave?, Basic?, Hra?, Transport?, OtherAllowance?, Pf?, Tax?, OtherDeduction?, IsActive
CREATE OR REPLACE FUNCTION academics.fn_position_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'PositionId','')::bigint; v_name text := trim(COALESCE(p_payload->>'Name',''));
        v_cat text := COALESCE(NULLIF(p_payload->>'Category',''),'Support'); v_teach boolean := COALESCE((p_payload->>'IsTeaching')::boolean,false);
        v_role text := COALESCE(NULLIF(p_payload->>'RoleName',''),'Staff'); v_dpw int := COALESCE(NULLIF(p_payload->>'WorkDaysPerWeek','')::int,6);
        v_grace int := COALESCE(NULLIF(p_payload->>'GraceMinutes','')::int,15);
        v_cl int := NULLIF(p_payload->>'CasualLeave','')::int; v_sl int := NULLIF(p_payload->>'SickLeave','')::int; v_el int := NULLIF(p_payload->>'EarnedLeave','')::int;
        v_basic numeric := NULLIF(p_payload->>'Basic','')::numeric; v_hra numeric := COALESCE(NULLIF(p_payload->>'Hra','')::numeric,0);
        v_tr numeric := COALESCE(NULLIF(p_payload->>'Transport','')::numeric,0); v_oa numeric := COALESCE(NULLIF(p_payload->>'OtherAllowance','')::numeric,0);
        v_pf numeric := COALESCE(NULLIF(p_payload->>'Pf','')::numeric,0); v_tax numeric := COALESCE(NULLIF(p_payload->>'Tax','')::numeric,0);
        v_od numeric := COALESCE(NULLIF(p_payload->>'OtherDeduction','')::numeric,0); v_old academics.staff_position; v_t bigint;
BEGIN
    IF v_name = '' THEN RETURN jsonb_build_object('result_code',3,'message','Position name is required','data',NULL); END IF;
    IF length(v_name) > 100 THEN RETURN jsonb_build_object('result_code',3,'message','Name is too long (max 100)','data',NULL); END IF;
    IF v_cat NOT IN ('Teaching','Administrative','Support') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid category','data',NULL); END IF;
    IF v_teach THEN v_role := 'Teacher'; v_cat := 'Teaching';
    ELSIF v_role NOT IN ('Staff','Accountant','HRPayrollManager','Receptionist','Librarian','TransportManager','AdmissionOfficer','Principal') THEN
        RETURN jsonb_build_object('result_code',3,'message','Choose an access level for this position','data',NULL);
    END IF;
    IF v_dpw NOT IN (5,6) THEN RETURN jsonb_build_object('result_code',3,'message','Work week must be 5 or 6 days','data',NULL); END IF;
    IF v_grace < 0 OR v_grace > 180 THEN RETURN jsonb_build_object('result_code',3,'message','Grace period must be 0 to 180 minutes','data',NULL); END IF;
    IF (v_cl IS NOT NULL AND (v_cl < 0 OR v_cl > 365)) OR (v_sl IS NOT NULL AND (v_sl < 0 OR v_sl > 365)) OR (v_el IS NOT NULL AND (v_el < 0 OR v_el > 365)) THEN
        RETURN jsonb_build_object('result_code',3,'message','Leave days must be between 0 and 365','data',NULL);
    END IF;
    IF v_basic IS NOT NULL THEN
        IF v_basic <= 0 THEN RETURN jsonb_build_object('result_code',3,'message','Basic salary must be greater than 0','data',NULL); END IF;
        IF LEAST(v_hra, v_tr, v_oa, v_pf, v_tax, v_od) < 0 THEN RETURN jsonb_build_object('result_code',3,'message','Amounts cannot be negative','data',NULL); END IF;
        IF v_pf + v_tax + v_od > v_basic + v_hra + v_tr + v_oa THEN RETURN jsonb_build_object('result_code',3,'message','Deductions cannot be more than the gross salary','data',NULL); END IF;
    ELSE v_hra := 0; v_tr := 0; v_oa := 0; v_pf := 0; v_tax := 0; v_od := 0;
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO academics.staff_position (tenant_id, name, category, is_teaching, role_name, description, work_days_per_week, shift_start, grace_minutes,
               self_attendance, casual_leave, sick_leave, earned_leave, basic, hra, transport, other_allowance, pf, tax, other_deduction, is_active)
        VALUES (p_tenant_id, v_name, v_cat, v_teach, v_role, NULLIF(p_payload->>'Description',''), v_dpw, NULLIF(p_payload->>'ShiftStart','')::time, v_grace,
               COALESCE((p_payload->>'SelfAttendance')::boolean,true), v_cl, v_sl, v_el, v_basic, v_hra, v_tr, v_oa, v_pf, v_tax, v_od, COALESCE((p_payload->>'IsActive')::boolean,true))
        RETURNING position_id INTO v_id;
    ELSE
        SELECT * INTO v_old FROM academics.staff_position WHERE position_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Position not found','data',NULL); END IF;
        IF v_old.is_teaching <> v_teach AND EXISTS (SELECT 1 FROM academics.teacher WHERE position_id = v_id) THEN
            RETURN jsonb_build_object('result_code',3,'message','Staff are already assigned to this position, so it cannot change between teaching and non-teaching. Create a new position instead.','data',NULL);
        END IF;
        IF NOT COALESCE((p_payload->>'IsActive')::boolean,true) AND v_old.is_active AND EXISTS (SELECT 1 FROM academics.teacher WHERE position_id = v_id AND status IN ('Active','OnLeave')) THEN
            RETURN jsonb_build_object('result_code',3,'message','Active staff hold this position. Move them to another position before deactivating it.','data',NULL);
        END IF;
        UPDATE academics.staff_position SET name = v_name, category = v_cat, is_teaching = v_teach, role_name = v_role, description = NULLIF(p_payload->>'Description',''),
               work_days_per_week = v_dpw, shift_start = NULLIF(p_payload->>'ShiftStart','')::time, grace_minutes = v_grace,
               self_attendance = COALESCE((p_payload->>'SelfAttendance')::boolean,true), casual_leave = v_cl, sick_leave = v_sl, earned_leave = v_el,
               basic = v_basic, hra = v_hra, transport = v_tr, other_allowance = v_oa, pf = v_pf, tax = v_tax, other_deduction = v_od,
               is_active = COALESCE((p_payload->>'IsActive')::boolean,true), updated_at = now()
         WHERE position_id = v_id;
        IF v_old.role_name <> v_role THEN
            FOR v_t IN SELECT teacher_id FROM academics.teacher WHERE position_id = v_id AND user_id IS NOT NULL LOOP PERFORM academics.sync_staff_roles(v_t); END LOOP;
        END IF;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Position saved','data',jsonb_build_object('position_id',v_id));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','A position with this name already exists','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {active_only?}
CREATE OR REPLACE FUNCTION academics.fn_position_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb; v_active boolean := COALESCE((p_payload->>'active_only')::boolean,false); v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.is_teaching DESC, x.name),'[]'::jsonb) INTO v FROM (
        SELECT sp.position_id, sp.name, sp.category, sp.is_teaching, sp.role_name, sp.description, sp.work_days_per_week, sp.shift_start::text AS shift_start,
               sp.grace_minutes, sp.self_attendance, sp.casual_leave, sp.sick_leave, sp.earned_leave, sp.basic, sp.hra, sp.transport, sp.other_allowance,
               sp.pf, sp.tax, sp.other_deduction, sp.is_active,
               CASE WHEN sp.basic IS NULL THEN NULL ELSE sp.basic + sp.hra + sp.transport + sp.other_allowance END AS gross,
               CASE WHEN sp.basic IS NULL THEN NULL ELSE sp.basic + sp.hra + sp.transport + sp.other_allowance - sp.pf - sp.tax - sp.other_deduction END AS net,
               (SELECT count(*) FROM academics.teacher t WHERE t.position_id = sp.position_id AND t.status IN ('Active','OnLeave')) AS staff_count,
               (SELECT count(*) FROM academics.teacher t WHERE t.position_id = sp.position_id) AS total_count
          FROM academics.staff_position sp WHERE sp.tenant_id = p_tenant_id AND (NOT v_active OR sp.is_active)) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v,'currency_code',v_cur));
END; $$;

-- Payload: {position_id}
CREATE OR REPLACE FUNCTION academics.fn_position_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'position_id')::bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM academics.staff_position WHERE position_id = v_id AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',4,'message','Position not found','data',NULL);
    END IF;
    IF EXISTS (SELECT 1 FROM academics.teacher WHERE position_id = v_id) THEN
        RETURN jsonb_build_object('result_code',3,'message','Staff belong to this position. Move or remove them first, or deactivate the position.','data',NULL);
    END IF;
    DELETE FROM academics.staff_position WHERE position_id = v_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',NULL);
END; $$;

-- Give every active staff member of a post the post's default salary. Payload: {PositionId, EffectiveFrom?, ActorUserId?}
CREATE OR REPLACE FUNCTION academics.fn_position_apply_salary(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p academics.staff_position; v_from date := COALESCE(NULLIF(p_payload->>'EffectiveFrom','')::date, current_date); t record; v_n int := 0;
BEGIN
    SELECT * INTO p FROM academics.staff_position WHERE position_id = (p_payload->>'PositionId')::bigint AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Position not found','data',NULL); END IF;
    IF p.basic IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Set a default salary for this position first','data',NULL); END IF;
    FOR t IN SELECT teacher_id, user_id FROM academics.teacher WHERE position_id = p.position_id AND status IN ('Active','OnLeave') LOOP
        INSERT INTO academics.teacher_salary (tenant_id, teacher_id, effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction, note, created_by)
        VALUES (p_tenant_id, t.teacher_id, v_from, p.basic, p.hra, p.transport, p.other_allowance, p.pf, p.tax, p.other_deduction, 'Position salary: ' || p.name,
                NULLIF(p_payload->>'ActorUserId','')::bigint)
        ON CONFLICT (teacher_id, effective_from) DO UPDATE SET basic = EXCLUDED.basic, hra = EXCLUDED.hra, transport = EXCLUDED.transport,
            other_allowance = EXCLUDED.other_allowance, pf = EXCLUDED.pf, tax = EXCLUDED.tax, other_deduction = EXCLUDED.other_deduction, note = EXCLUDED.note;
        PERFORM core.inbox_push_user(p_tenant_id, t.user_id, 'Salary', 'Your salary structure was updated', 'Effective from ' || to_char(v_from,'DD Mon YYYY'), '/my-salary');
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Salary applied','data',jsonb_build_object('updated',v_n));
END; $$;

-- =============================================================================
-- Staff (teacher table) functions, now position-aware
-- =============================================================================
-- Payload adds: PositionId (required), ApplyDefaultSalary?
CREATE OR REPLACE FUNCTION academics.fn_teacher_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'TeacherId','')::bigint;
        v_first text := trim(COALESCE(p_payload->>'FirstName',''));
        v_last text := NULLIF(trim(COALESCE(p_payload->>'LastName','')),'');
        v_phone text := regexp_replace(COALESCE(p_payload->>'Phone',''), '[^0-9+]', '', 'g');
        v_email text := NULLIF(trim(COALESCE(p_payload->>'Email','')),'');
        v_pos bigint := NULLIF(p_payload->>'PositionId','')::bigint;
        v_ct_class bigint := NULLIF(p_payload->>'ClassTeacherClassId','')::bigint;
        v_ct_section bigint := NULLIF(p_payload->>'ClassTeacherSectionId','')::bigint;
        v_create_login boolean := COALESCE((p_payload->>'CreateLogin')::boolean,false);
        v_username text := NULLIF(trim(COALESCE(p_payload->>'Username','')),'');
        v_uid bigint; v_code text; v_t academics.teacher; v_subj jsonb; v_fullname text; v_p academics.staff_position; v_join date;
BEGIN
    IF v_first = '' THEN RETURN jsonb_build_object('result_code',3,'message','First name is required','data',NULL); END IF;
    IF length(regexp_replace(v_phone,'[^0-9]','','g')) < 7 OR length(regexp_replace(v_phone,'[^0-9]','','g')) > 15 THEN
        RETURN jsonb_build_object('result_code',3,'message','Enter a valid phone number (7-15 digits)','data',NULL);
    END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN jsonb_build_object('result_code',3,'message','Enter a valid email address','data',NULL);
    END IF;
    IF NULLIF(p_payload->>'DateOfBirth','') IS NOT NULL AND (p_payload->>'DateOfBirth')::date > current_date - interval '16 years' THEN
        RETURN jsonb_build_object('result_code',3,'message','Staff member must be at least 16 years old','data',NULL);
    END IF;
    IF v_pos IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Choose a position','data',NULL); END IF;
    SELECT * INTO v_p FROM academics.staff_position WHERE position_id = v_pos AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',8,'message','Invalid position for this school','data',NULL); END IF;
    IF NOT v_p.is_active AND (v_id IS NULL OR NOT EXISTS (SELECT 1 FROM academics.teacher WHERE teacher_id = v_id AND position_id = v_pos)) THEN
        RETURN jsonb_build_object('result_code',3,'message','This position is inactive','data',NULL);
    END IF;
    IF NOT v_p.is_teaching THEN v_ct_class := NULL; v_ct_section := NULL; END IF;

    IF v_ct_section IS NOT NULL AND v_ct_class IS NULL THEN
        RETURN jsonb_build_object('result_code',3,'message','Select a class for the class-teacher section','data',NULL);
    END IF;
    IF v_ct_class IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM academics.school_class WHERE class_id = v_ct_class AND tenant_id = p_tenant_id) THEN
            RETURN jsonb_build_object('result_code',8,'message','Invalid class for tenant','data',NULL);
        END IF;
        IF v_ct_section IS NOT NULL AND NOT EXISTS (SELECT 1 FROM academics.class_section WHERE section_id = v_ct_section AND class_id = v_ct_class AND tenant_id = p_tenant_id) THEN
            RETURN jsonb_build_object('result_code',3,'message','The section does not belong to the selected class','data',NULL);
        END IF;
        IF EXISTS (SELECT 1 FROM academics.teacher t WHERE t.tenant_id = p_tenant_id AND t.class_teacher_class_id = v_ct_class
                      AND t.class_teacher_section_id IS NOT DISTINCT FROM v_ct_section AND t.status IN ('Active','OnLeave')
                      AND t.teacher_id IS DISTINCT FROM v_id) THEN
            RETURN jsonb_build_object('result_code',7,'message','That class/section already has a class teacher','data',NULL);
        END IF;
    END IF;
    IF v_p.is_teaching AND jsonb_typeof(p_payload->'Subjects') = 'array' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_payload->'Subjects') e
         WHERE NOT EXISTS (SELECT 1 FROM academics.subject s WHERE s.subject_id = NULLIF(e->>'SubjectId','')::bigint AND s.tenant_id = p_tenant_id)
            OR (NULLIF(e->>'ClassId','') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM academics.school_class c WHERE c.class_id = NULLIF(e->>'ClassId','')::bigint AND c.tenant_id = p_tenant_id))) THEN
        RETURN jsonb_build_object('result_code',8,'message','Invalid subject or class for tenant','data',NULL);
    END IF;

    v_fullname := trim(v_first || ' ' || COALESCE(v_last,''));
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_t FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Staff member not found','data',NULL); END IF;
        v_uid := v_t.user_id;
    END IF;

    IF v_create_login AND v_uid IS NULL THEN
        IF v_username IS NULL OR length(v_username) < 3 THEN
            RETURN jsonb_build_object('result_code',3,'message','Username (min 3 characters) is required to create a login','data',NULL);
        END IF;
        IF COALESCE(p_payload->>'PasswordHash','') = '' OR COALESCE(p_payload->>'PasswordSalt','') = '' THEN
            RETURN jsonb_build_object('result_code',3,'message','Password is required to create a login','data',NULL);
        END IF;
        IF EXISTS (SELECT 1 FROM core.app_user WHERE tenant_id = p_tenant_id AND lower(username) = lower(v_username)) THEN
            RETURN jsonb_build_object('result_code',7,'message','That username is already taken','data',NULL);
        END IF;
        INSERT INTO core.app_user (tenant_id, username, email, full_name, password_hash, password_salt, is_active, created_by)
        VALUES (p_tenant_id, v_username, v_email, v_fullname, p_payload->>'PasswordHash', p_payload->>'PasswordSalt', true, NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING user_id INTO v_uid;
    END IF;

    v_join := NULLIF(p_payload->>'JoiningDate','')::date;
    IF v_id IS NULL THEN
        INSERT INTO core.number_sequence (tenant_id, seq_key, prefix, next_value, padding)
        VALUES (p_tenant_id, 'employee_code', 'TCH-', 1, 4) ON CONFLICT (tenant_id, seq_key) DO NOTHING;
        v_code := core.fn_next_document_number(p_tenant_id, '{"seq_key":"employee_code"}')->'data'->>'number';
        INSERT INTO academics.teacher (tenant_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, phone, email,
                qualification, specialization, experience_years, designation, joining_date, address, emergency_contact,
                class_teacher_class_id, class_teacher_section_id, position_id, created_by)
        VALUES (p_tenant_id, v_uid, v_code, v_first, v_last, NULLIF(p_payload->>'Gender',''), NULLIF(p_payload->>'DateOfBirth','')::date,
                v_phone, v_email, NULLIF(p_payload->>'Qualification',''), NULLIF(p_payload->>'Specialization',''),
                NULLIF(p_payload->>'ExperienceYears','')::numeric, COALESCE(NULLIF(p_payload->>'Designation',''), v_p.name),
                v_join, NULLIF(p_payload->>'Address',''), NULLIF(p_payload->>'EmergencyContact',''),
                v_ct_class, v_ct_section, v_pos, NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING teacher_id INTO v_id;
        IF COALESCE((p_payload->>'ApplyDefaultSalary')::boolean,false) AND v_p.basic IS NOT NULL THEN
            INSERT INTO academics.teacher_salary (tenant_id, teacher_id, effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction, note, created_by)
            VALUES (p_tenant_id, v_id, COALESCE(v_join, current_date), v_p.basic, v_p.hra, v_p.transport, v_p.other_allowance, v_p.pf, v_p.tax, v_p.other_deduction,
                    'Position salary: ' || v_p.name, NULLIF(p_payload->>'ActorUserId','')::bigint);
        END IF;
    ELSE
        UPDATE academics.teacher SET user_id = v_uid, first_name = v_first, last_name = v_last, gender = NULLIF(p_payload->>'Gender',''),
               date_of_birth = NULLIF(p_payload->>'DateOfBirth','')::date, phone = v_phone, email = v_email,
               qualification = NULLIF(p_payload->>'Qualification',''), specialization = NULLIF(p_payload->>'Specialization',''),
               experience_years = NULLIF(p_payload->>'ExperienceYears','')::numeric,
               designation = COALESCE(NULLIF(p_payload->>'Designation',''), v_p.name),
               joining_date = v_join, address = NULLIF(p_payload->>'Address',''),
               emergency_contact = NULLIF(p_payload->>'EmergencyContact',''),
               class_teacher_class_id = v_ct_class, class_teacher_section_id = v_ct_section, position_id = v_pos, updated_at = now()
         WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
        IF v_uid IS NOT NULL THEN
            UPDATE core.app_user SET full_name = v_fullname, email = COALESCE(v_email, email), updated_at = now() WHERE user_id = v_uid;
        END IF;
        IF v_t.position_id IS DISTINCT FROM v_pos THEN
            PERFORM core.inbox_push_user(p_tenant_id, v_uid, 'Position', 'Your position changed to ' || v_p.name, 'Your menu and leave policy now follow this position.', '/my-profile');
        END IF;
    END IF;

    PERFORM academics.sync_staff_roles(v_id);

    IF v_p.is_teaching THEN
        IF jsonb_typeof(p_payload->'Subjects') = 'array' THEN
            DELETE FROM academics.teacher_subject WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
            FOR v_subj IN SELECT * FROM jsonb_array_elements(p_payload->'Subjects') LOOP
                INSERT INTO academics.teacher_subject (tenant_id, teacher_id, subject_id, class_id)
                VALUES (p_tenant_id, v_id, (v_subj->>'SubjectId')::bigint, NULLIF(v_subj->>'ClassId','')::bigint) ON CONFLICT DO NOTHING;
            END LOOP;
        END IF;
    ELSE
        DELETE FROM academics.teacher_subject WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    END IF;

    RETURN jsonb_build_object('result_code',0,'message','Saved','data',jsonb_build_object('teacher_id',v_id,'user_id',v_uid));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','Duplicate staff member or username','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {search?, status?, subject_id?, position_id?, page?, page_size?}
CREATE OR REPLACE FUNCTION academics.fn_teacher_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_status text := NULLIF(p_payload->>'status','');
        v_subject bigint := NULLIF(p_payload->>'subject_id','')::bigint; v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint;
        v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
        v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,12),1),100);
        v_total bigint; v_items jsonb; v_sum jsonb;
BEGIN
    SELECT count(*) INTO v_total FROM academics.teacher t
     WHERE t.tenant_id = p_tenant_id AND (v_status IS NULL OR t.status = v_status) AND (v_pos IS NULL OR t.position_id = v_pos)
       AND (v_subject IS NULL OR EXISTS (SELECT 1 FROM academics.teacher_subject ts WHERE ts.teacher_id = t.teacher_id AND ts.subject_id = v_subject))
       AND (v_search = '' OR lower(t.first_name||' '||COALESCE(t.last_name,'')) LIKE '%'||v_search||'%'
            OR lower(t.employee_code) LIKE '%'||v_search||'%' OR t.phone LIKE '%'||v_search||'%' OR lower(COALESCE(t.email,'')) LIKE '%'||v_search||'%');

    SELECT COALESCE(jsonb_agg(row_to_json(x)),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.user_id, t.employee_code, t.first_name, t.last_name, t.gender, t.phone, t.email, t.designation,
               t.qualification, t.specialization, t.experience_years, t.joining_date, t.status,
               sp.position_id, sp.name AS position_name, COALESCE(sp.is_teaching, true) AS is_teaching,
               c.name AS class_teacher_class, sec.name AS class_teacher_section, u.username, (t.user_id IS NOT NULL) AS has_login,
               COALESCE((SELECT string_agg(DISTINCT s.name, ', ') FROM academics.teacher_subject ts JOIN academics.subject s ON s.subject_id = ts.subject_id
                          WHERE ts.teacher_id = t.teacher_id),'') AS subjects
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
          LEFT JOIN academics.school_class c ON c.class_id = t.class_teacher_class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = t.class_teacher_section_id
          LEFT JOIN core.app_user u ON u.user_id = t.user_id
         WHERE t.tenant_id = p_tenant_id AND (v_status IS NULL OR t.status = v_status) AND (v_pos IS NULL OR t.position_id = v_pos)
           AND (v_subject IS NULL OR EXISTS (SELECT 1 FROM academics.teacher_subject ts WHERE ts.teacher_id = t.teacher_id AND ts.subject_id = v_subject))
           AND (v_search = '' OR lower(t.first_name||' '||COALESCE(t.last_name,'')) LIKE '%'||v_search||'%'
                OR lower(t.employee_code) LIKE '%'||v_search||'%' OR t.phone LIKE '%'||v_search||'%' OR lower(COALESCE(t.email,'')) LIKE '%'||v_search||'%')
         ORDER BY t.first_name, t.last_name LIMIT v_size OFFSET (v_page-1)*v_size) x;

    SELECT jsonb_build_object('total', count(*), 'active', count(*) FILTER (WHERE status='Active'),
             'on_leave', count(*) FILTER (WHERE status='OnLeave'),
             'inactive', count(*) FILTER (WHERE status IN ('Inactive','Resigned')),
             'class_teachers', count(*) FILTER (WHERE class_teacher_class_id IS NOT NULL AND status IN ('Active','OnLeave')),
             'teaching', count(*) FILTER (WHERE status IN ('Active','OnLeave') AND position_id IN (SELECT position_id FROM academics.staff_position WHERE is_teaching)),
             'non_teaching', count(*) FILTER (WHERE status IN ('Active','OnLeave') AND position_id IN (SELECT position_id FROM academics.staff_position WHERE NOT is_teaching)))
      INTO v_sum FROM academics.teacher WHERE tenant_id = p_tenant_id;

    RETURN jsonb_build_object('result_code',0,'message','Success',
        'data',jsonb_build_object('items',v_items,'total',v_total,'page',v_page,'page_size',v_size,'summary',v_sum));
END; $$;

-- Payload: {teacher_id}
CREATE OR REPLACE FUNCTION academics.fn_teacher_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'teacher_id')::bigint; v jsonb; v_subjects jsonb; v_week jsonb; v_uid bigint;
        v_assignments bigint := 0; v_periods bigint := 0; v_year int := extract(year FROM current_date)::int;
BEGIN
    SELECT user_id INTO v_uid FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Staff member not found','data',NULL); END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('subject_id', ts.subject_id, 'subject_name', s.name, 'class_id', ts.class_id, 'class_name', c.name)
                              ORDER BY s.name, c.name),'[]'::jsonb) INTO v_subjects
      FROM academics.teacher_subject ts JOIN academics.subject s ON s.subject_id = ts.subject_id
      LEFT JOIN academics.school_class c ON c.class_id = ts.class_id WHERE ts.teacher_id = v_id;

    IF v_uid IS NOT NULL THEN
        SELECT count(*) INTO v_periods FROM academics.timetable_slot WHERE tenant_id = p_tenant_id AND teacher_id = v_uid;
        SELECT count(*) INTO v_assignments FROM academics.assignment WHERE tenant_id = p_tenant_id AND teacher_id = v_uid;
        SELECT COALESCE(jsonb_agg(row_to_json(w) ORDER BY w.day_of_week, w.period_no),'[]'::jsonb) INTO v_week FROM (
            SELECT ts.day_of_week, ts.period_no, ts.start_time::text AS start_time, ts.end_time::text AS end_time,
                   c.name AS class_name, sec.name AS section_name, sub.name AS subject_name, ts.room
              FROM academics.timetable_slot ts
              LEFT JOIN academics.school_class c ON c.class_id = ts.class_id
              LEFT JOIN academics.class_section sec ON sec.section_id = ts.section_id
              LEFT JOIN academics.subject sub ON sub.subject_id = ts.subject_id
             WHERE ts.tenant_id = p_tenant_id AND ts.teacher_id = v_uid) w;
    ELSE v_week := '[]'::jsonb; END IF;

    SELECT jsonb_build_object('teacher_id', t.teacher_id, 'user_id', t.user_id, 'username', u.username, 'employee_code', t.employee_code,
             'first_name', t.first_name, 'last_name', t.last_name, 'gender', t.gender, 'date_of_birth', t.date_of_birth,
             'phone', t.phone, 'email', t.email, 'qualification', t.qualification, 'specialization', t.specialization,
             'experience_years', t.experience_years, 'designation', t.designation, 'joining_date', t.joining_date,
             'address', t.address, 'emergency_contact', t.emergency_contact, 'status', t.status, 'status_reason', t.status_reason,
             'class_teacher_class_id', t.class_teacher_class_id, 'class_teacher_section_id', t.class_teacher_section_id,
             'class_teacher_class', c.name, 'class_teacher_section', sec.name,
             'has_login', (t.user_id IS NOT NULL), 'is_login_active', COALESCE(u.is_active,false), 'last_login_at', u.last_login_at,
             'subjects', v_subjects, 'weekly_periods', v_periods, 'assignment_count', v_assignments, 'timetable', v_week,
             'position', CASE WHEN sp.position_id IS NULL THEN NULL ELSE jsonb_build_object('position_id', sp.position_id, 'name', sp.name, 'category', sp.category,
                 'is_teaching', sp.is_teaching, 'role_name', sp.role_name, 'work_days_per_week', sp.work_days_per_week, 'shift_start', sp.shift_start::text,
                 'grace_minutes', sp.grace_minutes, 'self_attendance', sp.self_attendance, 'leave_balance', academics.leave_balance(t.teacher_id, v_year)) END,
             'position_id', t.position_id,
             'class_strength', CASE WHEN t.class_teacher_class_id IS NULL THEN NULL ELSE
                 (SELECT count(*) FROM academics.student s WHERE s.tenant_id = t.tenant_id AND s.status = 'Active'
                     AND s.class_id = t.class_teacher_class_id AND (t.class_teacher_section_id IS NULL OR s.section_id = t.class_teacher_section_id)) END)
      INTO v
      FROM academics.teacher t
      LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
      LEFT JOIN core.app_user u ON u.user_id = t.user_id
      LEFT JOIN academics.school_class c ON c.class_id = t.class_teacher_class_id
      LEFT JOIN academics.class_section sec ON sec.section_id = t.class_teacher_section_id
     WHERE t.teacher_id = v_id AND t.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- =============================================================================
-- Attendance (position-aware: work week, shift/late rule, self-attendance switch)
-- =============================================================================
CREATE OR REPLACE FUNCTION academics.fn_tatt_self_mark(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_p academics.staff_position; v_status text := p_payload->>'status'; v_remark text := NULLIF(trim(COALESCE(p_payload->>'remark','')),'');
        v_in time := COALESCE(NULLIF(p_payload->>'check_in','')::time, localtime(0)); v_old academics.teacher_attendance; v_name text; v_auto boolean := false;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No staff profile is linked to this login','data',NULL); END IF;
    IF v_t.status NOT IN ('Active','OnLeave') THEN RETURN jsonb_build_object('result_code',3,'message','Your profile is not active','data',NULL); END IF;
    SELECT * INTO v_p FROM academics.staff_position WHERE position_id = v_t.position_id;
    IF NOT COALESCE(v_p.self_attendance,true) THEN
        RETURN jsonb_build_object('result_code',3,'message','Your attendance is marked by the admin for your position.','data',NULL);
    END IF;
    IF v_status IS NULL OR v_status NOT IN ('Present','Absent','Late','HalfDay') THEN
        RETURN jsonb_build_object('result_code',3,'message','Choose Present, Absent, Late or Half day','data',NULL);
    END IF;
    IF v_status IN ('Absent','HalfDay') AND v_remark IS NULL THEN
        RETURN jsonb_build_object('result_code',3,'message','Please give a reason','data',NULL);
    END IF;
    IF academics.is_off_day(current_date, COALESCE(v_p.work_days_per_week,6)) THEN
        RETURN jsonb_build_object('result_code',3,'message','Today is your weekly off. Attendance is not needed.','data',NULL);
    END IF;

    SELECT * INTO v_old FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND attend_date = current_date;
    IF v_old.att_id IS NOT NULL AND v_old.source = 'Leave' THEN RETURN jsonb_build_object('result_code',3,'message','You are on approved leave today.','data',NULL); END IF;
    IF v_old.att_id IS NOT NULL AND v_old.source = 'Admin' THEN
        RETURN jsonb_build_object('result_code',3,'message','Your attendance for today was set by the admin. Ask the admin to change it.','data',NULL);
    END IF;

    -- shift rule: arriving after shift start + grace is recorded as Late
    IF v_status = 'Present' AND v_p.shift_start IS NOT NULL AND v_in > v_p.shift_start + make_interval(mins => COALESCE(v_p.grace_minutes,0)) THEN
        v_status := 'Late'; v_auto := true;
    END IF;

    INSERT INTO academics.teacher_attendance (tenant_id, teacher_id, attend_date, status, check_in, remark, source, marked_by)
    VALUES (p_tenant_id, v_t.teacher_id, current_date, v_status, CASE WHEN v_status = 'Absent' THEN NULL ELSE v_in END, v_remark, 'Self', v_t.user_id)
    ON CONFLICT (tenant_id, teacher_id, attend_date)
    DO UPDATE SET status = EXCLUDED.status, check_in = EXCLUDED.check_in, remark = EXCLUDED.remark, updated_at = now();

    IF v_old.att_id IS NULL OR v_old.status <> v_status THEN
        v_name := trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,'')) || COALESCE(' (' || v_p.name || ')','');
        PERFORM core.inbox_push_roles(p_tenant_id, ARRAY['SchoolAdmin','Principal','HRPayrollManager'], 'TeacherAttendance',
            CASE v_status WHEN 'Absent' THEN v_name || ' marked ABSENT' WHEN 'Late' THEN v_name || ' marked Late'
                          WHEN 'HalfDay' THEN v_name || ' marked Half day' ELSE v_name || ' marked Present' END,
            COALESCE(v_remark, CASE WHEN v_status = 'Absent' THEN 'No reason given' ELSE 'Check-in ' || to_char(v_in,'HH12:MI AM') END),
            '/staff-hr');
    END IF;
    RETURN jsonb_build_object('result_code',0,'message',CASE WHEN v_auto THEN 'Saved as Late (after the shift start time)' ELSE 'Attendance saved' END,
        'data',jsonb_build_object('status',v_status,'auto_late',v_auto));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tatt_my_month(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_p academics.staff_position; v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_from date; v_to date; v_days jsonb; v_sum jsonb; v_today jsonb; v_dpw int;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No staff profile is linked to this login','data',NULL); END IF;
    SELECT * INTO v_p FROM academics.staff_position WHERE position_id = v_t.position_id;
    v_dpw := COALESCE(v_p.work_days_per_week,6);
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('date', a.attend_date, 'status', a.status, 'check_in', a.check_in::text, 'remark', a.remark, 'source', a.source) ORDER BY a.attend_date),'[]'::jsonb)
      INTO v_days FROM academics.teacher_attendance a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_t.teacher_id AND a.attend_date BETWEEN v_from AND v_to;
    SELECT jsonb_build_object('present', count(*) FILTER (WHERE status='Present'), 'late', count(*) FILTER (WHERE status='Late'),
             'half_day', count(*) FILTER (WHERE status='HalfDay'), 'absent', count(*) FILTER (WHERE status='Absent'), 'leave', count(*) FILTER (WHERE status='Leave'),
             'working_days', academics.working_days(v_from, v_to, v_dpw))
      INTO v_sum FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND attend_date BETWEEN v_from AND v_to;
    SELECT jsonb_build_object('status', a.status, 'check_in', a.check_in::text, 'remark', a.remark, 'source', a.source)
      INTO v_today FROM academics.teacher_attendance a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_t.teacher_id AND a.attend_date = current_date;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'days',v_days,'summary',v_sum,'today',v_today,
        'today_is_sunday',academics.is_off_day(current_date, v_dpw),'days_per_week',v_dpw,
        'self_attendance',COALESCE(v_p.self_attendance,true),'shift_start',v_p.shift_start::text,'grace_minutes',COALESCE(v_p.grace_minutes,0),
        'position_name',v_p.name));
END; $$;

-- Payload: {date, position_id?}
CREATE OR REPLACE FUNCTION academics.fn_tatt_sheet(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_date date := COALESCE(NULLIF(p_payload->>'date','')::date, current_date); v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_items jsonb; v_sum jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.position_name, x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, sp.position_id, sp.name AS position_name,
               a.status, a.check_in::text AS check_in, a.remark, a.source,
               academics.is_off_day(v_date, COALESCE(sp.work_days_per_week,6)) AS off_day,
               EXISTS (SELECT 1 FROM academics.teacher_leave l WHERE l.teacher_id = t.teacher_id AND l.status = 'Approved' AND v_date BETWEEN l.from_date AND l.to_date) AS on_leave
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
          LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date = v_date AND a.tenant_id = p_tenant_id
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave') AND (v_pos IS NULL OR t.position_id = v_pos)) x;
    SELECT jsonb_build_object('present', count(*) FILTER (WHERE a.status='Present'), 'late', count(*) FILTER (WHERE a.status='Late'),
             'half_day', count(*) FILTER (WHERE a.status='HalfDay'), 'absent', count(*) FILTER (WHERE a.status='Absent'), 'leave', count(*) FILTER (WHERE a.status='Leave'))
      INTO v_sum FROM academics.teacher_attendance a JOIN academics.teacher t ON t.teacher_id = a.teacher_id
     WHERE a.tenant_id = p_tenant_id AND a.attend_date = v_date AND (v_pos IS NULL OR t.position_id = v_pos);
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'date',v_date,'is_sunday',extract(isodow FROM v_date) = 7,'items',v_items,'summary',v_sum));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tatt_admin_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_date date := (p_payload->>'date')::date; v_actor bigint := NULLIF(p_payload->>'actor','')::bigint; e jsonb; v_t academics.teacher;
        v_status text; v_n int := 0; v_skip int := 0; v_old text;
BEGIN
    IF v_date IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Date is required','data',NULL); END IF;
    IF v_date > current_date THEN RETURN jsonb_build_object('result_code',3,'message','Attendance cannot be marked for a future date','data',NULL); END IF;
    IF extract(isodow FROM v_date) = 7 THEN RETURN jsonb_build_object('result_code',3,'message','Sunday is a holiday','data',NULL); END IF;
    IF jsonb_typeof(p_payload->'entries') <> 'array' OR jsonb_array_length(p_payload->'entries') = 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Nothing to save','data',NULL);
    END IF;
    FOR e IN SELECT * FROM jsonb_array_elements(p_payload->'entries') LOOP
        v_status := e->>'Status';
        IF v_status IS NULL OR v_status = '' THEN CONTINUE; END IF;
        IF v_status NOT IN ('Present','Absent','Late','HalfDay','Leave') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid status','data',NULL); END IF;
        SELECT * INTO v_t FROM academics.teacher WHERE teacher_id = (e->>'TeacherId')::bigint AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN CONTINUE; END IF;
        IF academics.is_off_day(v_date, academics.staff_dpw(v_t.teacher_id)) THEN v_skip := v_skip + 1; CONTINUE; END IF;
        SELECT status INTO v_old FROM academics.teacher_attendance WHERE teacher_id = v_t.teacher_id AND attend_date = v_date;
        INSERT INTO academics.teacher_attendance (tenant_id, teacher_id, attend_date, status, check_in, remark, source, marked_by)
        VALUES (p_tenant_id, v_t.teacher_id, v_date, v_status, NULLIF(e->>'CheckIn','')::time, NULLIF(e->>'Remark',''), 'Admin', v_actor)
        ON CONFLICT (tenant_id, teacher_id, attend_date)
        DO UPDATE SET status = EXCLUDED.status, check_in = EXCLUDED.check_in, remark = EXCLUDED.remark, source = 'Admin', marked_by = v_actor, updated_at = now();
        v_n := v_n + 1;
        IF v_old IS DISTINCT FROM v_status THEN
            PERFORM core.inbox_push_user(p_tenant_id, v_t.user_id, 'TeacherAttendance', 'Attendance updated by admin',
                to_char(v_date,'DD Mon YYYY') || ': marked ' || v_status || COALESCE(' (' || NULLIF(e->>'Remark','') || ')',''), '/my-staff-attendance');
        END IF;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Attendance saved','data',jsonb_build_object('saved',v_n,'skipped_off_days',v_skip));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {year, month, position_id?}
CREATE OR REPLACE FUNCTION academics.fn_tatt_report(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_from date; v_to date; v_items jsonb;
BEGIN
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, sp.name AS position_name,
               academics.working_days(v_from, LEAST(v_to, current_date), COALESCE(sp.work_days_per_week,6)) AS working_days,
               count(a.*) FILTER (WHERE a.status='Present') AS present, count(a.*) FILTER (WHERE a.status='Late') AS late,
               count(a.*) FILTER (WHERE a.status='HalfDay') AS half_day, count(a.*) FILTER (WHERE a.status='Absent') AS absent,
               count(a.*) FILTER (WHERE a.status='Leave') AS leave
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
          LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date BETWEEN v_from AND v_to
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave') AND (v_pos IS NULL OR t.position_id = v_pos)
         GROUP BY t.teacher_id, t.employee_code, t.first_name, t.last_name, sp.name, sp.work_days_per_week) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('year',v_y,'month',v_m,'items',v_items));
END; $$;

-- =============================================================================
-- Leave (position quotas + work week)
-- =============================================================================
CREATE OR REPLACE FUNCTION academics.fn_tleave_apply(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_from date := NULLIF(p_payload->>'from_date','')::date; v_to date := NULLIF(p_payload->>'to_date','')::date;
        v_type text := COALESCE(NULLIF(p_payload->>'leave_type',''),'Casual'); v_reason text := NULLIF(trim(COALESCE(p_payload->>'reason','')),'');
        v_days int; v_id bigint; v_bal jsonb; v_rem numeric; v_name text;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No staff profile is linked to this login','data',NULL); END IF;
    IF v_from IS NULL OR v_to IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','From and To dates are required','data',NULL); END IF;
    IF v_to < v_from THEN RETURN jsonb_build_object('result_code',3,'message','To date cannot be before From date','data',NULL); END IF;
    IF v_from < current_date - 7 THEN RETURN jsonb_build_object('result_code',3,'message','Leave cannot start more than 7 days in the past','data',NULL); END IF;
    IF v_to - v_from > 90 THEN RETURN jsonb_build_object('result_code',3,'message','Leave cannot be longer than 90 days','data',NULL); END IF;
    IF v_type NOT IN ('Casual','Sick','Earned','Unpaid','Other') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid leave type','data',NULL); END IF;
    IF v_reason IS NULL OR length(v_reason) < 5 THEN RETURN jsonb_build_object('result_code',3,'message','Please give a reason (at least 5 characters)','data',NULL); END IF;
    v_days := academics.working_days(v_from, v_to, academics.staff_dpw(v_t.teacher_id));
    IF v_days = 0 THEN RETURN jsonb_build_object('result_code',3,'message','The selected dates are all weekly offs','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM academics.teacher_leave l WHERE l.teacher_id = v_t.teacher_id AND l.status IN ('Pending','Approved')
                  AND l.from_date <= v_to AND l.to_date >= v_from) THEN
        RETURN jsonb_build_object('result_code',7,'message','You already have a leave request that overlaps these dates','data',NULL);
    END IF;
    -- paid-leave quota of the position
    v_bal := academics.leave_balance(v_t.teacher_id, extract(year FROM v_from)::int) -> v_type;
    IF v_bal ->> 'quota' IS NOT NULL THEN
        v_rem := (v_bal ->> 'remaining')::numeric;
        IF v_days > v_rem THEN
            RETURN jsonb_build_object('result_code',3,'message','Your position allows ' || (v_bal->>'quota') || ' ' || v_type || ' leave day(s) a year and only ' || v_rem
                || ' are left. Apply for fewer days or choose Unpaid leave.','data',NULL);
        END IF;
    END IF;
    INSERT INTO academics.teacher_leave (tenant_id, teacher_id, from_date, to_date, days, leave_type, reason)
    VALUES (p_tenant_id, v_t.teacher_id, v_from, v_to, v_days, v_type, v_reason) RETURNING leave_id INTO v_id;
    v_name := trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,''));
    PERFORM core.inbox_push_roles(p_tenant_id, ARRAY['SchoolAdmin','Principal','HRPayrollManager'], 'TeacherLeave', v_name || ' applied for leave',
        v_type || ' leave, ' || v_days || ' day(s): ' || to_char(v_from,'DD Mon') || ' to ' || to_char(v_to,'DD Mon YYYY') || '. ' || v_reason, '/staff-hr');
    RETURN jsonb_build_object('result_code',0,'message','Leave applied','data',jsonb_build_object('leave_id',v_id,'days',v_days));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tleave_mine(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_items jsonb; v_p academics.staff_position;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No staff profile is linked to this login','data',NULL); END IF;
    SELECT * INTO v_p FROM academics.staff_position WHERE position_id = v_t.position_id;
    SELECT COALESCE(jsonb_agg(row_to_json(l) ORDER BY l.created_at DESC),'[]'::jsonb) INTO v_items FROM (
        SELECT leave_id, from_date, to_date, days, leave_type, reason, status, decided_at, decision_note, created_at
          FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id) l;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v_items,
        'balance', academics.leave_balance(v_t.teacher_id, extract(year FROM current_date)::int), 'position_name', v_p.name,
        'work_days_per_week', COALESCE(v_p.work_days_per_week,6)));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tleave_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_status text := NULLIF(p_payload->>'status',''); v_search text := lower(COALESCE(p_payload->>'search','')); v jsonb; v_pending bigint;
BEGIN
    SELECT count(*) INTO v_pending FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND status = 'Pending';
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.created_at DESC),'[]'::jsonb) INTO v FROM (
        SELECT l.leave_id, l.teacher_id, t.employee_code, t.first_name, t.last_name, sp.name AS position_name, l.from_date, l.to_date, l.days, l.leave_type, l.reason,
               l.status, l.decided_at, l.decision_note, l.created_at,
               academics.leave_balance(l.teacher_id, extract(year FROM l.from_date)::int) -> l.leave_type AS balance
          FROM academics.teacher_leave l JOIN academics.teacher t ON t.teacher_id = l.teacher_id
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
         WHERE l.tenant_id = p_tenant_id AND (v_status IS NULL OR l.status = v_status)
           AND (v_search = '' OR lower(t.first_name || ' ' || COALESCE(t.last_name,'')) LIKE '%' || v_search || '%' OR lower(t.employee_code) LIKE '%' || v_search || '%')
         LIMIT 200) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v,'pending',v_pending));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tleave_decide(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_l academics.teacher_leave; v_dec text := p_payload->>'decision'; v_note text := NULLIF(trim(COALESCE(p_payload->>'note','')),'');
        v_actor bigint := NULLIF(p_payload->>'actor','')::bigint; v_user bigint; v_dpw int;
BEGIN
    IF v_dec IS NULL OR v_dec NOT IN ('Approved','Rejected') THEN RETURN jsonb_build_object('result_code',3,'message','Decision must be Approved or Rejected','data',NULL); END IF;
    IF v_dec = 'Rejected' AND v_note IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Please give a reason for rejecting','data',NULL); END IF;
    SELECT * INTO v_l FROM academics.teacher_leave WHERE leave_id = (p_payload->>'leave_id')::bigint AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Leave request not found','data',NULL); END IF;
    IF v_l.status = 'Cancelled' THEN RETURN jsonb_build_object('result_code',3,'message','The staff member cancelled this request','data',NULL); END IF;
    IF v_l.status = v_dec THEN RETURN jsonb_build_object('result_code',3,'message','Already ' || lower(v_dec),'data',NULL); END IF;
    v_dpw := academics.staff_dpw(v_l.teacher_id);
    IF v_l.status = 'Approved' THEN
        DELETE FROM academics.teacher_attendance WHERE teacher_id = v_l.teacher_id AND source = 'Leave' AND attend_date BETWEEN v_l.from_date AND v_l.to_date;
    END IF;
    IF v_dec = 'Approved' THEN
        INSERT INTO academics.teacher_attendance AS ta (tenant_id, teacher_id, attend_date, status, remark, source, marked_by)
        SELECT p_tenant_id, v_l.teacher_id, d::date, 'Leave', v_l.leave_type || ' leave', 'Leave', v_actor
          FROM generate_series(v_l.from_date, v_l.to_date, interval '1 day') d WHERE NOT academics.is_off_day(d::date, v_dpw)
        ON CONFLICT (tenant_id, teacher_id, attend_date)
        DO UPDATE SET status = 'Leave', remark = EXCLUDED.remark, source = 'Leave', marked_by = v_actor, updated_at = now()
            WHERE ta.status NOT IN ('Present','Late');
    END IF;
    UPDATE academics.teacher_leave SET status = v_dec, decided_by = v_actor, decided_at = now(), decision_note = v_note WHERE leave_id = v_l.leave_id;
    SELECT user_id INTO v_user FROM academics.teacher WHERE teacher_id = v_l.teacher_id;
    PERFORM core.inbox_push_user(p_tenant_id, v_user, 'TeacherLeave', 'Your leave was ' || lower(v_dec),
        to_char(v_l.from_date,'DD Mon') || ' to ' || to_char(v_l.to_date,'DD Mon YYYY') || COALESCE('. ' || v_note,''), '/my-teacher-leaves');
    RETURN jsonb_build_object('result_code',0,'message','Leave ' || lower(v_dec),'data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- =============================================================================
-- Salary list + payroll (position-aware)
-- =============================================================================
-- Payload: {search?, position_id?}
CREATE OR REPLACE FUNCTION academics.fn_tsal_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_items jsonb; v_total numeric; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.position_name, x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, t.status, sp.position_id, sp.name AS position_name,
               s.salary_id, s.effective_from, s.basic, s.hra, s.transport, s.other_allowance, s.pf, s.tax, s.other_deduction,
               (s.basic + s.hra + s.transport + s.other_allowance) AS gross,
               (s.basic + s.hra + s.transport + s.other_allowance - s.pf - s.tax - s.other_deduction) AS net
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
          LEFT JOIN LATERAL (SELECT * FROM academics.teacher_salary ss WHERE ss.teacher_id = t.teacher_id
                              ORDER BY (ss.effective_from <= current_date) DESC, ss.effective_from DESC LIMIT 1) s ON true
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave') AND (v_pos IS NULL OR t.position_id = v_pos)
           AND (v_search = '' OR lower(t.first_name || ' ' || COALESCE(t.last_name,'')) LIKE '%' || v_search || '%' OR lower(t.employee_code) LIKE '%' || v_search || '%')) x;
    SELECT COALESCE(sum((i->>'net')::numeric),0) INTO v_total FROM jsonb_array_elements(v_items) i WHERE i->>'net' IS NOT NULL;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'items',v_items,'monthly_net_total',v_total,'currency_code',v_cur,
        'without_salary',(SELECT count(*) FROM jsonb_array_elements(v_items) i WHERE i->>'salary_id' IS NULL)));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_payroll_generate(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := (p_payload->>'year')::int; v_m int := (p_payload->>'month')::int; v_only bigint := NULLIF(p_payload->>'teacher_id','')::bigint;
        v_from date; v_to date; t record; s academics.teacher_salary; v_wd int; v_dpw int; v_present numeric; v_half numeric; v_absent numeric; v_leave numeric; v_unpaid_leave numeric;
        v_marked int; v_gross numeric; v_ded numeric; v_unpaid numeric; v_absded numeric; v_n int := 0; v_skipped int := 0; v_nosal int := 0; v_bonus numeric; v_adj numeric; v_net numeric;
BEGIN
    IF v_y IS NULL OR v_m IS NULL OR v_m NOT BETWEEN 1 AND 12 THEN RETURN jsonb_build_object('result_code',3,'message','Choose a valid month','data',NULL); END IF;
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    IF v_from > current_date THEN RETURN jsonb_build_object('result_code',3,'message','Payroll cannot be generated for a future month','data',NULL); END IF;

    FOR t IN SELECT * FROM academics.teacher WHERE tenant_id = p_tenant_id AND status IN ('Active','OnLeave') AND (v_only IS NULL OR teacher_id = v_only) LOOP
        SELECT * INTO s FROM academics.teacher_salary WHERE teacher_id = t.teacher_id AND effective_from <= v_to ORDER BY effective_from DESC LIMIT 1;
        IF s.salary_id IS NULL THEN v_nosal := v_nosal + 1; CONTINUE; END IF;
        IF EXISTS (SELECT 1 FROM academics.teacher_payslip WHERE teacher_id = t.teacher_id AND year = v_y AND month = v_m AND status = 'Paid') THEN v_skipped := v_skipped + 1; CONTINUE; END IF;

        v_dpw := academics.staff_dpw(t.teacher_id);
        v_wd := academics.working_days(v_from, v_to, v_dpw);
        SELECT count(*) FILTER (WHERE status IN ('Present','Late')), count(*) FILTER (WHERE status = 'HalfDay'), count(*) FILTER (WHERE status = 'Absent'),
               count(*) FILTER (WHERE status = 'Leave'), count(*)
          INTO v_present, v_half, v_absent, v_leave, v_marked
          FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = t.teacher_id AND attend_date BETWEEN v_from AND v_to AND NOT academics.is_off_day(attend_date, v_dpw);
        SELECT count(*) INTO v_unpaid_leave FROM academics.teacher_attendance a
         WHERE a.tenant_id = p_tenant_id AND a.teacher_id = t.teacher_id AND a.status = 'Leave' AND a.attend_date BETWEEN v_from AND v_to
           AND EXISTS (SELECT 1 FROM academics.teacher_leave l WHERE l.teacher_id = a.teacher_id AND l.status = 'Approved' AND l.leave_type = 'Unpaid' AND a.attend_date BETWEEN l.from_date AND l.to_date);

        v_gross := s.basic + s.hra + s.transport + s.other_allowance;
        v_ded := s.pf + s.tax + s.other_deduction;
        v_unpaid := v_absent + v_half * 0.5 + v_unpaid_leave;
        v_absded := round(v_gross / GREATEST(v_wd,1) * v_unpaid, 2);
        SELECT bonus, adjustment INTO v_bonus, v_adj FROM academics.teacher_payslip WHERE teacher_id = t.teacher_id AND year = v_y AND month = v_m;
        v_bonus := COALESCE(v_bonus,0); v_adj := COALESCE(v_adj,0);
        v_net := GREATEST(v_gross - v_ded - v_absded + v_bonus - v_adj, 0);

        INSERT INTO academics.teacher_payslip (tenant_id, teacher_id, year, month, working_days, present_days, paid_leave_days, unpaid_days, unmarked_days,
               basic, hra, transport, other_allowance, pf, tax, other_deduction, gross, absence_deduction, bonus, adjustment, net)
        VALUES (p_tenant_id, t.teacher_id, v_y, v_m, v_wd, v_present + v_half * 0.5, v_leave - v_unpaid_leave, v_unpaid, GREATEST(v_wd - v_marked, 0),
                s.basic, s.hra, s.transport, s.other_allowance, s.pf, s.tax, s.other_deduction, v_gross, v_absded, v_bonus, v_adj, v_net)
        ON CONFLICT (tenant_id, teacher_id, year, month) DO UPDATE SET working_days = EXCLUDED.working_days, present_days = EXCLUDED.present_days,
               paid_leave_days = EXCLUDED.paid_leave_days, unpaid_days = EXCLUDED.unpaid_days, unmarked_days = EXCLUDED.unmarked_days,
               basic = EXCLUDED.basic, hra = EXCLUDED.hra, transport = EXCLUDED.transport, other_allowance = EXCLUDED.other_allowance,
               pf = EXCLUDED.pf, tax = EXCLUDED.tax, other_deduction = EXCLUDED.other_deduction, gross = EXCLUDED.gross,
               absence_deduction = EXCLUDED.absence_deduction, net = EXCLUDED.net, generated_at = now();
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Payroll generated','data',jsonb_build_object('generated',v_n,'already_paid',v_skipped,'without_salary',v_nosal));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {year, month, position_id?}
CREATE OR REPLACE FUNCTION academics.fn_payroll_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_items jsonb; v_sum jsonb; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.position_name, x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT p.payslip_id, p.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, sp.name AS position_name, p.working_days, p.present_days,
               p.paid_leave_days, p.unpaid_days, p.unmarked_days, p.gross, p.pf + p.tax + p.other_deduction AS deductions, p.absence_deduction, p.bonus,
               p.adjustment, p.net, p.status, p.paid_on, p.pay_mode, p.note
          FROM academics.teacher_payslip p JOIN academics.teacher t ON t.teacher_id = p.teacher_id
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
         WHERE p.tenant_id = p_tenant_id AND p.year = v_y AND p.month = v_m AND (v_pos IS NULL OR t.position_id = v_pos)) x;
    SELECT jsonb_build_object('total_net', COALESCE(sum(p.net),0), 'paid', COALESCE(sum(p.net) FILTER (WHERE p.status='Paid'),0),
             'pending', COALESCE(sum(p.net) FILTER (WHERE p.status='Draft'),0), 'count', count(*), 'paid_count', count(*) FILTER (WHERE p.status='Paid'))
      INTO v_sum FROM academics.teacher_payslip p JOIN academics.teacher t ON t.teacher_id = p.teacher_id
     WHERE p.tenant_id = p_tenant_id AND p.year = v_y AND p.month = v_m AND (v_pos IS NULL OR t.position_id = v_pos);
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'currency_code',v_cur,'items',v_items,'summary',v_sum,
        'teachers_without_payslip',(SELECT count(*) FROM academics.teacher t WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave') AND (v_pos IS NULL OR t.position_id = v_pos)
            AND NOT EXISTS (SELECT 1 FROM academics.teacher_payslip p WHERE p.teacher_id = t.teacher_id AND p.year = v_y AND p.month = v_m))));
END; $$;

-- =============================================================================
-- Dashboard extras (position-aware). Payload: {user_id, kind: 'admin'|'teacher'|'staff'}
-- =============================================================================
CREATE OR REPLACE FUNCTION core.fn_dashboard_staff(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v jsonb; v_p academics.staff_position;
BEGIN
    IF p_payload->>'kind' IN ('teacher','staff') THEN
        v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
        SELECT * INTO v_p FROM academics.staff_position WHERE position_id = v_t.position_id;
        SELECT jsonb_build_object(
            'my_attendance', (SELECT jsonb_build_object('status', a.status, 'check_in', a.check_in::text, 'source', a.source) FROM academics.teacher_attendance a
                               WHERE a.teacher_id = v_t.teacher_id AND a.attend_date = current_date),
            'is_sunday', academics.is_off_day(current_date, COALESCE(v_p.work_days_per_week,6)),
            'my_pending_leaves', (SELECT count(*) FROM academics.teacher_leave WHERE teacher_id = v_t.teacher_id AND status = 'Pending'),
            'my_position', v_p.name, 'has_staff_profile', v_t.teacher_id IS NOT NULL, 'self_attendance', COALESCE(v_p.self_attendance,true))
          INTO v;
    ELSE
        SELECT jsonb_build_object(
            'staff_today', (SELECT jsonb_build_object('total', count(t.*), 'present', count(a.*) FILTER (WHERE a.status IN ('Present','Late','HalfDay')),
                               'absent', count(a.*) FILTER (WHERE a.status = 'Absent'), 'leave', count(a.*) FILTER (WHERE a.status = 'Leave'),
                               'unmarked', count(t.*) FILTER (WHERE a.att_id IS NULL AND NOT academics.is_off_day(current_date, COALESCE(sp.work_days_per_week,6))))
                              FROM academics.teacher t LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
                              LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date = current_date
                             WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')),
            'staff_leave_pending', (SELECT count(*) FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND status = 'Pending'),
            'payroll_draft', (SELECT count(*) FROM academics.teacher_payslip WHERE tenant_id = p_tenant_id AND status = 'Draft'),
            'staff_by_position', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', x.name, 'count', x.c) ORDER BY x.c DESC) FROM (
                 SELECT sp.name, count(t.*) c FROM academics.teacher t JOIN academics.staff_position sp ON sp.position_id = t.position_id
                  WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave') GROUP BY sp.name) x),'[]'::jsonb))
          INTO v;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;
