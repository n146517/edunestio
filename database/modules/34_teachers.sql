-- =============================================================================
-- EduNestIO :: Module â€” Teacher management (34_teachers.sql)
--   * academics.teacher          : staff profile (employee code, contact, qualification,
--                                  designation, class-teacher assignment, status).
--   * academics.teacher_subject  : subjects (optionally per class) a teacher handles.
--   * A teacher can have a login (core.app_user, role Teacher/ClassTeacher) that is
--     created atomically with the profile. Timetable and assignments keep using
--     app_user.user_id as teacher_id, so they work unchanged.
-- Idempotent. Apply after modules 10 and 30.
-- =============================================================================

CREATE TABLE IF NOT EXISTS academics.teacher (
    teacher_id        bigserial    PRIMARY KEY,
    tenant_id         integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    user_id           bigint       NULL REFERENCES core.app_user(user_id) ON DELETE SET NULL,
    employee_code     varchar(30)  NOT NULL,
    first_name        varchar(100) NOT NULL,
    last_name         varchar(100) NULL,
    gender            varchar(20)  NULL,
    date_of_birth     date         NULL,
    phone             varchar(40)  NULL,
    email             varchar(256) NULL,
    qualification     varchar(200) NULL,
    specialization    varchar(200) NULL,
    experience_years  numeric(4,1) NULL CHECK (experience_years IS NULL OR experience_years >= 0),
    designation       varchar(100) NULL,
    joining_date      date         NULL,
    address           varchar(500) NULL,
    emergency_contact varchar(100) NULL,
    class_teacher_class_id   bigint NULL REFERENCES academics.school_class(class_id) ON DELETE SET NULL,
    class_teacher_section_id bigint NULL REFERENCES academics.class_section(section_id) ON DELETE SET NULL,
    status            varchar(20)  NOT NULL DEFAULT 'Active',  -- Active|OnLeave|Inactive|Resigned
    status_reason     varchar(300) NULL,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    updated_at        timestamptz  NULL,
    created_by        bigint       NULL,
    CONSTRAINT uq_teacher_code UNIQUE (tenant_id, employee_code),
    CONSTRAINT ck_teacher_status CHECK (status IN ('Active','OnLeave','Inactive','Resigned'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_user ON academics.teacher (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_teacher_tenant ON academics.teacher (tenant_id, status);

CREATE TABLE IF NOT EXISTS academics.teacher_subject (
    teacher_subject_id bigserial PRIMARY KEY,
    tenant_id  integer NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id bigint  NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    subject_id bigint  NOT NULL REFERENCES academics.subject(subject_id) ON DELETE CASCADE,
    class_id   bigint  NULL REFERENCES academics.school_class(class_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_subject
    ON academics.teacher_subject (teacher_id, subject_id, COALESCE(class_id,0));

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('teacher.view',   'Teachers', 'View teacher profiles'),
 ('teacher.manage', 'Teachers', 'Create, edit, deactivate teachers and reset their passwords')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('SchoolAdmin','Principal','HRPayrollManager') AND p.code IN ('teacher.view','teacher.manage')
ON CONFLICT DO NOTHING;

-- Sequence for employee codes (TCH-0001).
INSERT INTO core.number_sequence (tenant_id, seq_key, prefix, next_value, padding)
SELECT t.tenant_id, 'employee_code', 'TCH-', 1, 4 FROM core.tenant t
ON CONFLICT (tenant_id, seq_key) DO NOTHING;

-- =============================================================================
-- Functions
-- =============================================================================
-- Create / update. Payload (PascalCase): TeacherId?, FirstName, LastName?, Gender?, DateOfBirth?, Phone, Email?,
--   Qualification?, Specialization?, ExperienceYears?, Designation?, JoiningDate?, Address?, EmergencyContact?,
--   ClassTeacherClassId?, ClassTeacherSectionId?, Subjects?[{SubjectId, ClassId?}],
--   CreateLogin?, Username?, PasswordHash?, PasswordSalt?, ActorUserId?
CREATE OR REPLACE FUNCTION academics.fn_teacher_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'TeacherId','')::bigint;
        v_first text := trim(COALESCE(p_payload->>'FirstName',''));
        v_last text := NULLIF(trim(COALESCE(p_payload->>'LastName','')),'');
        v_phone text := regexp_replace(COALESCE(p_payload->>'Phone',''), '[^0-9+]', '', 'g');
        v_email text := NULLIF(trim(COALESCE(p_payload->>'Email','')),'');
        v_ct_class bigint := NULLIF(p_payload->>'ClassTeacherClassId','')::bigint;
        v_ct_section bigint := NULLIF(p_payload->>'ClassTeacherSectionId','')::bigint;
        v_create_login boolean := COALESCE((p_payload->>'CreateLogin')::boolean,false);
        v_username text := NULLIF(trim(COALESCE(p_payload->>'Username','')),'');
        v_uid bigint; v_code text; v_t academics.teacher%ROWTYPE; v_subj jsonb; v_role text; v_fullname text;
BEGIN
    IF v_first = '' THEN RETURN jsonb_build_object('result_code',3,'message','First name is required','data',NULL); END IF;
    IF length(regexp_replace(v_phone,'[^0-9]','','g')) < 7 OR length(regexp_replace(v_phone,'[^0-9]','','g')) > 15 THEN
        RETURN jsonb_build_object('result_code',3,'message','Enter a valid phone number (7-15 digits)','data',NULL);
    END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN jsonb_build_object('result_code',3,'message','Enter a valid email address','data',NULL);
    END IF;
    IF NULLIF(p_payload->>'DateOfBirth','') IS NOT NULL AND (p_payload->>'DateOfBirth')::date > current_date - interval '16 years' THEN
        RETURN jsonb_build_object('result_code',3,'message','Teacher must be at least 16 years old','data',NULL);
    END IF;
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
    -- every listed subject/class must belong to the tenant
    IF jsonb_typeof(p_payload->'Subjects') = 'array' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_payload->'Subjects') e
         WHERE NOT EXISTS (SELECT 1 FROM academics.subject s WHERE s.subject_id = NULLIF(e->>'SubjectId','')::bigint AND s.tenant_id = p_tenant_id)
            OR (NULLIF(e->>'ClassId','') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM academics.school_class c WHERE c.class_id = NULLIF(e->>'ClassId','')::bigint AND c.tenant_id = p_tenant_id))) THEN
        RETURN jsonb_build_object('result_code',8,'message','Invalid subject or class for tenant','data',NULL);
    END IF;

    v_role := CASE WHEN v_ct_class IS NULL THEN 'Teacher' ELSE 'ClassTeacher' END;
    v_fullname := trim(v_first || ' ' || COALESCE(v_last,''));

    IF v_id IS NOT NULL THEN
        SELECT * INTO v_t FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL); END IF;
        v_uid := v_t.user_id;
    END IF;

    -- Optional login: created atomically; an existing username is never re-used.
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
        VALUES (p_tenant_id, v_username, v_email, v_fullname, p_payload->>'PasswordHash', p_payload->>'PasswordSalt', true,
                NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING user_id INTO v_uid;
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO core.number_sequence (tenant_id, seq_key, prefix, next_value, padding)
        VALUES (p_tenant_id, 'employee_code', 'TCH-', 1, 4) ON CONFLICT (tenant_id, seq_key) DO NOTHING;
        v_code := core.fn_next_document_number(p_tenant_id, '{"seq_key":"employee_code"}')->'data'->>'number';
        INSERT INTO academics.teacher (tenant_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, phone, email,
                qualification, specialization, experience_years, designation, joining_date, address, emergency_contact,
                class_teacher_class_id, class_teacher_section_id, created_by)
        VALUES (p_tenant_id, v_uid, v_code, v_first, v_last, NULLIF(p_payload->>'Gender',''), NULLIF(p_payload->>'DateOfBirth','')::date,
                v_phone, v_email, NULLIF(p_payload->>'Qualification',''), NULLIF(p_payload->>'Specialization',''),
                NULLIF(p_payload->>'ExperienceYears','')::numeric, NULLIF(p_payload->>'Designation',''),
                NULLIF(p_payload->>'JoiningDate','')::date, NULLIF(p_payload->>'Address',''), NULLIF(p_payload->>'EmergencyContact',''),
                v_ct_class, v_ct_section, NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING teacher_id INTO v_id;
    ELSE
        UPDATE academics.teacher SET user_id = v_uid, first_name = v_first, last_name = v_last, gender = NULLIF(p_payload->>'Gender',''),
               date_of_birth = NULLIF(p_payload->>'DateOfBirth','')::date, phone = v_phone, email = v_email,
               qualification = NULLIF(p_payload->>'Qualification',''), specialization = NULLIF(p_payload->>'Specialization',''),
               experience_years = NULLIF(p_payload->>'ExperienceYears','')::numeric, designation = NULLIF(p_payload->>'Designation',''),
               joining_date = NULLIF(p_payload->>'JoiningDate','')::date, address = NULLIF(p_payload->>'Address',''),
               emergency_contact = NULLIF(p_payload->>'EmergencyContact',''),
               class_teacher_class_id = v_ct_class, class_teacher_section_id = v_ct_section, updated_at = now()
         WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
        IF v_uid IS NOT NULL THEN
            UPDATE core.app_user SET full_name = v_fullname, email = COALESCE(v_email, email), updated_at = now() WHERE user_id = v_uid;
        END IF;
    END IF;

    -- keep the login role in step with the class-teacher assignment
    IF v_uid IS NOT NULL THEN
        DELETE FROM core.user_role ur USING core.role r
         WHERE ur.role_id = r.role_id AND ur.user_id = v_uid::int AND r.name IN ('Teacher','ClassTeacher');
        INSERT INTO core.user_role (user_id, role_id) SELECT v_uid::int, role_id FROM core.role WHERE name = v_role
        ON CONFLICT DO NOTHING;
    END IF;

    -- subjects (replace set)
    IF jsonb_typeof(p_payload->'Subjects') = 'array' THEN
        DELETE FROM academics.teacher_subject WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
        FOR v_subj IN SELECT * FROM jsonb_array_elements(p_payload->'Subjects') LOOP
            INSERT INTO academics.teacher_subject (tenant_id, teacher_id, subject_id, class_id)
            VALUES (p_tenant_id, v_id, (v_subj->>'SubjectId')::bigint, NULLIF(v_subj->>'ClassId','')::bigint)
            ON CONFLICT DO NOTHING;
        END LOOP;
    END IF;

    RETURN jsonb_build_object('result_code',0,'message','Saved','data',jsonb_build_object('teacher_id',v_id,'user_id',v_uid));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','Duplicate teacher or username','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {search?, status?, subject_id?, class_id?, page?, page_size?}
CREATE OR REPLACE FUNCTION academics.fn_teacher_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_status text := NULLIF(p_payload->>'status','');
        v_subject bigint := NULLIF(p_payload->>'subject_id','')::bigint;
        v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
        v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,12),1),100);
        v_total bigint; v_items jsonb; v_sum jsonb;
BEGIN
    SELECT count(*) INTO v_total FROM academics.teacher t
     WHERE t.tenant_id = p_tenant_id AND (v_status IS NULL OR t.status = v_status)
       AND (v_subject IS NULL OR EXISTS (SELECT 1 FROM academics.teacher_subject ts WHERE ts.teacher_id = t.teacher_id AND ts.subject_id = v_subject))
       AND (v_search = '' OR lower(t.first_name||' '||COALESCE(t.last_name,'')) LIKE '%'||v_search||'%'
            OR lower(t.employee_code) LIKE '%'||v_search||'%' OR t.phone LIKE '%'||v_search||'%' OR lower(COALESCE(t.email,'')) LIKE '%'||v_search||'%');

    SELECT COALESCE(jsonb_agg(row_to_json(x)),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.user_id, t.employee_code, t.first_name, t.last_name, t.gender, t.phone, t.email, t.designation,
               t.qualification, t.specialization, t.experience_years, t.joining_date, t.status,
               c.name AS class_teacher_class, sec.name AS class_teacher_section, u.username, (t.user_id IS NOT NULL) AS has_login,
               COALESCE((SELECT string_agg(DISTINCT s.name, ', ') FROM academics.teacher_subject ts JOIN academics.subject s ON s.subject_id = ts.subject_id
                          WHERE ts.teacher_id = t.teacher_id),'') AS subjects
          FROM academics.teacher t
          LEFT JOIN academics.school_class c ON c.class_id = t.class_teacher_class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = t.class_teacher_section_id
          LEFT JOIN core.app_user u ON u.user_id = t.user_id
         WHERE t.tenant_id = p_tenant_id AND (v_status IS NULL OR t.status = v_status)
           AND (v_subject IS NULL OR EXISTS (SELECT 1 FROM academics.teacher_subject ts WHERE ts.teacher_id = t.teacher_id AND ts.subject_id = v_subject))
           AND (v_search = '' OR lower(t.first_name||' '||COALESCE(t.last_name,'')) LIKE '%'||v_search||'%'
                OR lower(t.employee_code) LIKE '%'||v_search||'%' OR t.phone LIKE '%'||v_search||'%' OR lower(COALESCE(t.email,'')) LIKE '%'||v_search||'%')
         ORDER BY t.first_name, t.last_name LIMIT v_size OFFSET (v_page-1)*v_size) x;

    SELECT jsonb_build_object('total', count(*), 'active', count(*) FILTER (WHERE status='Active'),
             'on_leave', count(*) FILTER (WHERE status='OnLeave'),
             'inactive', count(*) FILTER (WHERE status IN ('Inactive','Resigned')),
             'class_teachers', count(*) FILTER (WHERE class_teacher_class_id IS NOT NULL AND status IN ('Active','OnLeave')))
      INTO v_sum FROM academics.teacher WHERE tenant_id = p_tenant_id;

    RETURN jsonb_build_object('result_code',0,'message','Success',
        'data',jsonb_build_object('items',v_items,'total',v_total,'page',v_page,'page_size',v_size,'summary',v_sum));
END; $$;

-- Payload: {teacher_id}
CREATE OR REPLACE FUNCTION academics.fn_teacher_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'teacher_id')::bigint; v jsonb; v_subjects jsonb; v_week jsonb; v_uid bigint;
        v_assignments bigint := 0; v_periods bigint := 0;
BEGIN
    SELECT user_id INTO v_uid FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL); END IF;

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
    ELSE
        v_week := '[]'::jsonb;
    END IF;

    SELECT jsonb_build_object('teacher_id', t.teacher_id, 'user_id', t.user_id, 'username', u.username, 'employee_code', t.employee_code,
             'first_name', t.first_name, 'last_name', t.last_name, 'gender', t.gender, 'date_of_birth', t.date_of_birth,
             'phone', t.phone, 'email', t.email, 'qualification', t.qualification, 'specialization', t.specialization,
             'experience_years', t.experience_years, 'designation', t.designation, 'joining_date', t.joining_date,
             'address', t.address, 'emergency_contact', t.emergency_contact, 'status', t.status, 'status_reason', t.status_reason,
             'class_teacher_class_id', t.class_teacher_class_id, 'class_teacher_section_id', t.class_teacher_section_id,
             'class_teacher_class', c.name, 'class_teacher_section', sec.name,
             'has_login', (t.user_id IS NOT NULL), 'is_login_active', COALESCE(u.is_active,false), 'last_login_at', u.last_login_at,
             'subjects', v_subjects, 'weekly_periods', v_periods, 'assignment_count', v_assignments, 'timetable', v_week,
             'class_strength', CASE WHEN t.class_teacher_class_id IS NULL THEN NULL ELSE
                 (SELECT count(*) FROM academics.student s WHERE s.tenant_id = t.tenant_id AND s.status = 'Active'
                     AND s.class_id = t.class_teacher_class_id AND (t.class_teacher_section_id IS NULL OR s.section_id = t.class_teacher_section_id)) END)
      INTO v
      FROM academics.teacher t
      LEFT JOIN core.app_user u ON u.user_id = t.user_id
      LEFT JOIN academics.school_class c ON c.class_id = t.class_teacher_class_id
      LEFT JOIN academics.class_section sec ON sec.section_id = t.class_teacher_section_id
     WHERE t.teacher_id = v_id AND t.tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Payload: {TeacherId, Status, Reason?}
CREATE OR REPLACE FUNCTION academics.fn_teacher_status(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'TeacherId')::bigint; v_status text := p_payload->>'Status'; v_uid bigint;
BEGIN
    IF v_status IS NULL OR v_status NOT IN ('Active','OnLeave','Inactive','Resigned') THEN
        RETURN jsonb_build_object('result_code',3,'message','Invalid status','data',NULL);
    END IF;
    IF v_status IN ('Inactive','Resigned') AND COALESCE(trim(p_payload->>'Reason'),'') = '' THEN
        RETURN jsonb_build_object('result_code',3,'message','A reason is required','data',NULL);
    END IF;
    UPDATE academics.teacher SET status = v_status, status_reason = NULLIF(trim(COALESCE(p_payload->>'Reason','')),''), updated_at = now(),
           class_teacher_class_id = CASE WHEN v_status IN ('Inactive','Resigned') THEN NULL ELSE class_teacher_class_id END,
           class_teacher_section_id = CASE WHEN v_status IN ('Inactive','Resigned') THEN NULL ELSE class_teacher_section_id END
     WHERE teacher_id = v_id AND tenant_id = p_tenant_id RETURNING user_id INTO v_uid;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL); END IF;
    IF v_uid IS NOT NULL THEN
        UPDATE core.app_user SET is_active = (v_status IN ('Active','OnLeave')), updated_at = now() WHERE user_id = v_uid;
        IF v_status IN ('Inactive','Resigned') THEN
            UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_uid AND revoked_at IS NULL;
        END IF;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Status updated','data',jsonb_build_object('teacher_id',v_id,'status',v_status));
END; $$;

-- Payload: {TeacherId, PasswordHash, PasswordSalt}
CREATE OR REPLACE FUNCTION academics.fn_teacher_reset_password(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_uid bigint;
BEGIN
    SELECT user_id INTO v_uid FROM academics.teacher WHERE teacher_id = (p_payload->>'TeacherId')::bigint AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL); END IF;
    IF v_uid IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','This teacher has no login. Create one first.','data',NULL); END IF;
    UPDATE core.app_user SET password_hash = p_payload->>'PasswordHash', password_salt = p_payload->>'PasswordSalt',
           failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE user_id = v_uid AND tenant_id = p_tenant_id;
    UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_uid AND revoked_at IS NULL;
    RETURN jsonb_build_object('result_code',0,'message','Password reset','data',NULL);
END; $$;

-- Delete only a teacher with no timetable / assignment history. Payload: {teacher_id}
CREATE OR REPLACE FUNCTION academics.fn_teacher_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'teacher_id')::bigint; v_uid bigint;
BEGIN
    SELECT user_id INTO v_uid FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL); END IF;
    IF v_uid IS NOT NULL AND (EXISTS (SELECT 1 FROM academics.timetable_slot WHERE tenant_id = p_tenant_id AND teacher_id = v_uid)
                           OR EXISTS (SELECT 1 FROM academics.assignment WHERE tenant_id = p_tenant_id AND teacher_id = v_uid)) THEN
        RETURN jsonb_build_object('result_code',3,'message','This teacher has timetable or assignment records. Mark them Inactive/Resigned instead of deleting.','data',NULL);
    END IF;
    DELETE FROM academics.teacher WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    IF v_uid IS NOT NULL THEN
        UPDATE core.app_user SET is_active = false, updated_at = now() WHERE user_id = v_uid;
        UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_uid AND revoked_at IS NULL;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',NULL);
END; $$;

-- ---- Backfill: existing logins with a teaching role get a profile -----------
DO $$
DECLARE r record; v_code text;
BEGIN
    FOR r IN
        SELECT DISTINCT u.user_id, u.tenant_id, u.username, u.email, COALESCE(NULLIF(u.full_name,''), u.username) AS full_name
          FROM core.app_user u JOIN core.user_role ur ON ur.user_id = u.user_id JOIN core.role ro ON ro.role_id = ur.role_id
         WHERE u.tenant_id IS NOT NULL AND ro.name IN ('Teacher','ClassTeacher')
           AND NOT EXISTS (SELECT 1 FROM academics.teacher t WHERE t.user_id = u.user_id)
    LOOP
        v_code := core.fn_next_document_number(r.tenant_id, '{"seq_key":"employee_code"}')->'data'->>'number';
        INSERT INTO academics.teacher (tenant_id, user_id, employee_code, first_name, last_name, phone, email, designation, joining_date)
        VALUES (r.tenant_id, r.user_id, v_code, split_part(r.full_name,' ',1),
                NULLIF(trim(substr(r.full_name, length(split_part(r.full_name,' ',1)) + 1)),''),
                NULL, r.email, 'Teacher', current_date);
    END LOOP;
END $$;

