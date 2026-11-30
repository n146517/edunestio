-- =============================================================================
-- EduNestIO :: Module — Teacher portal: attendance, leave, salary/payroll, inbox
-- (36_teacher_portal.sql)
--   * teacher_attendance : daily staff attendance. A teacher marks their own day
--                          (source Self); admin can edit any day (source Admin);
--                          approved leave fills 'Leave' rows (source Leave).
--   * teacher_leave      : staff leave (completely separate from student leave).
--   * teacher_salary     : salary structure history (basic, allowances, deductions).
--   * teacher_payslip    : monthly payroll built from attendance; Draft -> Paid.
--   * core.app_notification : in-app inbox (bell) for admins/principal/teachers.
--   * Assignment list/save/delete can be limited to one teacher.
-- School week = Monday to Saturday (Sunday is not a working day).
-- Idempotent. Apply after modules 30, 34, 35.
-- =============================================================================

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('teacher.self',   'Teachers', 'Teacher self-service: own profile, attendance, leave and payslips'),
 ('payroll.view',   'Payroll',  'View teacher salary structures and payroll'),
 ('payroll.manage', 'Payroll',  'Set teacher salaries, generate payroll and mark salaries paid')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Teacher','ClassTeacher') AND p.code = 'teacher.self'
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('SchoolAdmin','Principal','HRPayrollManager') AND p.code IN ('payroll.view','payroll.manage')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name = 'Accountant' AND p.code = 'payroll.view'
ON CONFLICT DO NOTHING;

-- ---- Tables -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academics.teacher_attendance (
    att_id      bigserial   PRIMARY KEY,
    tenant_id   integer     NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id  bigint      NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    attend_date date        NOT NULL,
    status      varchar(10) NOT NULL,                  -- Present|Absent|Late|HalfDay|Leave
    check_in    time        NULL,
    remark      varchar(300) NULL,
    source      varchar(10) NOT NULL DEFAULT 'Self',   -- Self|Admin|Leave
    marked_by   bigint      NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NULL,
    CONSTRAINT uq_teacher_att UNIQUE (tenant_id, teacher_id, attend_date),
    CONSTRAINT ck_tatt_status CHECK (status IN ('Present','Absent','Late','HalfDay','Leave')),
    CONSTRAINT ck_tatt_source CHECK (source IN ('Self','Admin','Leave'))
);
CREATE INDEX IF NOT EXISTS ix_tatt_date ON academics.teacher_attendance (tenant_id, attend_date);

CREATE TABLE IF NOT EXISTS academics.teacher_leave (
    leave_id      bigserial    PRIMARY KEY,
    tenant_id     integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id    bigint       NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    from_date     date         NOT NULL,
    to_date       date         NOT NULL,
    days          integer      NOT NULL,               -- working days (Mon-Sat)
    leave_type    varchar(20)  NOT NULL DEFAULT 'Casual', -- Casual|Sick|Earned|Unpaid|Other
    reason        varchar(500) NOT NULL,
    status        varchar(12)  NOT NULL DEFAULT 'Pending', -- Pending|Approved|Rejected|Cancelled
    decided_by    bigint       NULL,
    decided_at    timestamptz  NULL,
    decision_note varchar(500) NULL,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_tleave_status CHECK (status IN ('Pending','Approved','Rejected','Cancelled')),
    CONSTRAINT ck_tleave_type CHECK (leave_type IN ('Casual','Sick','Earned','Unpaid','Other')),
    CONSTRAINT ck_tleave_dates CHECK (to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS ix_tleave_teacher ON academics.teacher_leave (tenant_id, teacher_id, from_date DESC);
CREATE INDEX IF NOT EXISTS ix_tleave_status ON academics.teacher_leave (tenant_id, status);

CREATE TABLE IF NOT EXISTS academics.teacher_salary (
    salary_id       bigserial    PRIMARY KEY,
    tenant_id       integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id      bigint       NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    effective_from  date         NOT NULL,
    basic           numeric(12,2) NOT NULL CHECK (basic > 0),
    hra             numeric(12,2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
    transport       numeric(12,2) NOT NULL DEFAULT 0 CHECK (transport >= 0),
    other_allowance numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_allowance >= 0),
    pf              numeric(12,2) NOT NULL DEFAULT 0 CHECK (pf >= 0),
    tax             numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
    other_deduction numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_deduction >= 0),
    note            varchar(300) NULL,
    created_by      bigint       NULL,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_teacher_salary UNIQUE (teacher_id, effective_from)
);

CREATE TABLE IF NOT EXISTS academics.teacher_payslip (
    payslip_id      bigserial    PRIMARY KEY,
    tenant_id       integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    teacher_id      bigint       NOT NULL REFERENCES academics.teacher(teacher_id) ON DELETE CASCADE,
    year            integer      NOT NULL,
    month           integer      NOT NULL CHECK (month BETWEEN 1 AND 12),
    working_days    integer      NOT NULL,
    present_days    numeric(5,1) NOT NULL DEFAULT 0,
    paid_leave_days numeric(5,1) NOT NULL DEFAULT 0,
    unpaid_days     numeric(5,1) NOT NULL DEFAULT 0,
    unmarked_days   integer      NOT NULL DEFAULT 0,
    basic           numeric(12,2) NOT NULL,
    hra             numeric(12,2) NOT NULL DEFAULT 0,
    transport       numeric(12,2) NOT NULL DEFAULT 0,
    other_allowance numeric(12,2) NOT NULL DEFAULT 0,
    pf              numeric(12,2) NOT NULL DEFAULT 0,
    tax             numeric(12,2) NOT NULL DEFAULT 0,
    other_deduction numeric(12,2) NOT NULL DEFAULT 0,
    gross           numeric(12,2) NOT NULL,
    absence_deduction numeric(12,2) NOT NULL DEFAULT 0,
    bonus           numeric(12,2) NOT NULL DEFAULT 0 CHECK (bonus >= 0),
    adjustment      numeric(12,2) NOT NULL DEFAULT 0 CHECK (adjustment >= 0),  -- extra deduction
    net             numeric(12,2) NOT NULL,
    status          varchar(10)  NOT NULL DEFAULT 'Draft',   -- Draft|Paid
    paid_on         date         NULL,
    pay_mode        varchar(30)  NULL,
    pay_ref         varchar(100) NULL,
    note            varchar(300) NULL,
    generated_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_teacher_payslip UNIQUE (tenant_id, teacher_id, year, month),
    CONSTRAINT ck_payslip_status CHECK (status IN ('Draft','Paid'))
);

CREATE TABLE IF NOT EXISTS core.app_notification (
    notification_id bigserial   PRIMARY KEY,
    tenant_id       integer     NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    user_id         bigint      NOT NULL REFERENCES core.app_user(user_id) ON DELETE CASCADE,
    type            varchar(40) NOT NULL,
    title           varchar(200) NOT NULL,
    body            varchar(500) NULL,
    link            varchar(200) NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    read_at         timestamptz NULL
);
CREATE INDEX IF NOT EXISTS ix_notif_user ON core.app_notification (tenant_id, user_id, read_at, created_at DESC);

-- =============================================================================
-- Helpers
-- =============================================================================
CREATE OR REPLACE FUNCTION academics.working_days(p_from date, p_to date)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT count(*)::int FROM generate_series(p_from, p_to, interval '1 day') d WHERE extract(isodow FROM d) <> 7;
$$;

-- push a notification to every active user holding one of the roles
CREATE OR REPLACE FUNCTION core.inbox_push_roles(p_tenant integer, p_roles text[], p_type text, p_title text, p_body text, p_link text)
RETURNS void LANGUAGE sql AS $$
    INSERT INTO core.app_notification (tenant_id, user_id, type, title, body, link)
    SELECT DISTINCT p_tenant, u.user_id, p_type, left(p_title,200), left(p_body,500), p_link
      FROM core.app_user u JOIN core.user_role ur ON ur.user_id = u.user_id JOIN core.role r ON r.role_id = ur.role_id
     WHERE u.tenant_id = p_tenant AND u.is_active AND r.name = ANY (p_roles);
$$;

CREATE OR REPLACE FUNCTION core.inbox_push_user(p_tenant integer, p_user bigint, p_type text, p_title text, p_body text, p_link text)
RETURNS void LANGUAGE sql AS $$
    INSERT INTO core.app_notification (tenant_id, user_id, type, title, body, link)
    SELECT p_tenant, p_user, p_type, left(p_title,200), left(p_body,500), p_link WHERE p_user IS NOT NULL;
$$;

-- resolve the teacher row of a login
CREATE OR REPLACE FUNCTION academics.teacher_of_user(p_tenant integer, p_user bigint)
RETURNS academics.teacher LANGUAGE sql STABLE AS $$
    SELECT t FROM academics.teacher t WHERE t.tenant_id = p_tenant AND t.user_id = p_user LIMIT 1;
$$;

-- =============================================================================
-- Inbox (bell)
-- =============================================================================
-- Payload: {user_id, unread_only?, limit?}
CREATE OR REPLACE FUNCTION core.fn_inbox_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_user bigint := (p_payload->>'user_id')::bigint; v_unread boolean := COALESCE((p_payload->>'unread_only')::boolean,false);
        v_limit int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'limit','')::int,20),1),100); v_items jsonb; v_count bigint;
BEGIN
    SELECT count(*) INTO v_count FROM core.app_notification WHERE tenant_id = p_tenant_id AND user_id = v_user AND read_at IS NULL;
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_items FROM (
        SELECT notification_id, type, title, body, link, created_at, (read_at IS NOT NULL) AS is_read
          FROM core.app_notification WHERE tenant_id = p_tenant_id AND user_id = v_user AND (NOT v_unread OR read_at IS NULL)
         ORDER BY created_at DESC, notification_id DESC LIMIT v_limit) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v_items,'unread',v_count));
END; $$;

-- Payload: {user_id, notification_id?}  (no id = mark all)
CREATE OR REPLACE FUNCTION core.fn_inbox_read(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE core.app_notification SET read_at = now()
     WHERE tenant_id = p_tenant_id AND user_id = (p_payload->>'user_id')::bigint AND read_at IS NULL
       AND (NULLIF(p_payload->>'notification_id','') IS NULL OR notification_id = (p_payload->>'notification_id')::bigint);
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

-- =============================================================================
-- Teacher attendance
-- =============================================================================
-- Teacher marks own day. Payload: {user_id, status, check_in?, remark?}
CREATE OR REPLACE FUNCTION academics.fn_tatt_self_mark(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_status text := p_payload->>'status'; v_remark text := NULLIF(trim(COALESCE(p_payload->>'remark','')),'');
        v_in time := COALESCE(NULLIF(p_payload->>'check_in','')::time, localtime(0)); v_old academics.teacher_attendance; v_name text;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login','data',NULL); END IF;
    IF v_t.status NOT IN ('Active','OnLeave') THEN RETURN jsonb_build_object('result_code',3,'message','Your profile is not active','data',NULL); END IF;
    IF v_status IS NULL OR v_status NOT IN ('Present','Absent','Late','HalfDay') THEN
        RETURN jsonb_build_object('result_code',3,'message','Choose Present, Absent, Late or Half day','data',NULL);
    END IF;
    IF v_status IN ('Absent','HalfDay') AND v_remark IS NULL THEN
        RETURN jsonb_build_object('result_code',3,'message','Please give a reason','data',NULL);
    END IF;
    IF extract(isodow FROM current_date) = 7 THEN
        RETURN jsonb_build_object('result_code',3,'message','Sunday is a holiday. Attendance is not needed.','data',NULL);
    END IF;

    SELECT * INTO v_old FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND attend_date = current_date;
    IF v_old.att_id IS NOT NULL AND v_old.source = 'Leave' THEN
        RETURN jsonb_build_object('result_code',3,'message','You are on approved leave today.','data',NULL);
    END IF;
    IF v_old.att_id IS NOT NULL AND v_old.source = 'Admin' THEN
        RETURN jsonb_build_object('result_code',3,'message','Your attendance for today was set by the admin. Ask the admin to change it.','data',NULL);
    END IF;

    INSERT INTO academics.teacher_attendance (tenant_id, teacher_id, attend_date, status, check_in, remark, source, marked_by)
    VALUES (p_tenant_id, v_t.teacher_id, current_date, v_status, CASE WHEN v_status = 'Absent' THEN NULL ELSE v_in END, v_remark, 'Self', v_t.user_id)
    ON CONFLICT (tenant_id, teacher_id, attend_date)
    DO UPDATE SET status = EXCLUDED.status, check_in = EXCLUDED.check_in, remark = EXCLUDED.remark, updated_at = now();

    IF v_old.att_id IS NULL OR v_old.status <> v_status THEN
        v_name := trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,''));
        PERFORM core.inbox_push_roles(p_tenant_id, ARRAY['SchoolAdmin','Principal'], 'TeacherAttendance',
            CASE v_status WHEN 'Absent' THEN v_name || ' marked ABSENT' WHEN 'Late' THEN v_name || ' marked Late'
                          WHEN 'HalfDay' THEN v_name || ' marked Half day' ELSE v_name || ' marked Present' END,
            COALESCE(v_remark, CASE WHEN v_status = 'Absent' THEN 'No reason given' ELSE 'Check-in ' || to_char(v_in,'HH12:MI AM') END),
            '/staff-hr');
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Attendance saved','data',jsonb_build_object('status',v_status));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Teacher's month. Payload: {user_id, year, month}
CREATE OR REPLACE FUNCTION academics.fn_tatt_my_month(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_from date; v_to date; v_days jsonb; v_sum jsonb; v_today jsonb;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login','data',NULL); END IF;
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('date', a.attend_date, 'status', a.status, 'check_in', a.check_in::text, 'remark', a.remark, 'source', a.source) ORDER BY a.attend_date),'[]'::jsonb)
      INTO v_days FROM academics.teacher_attendance a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_t.teacher_id AND a.attend_date BETWEEN v_from AND v_to;
    SELECT jsonb_build_object('present', count(*) FILTER (WHERE status='Present'), 'late', count(*) FILTER (WHERE status='Late'),
             'half_day', count(*) FILTER (WHERE status='HalfDay'), 'absent', count(*) FILTER (WHERE status='Absent'), 'leave', count(*) FILTER (WHERE status='Leave'),
             'working_days', academics.working_days(v_from, v_to))
      INTO v_sum FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND attend_date BETWEEN v_from AND v_to;
    SELECT jsonb_build_object('status', a.status, 'check_in', a.check_in::text, 'remark', a.remark, 'source', a.source)
      INTO v_today FROM academics.teacher_attendance a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_t.teacher_id AND a.attend_date = current_date;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'days',v_days,'summary',v_sum,'today',v_today,'today_is_sunday',extract(isodow FROM current_date) = 7));
END; $$;

-- Admin sheet for a date. Payload: {date}
CREATE OR REPLACE FUNCTION academics.fn_tatt_sheet(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_date date := COALESCE(NULLIF(p_payload->>'date','')::date, current_date); v_items jsonb; v_sum jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, a.status, a.check_in::text AS check_in, a.remark, a.source,
               EXISTS (SELECT 1 FROM academics.teacher_leave l WHERE l.teacher_id = t.teacher_id AND l.status = 'Approved' AND v_date BETWEEN l.from_date AND l.to_date) AS on_leave
          FROM academics.teacher t
          LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date = v_date AND a.tenant_id = p_tenant_id
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')) x;
    SELECT jsonb_build_object('present', count(*) FILTER (WHERE status='Present'), 'late', count(*) FILTER (WHERE status='Late'),
             'half_day', count(*) FILTER (WHERE status='HalfDay'), 'absent', count(*) FILTER (WHERE status='Absent'), 'leave', count(*) FILTER (WHERE status='Leave'))
      INTO v_sum FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND attend_date = v_date;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'date',v_date,'is_sunday',extract(isodow FROM v_date) = 7,'items',v_items,'summary',v_sum));
END; $$;

-- Admin edit. Payload: {date, entries:[{TeacherId,Status,CheckIn?,Remark?}], actor}
CREATE OR REPLACE FUNCTION academics.fn_tatt_admin_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_date date := (p_payload->>'date')::date; v_actor bigint := NULLIF(p_payload->>'actor','')::bigint; e jsonb; v_t academics.teacher;
        v_status text; v_n int := 0; v_old text;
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
        IF v_status NOT IN ('Present','Absent','Late','HalfDay','Leave') THEN
            RETURN jsonb_build_object('result_code',3,'message','Invalid status','data',NULL);
        END IF;
        SELECT * INTO v_t FROM academics.teacher WHERE teacher_id = (e->>'TeacherId')::bigint AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN CONTINUE; END IF;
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
    RETURN jsonb_build_object('result_code',0,'message','Attendance saved','data',jsonb_build_object('saved',v_n));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Month report. Payload: {year, month}
CREATE OR REPLACE FUNCTION academics.fn_tatt_report(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_from date; v_to date; v_items jsonb;
BEGIN
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name,
               count(a.*) FILTER (WHERE a.status='Present') AS present, count(a.*) FILTER (WHERE a.status='Late') AS late,
               count(a.*) FILTER (WHERE a.status='HalfDay') AS half_day, count(a.*) FILTER (WHERE a.status='Absent') AS absent,
               count(a.*) FILTER (WHERE a.status='Leave') AS leave
          FROM academics.teacher t
          LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date BETWEEN v_from AND v_to
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')
         GROUP BY t.teacher_id, t.employee_code, t.first_name, t.last_name) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'working_days',academics.working_days(v_from, LEAST(v_to, current_date)),'items',v_items));
END; $$;

-- =============================================================================
-- Teacher leave (separate from student leave)
-- =============================================================================
-- Payload: {user_id, from_date, to_date, leave_type, reason}
CREATE OR REPLACE FUNCTION academics.fn_tleave_apply(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_from date := NULLIF(p_payload->>'from_date','')::date; v_to date := NULLIF(p_payload->>'to_date','')::date;
        v_type text := COALESCE(NULLIF(p_payload->>'leave_type',''),'Casual'); v_reason text := NULLIF(trim(COALESCE(p_payload->>'reason','')),'');
        v_days int; v_id bigint;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login','data',NULL); END IF;
    IF v_from IS NULL OR v_to IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','From and To dates are required','data',NULL); END IF;
    IF v_to < v_from THEN RETURN jsonb_build_object('result_code',3,'message','To date cannot be before From date','data',NULL); END IF;
    IF v_from < current_date - 7 THEN RETURN jsonb_build_object('result_code',3,'message','Leave cannot start more than 7 days in the past','data',NULL); END IF;
    IF v_to - v_from > 90 THEN RETURN jsonb_build_object('result_code',3,'message','Leave cannot be longer than 90 days','data',NULL); END IF;
    IF v_type NOT IN ('Casual','Sick','Earned','Unpaid','Other') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid leave type','data',NULL); END IF;
    IF v_reason IS NULL OR length(v_reason) < 5 THEN RETURN jsonb_build_object('result_code',3,'message','Please give a reason (at least 5 characters)','data',NULL); END IF;
    v_days := academics.working_days(v_from, v_to);
    IF v_days = 0 THEN RETURN jsonb_build_object('result_code',3,'message','The selected dates are only Sundays','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM academics.teacher_leave l WHERE l.teacher_id = v_t.teacher_id AND l.status IN ('Pending','Approved')
                  AND l.from_date <= v_to AND l.to_date >= v_from) THEN
        RETURN jsonb_build_object('result_code',7,'message','You already have a leave request that overlaps these dates','data',NULL);
    END IF;
    INSERT INTO academics.teacher_leave (tenant_id, teacher_id, from_date, to_date, days, leave_type, reason)
    VALUES (p_tenant_id, v_t.teacher_id, v_from, v_to, v_days, v_type, v_reason) RETURNING leave_id INTO v_id;
    PERFORM core.inbox_push_roles(p_tenant_id, ARRAY['SchoolAdmin','Principal'], 'TeacherLeave',
        trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,'')) || ' applied for leave',
        v_type || ' leave, ' || v_days || ' day(s): ' || to_char(v_from,'DD Mon') || ' to ' || to_char(v_to,'DD Mon YYYY') || '. ' || v_reason, '/staff-hr');
    RETURN jsonb_build_object('result_code',0,'message','Leave applied','data',jsonb_build_object('leave_id',v_id,'days',v_days));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {user_id}
CREATE OR REPLACE FUNCTION academics.fn_tleave_mine(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_items jsonb; v_used jsonb;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login','data',NULL); END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(l) ORDER BY l.created_at DESC),'[]'::jsonb) INTO v_items FROM (
        SELECT leave_id, from_date, to_date, days, leave_type, reason, status, decided_at, decision_note, created_at
          FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id) l;
    SELECT COALESCE(jsonb_object_agg(leave_type, d),'{}'::jsonb) INTO v_used FROM (
        SELECT leave_type, sum(days) d FROM academics.teacher_leave
         WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND status = 'Approved' AND extract(year FROM from_date) = extract(year FROM current_date)
         GROUP BY leave_type) s;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v_items,'used_this_year',v_used));
END; $$;

-- Teacher cancels own request (pending, or approved and not started). Payload: {user_id, leave_id}
CREATE OR REPLACE FUNCTION academics.fn_tleave_cancel(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_l academics.teacher_leave;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    SELECT * INTO v_l FROM academics.teacher_leave WHERE leave_id = (p_payload->>'leave_id')::bigint AND tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Leave request not found','data',NULL); END IF;
    IF v_l.status NOT IN ('Pending','Approved') THEN RETURN jsonb_build_object('result_code',3,'message','This request cannot be cancelled','data',NULL); END IF;
    IF v_l.status = 'Approved' AND v_l.from_date <= current_date THEN
        RETURN jsonb_build_object('result_code',3,'message','Approved leave that has started cannot be cancelled. Contact the admin.','data',NULL);
    END IF;
    IF v_l.status = 'Approved' THEN
        DELETE FROM academics.teacher_attendance WHERE teacher_id = v_l.teacher_id AND source = 'Leave' AND attend_date BETWEEN v_l.from_date AND v_l.to_date;
    END IF;
    UPDATE academics.teacher_leave SET status = 'Cancelled' WHERE leave_id = v_l.leave_id;
    PERFORM core.inbox_push_roles(p_tenant_id, ARRAY['SchoolAdmin','Principal'], 'TeacherLeave',
        trim(v_t.first_name || ' ' || COALESCE(v_t.last_name,'')) || ' cancelled a leave request',
        to_char(v_l.from_date,'DD Mon') || ' to ' || to_char(v_l.to_date,'DD Mon YYYY'), '/staff-hr');
    RETURN jsonb_build_object('result_code',0,'message','Cancelled','data',NULL);
END; $$;

-- Admin list. Payload: {status?, teacher_id?, search?}
CREATE OR REPLACE FUNCTION academics.fn_tleave_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_status text := NULLIF(p_payload->>'status',''); v_search text := lower(COALESCE(p_payload->>'search','')); v jsonb; v_pending bigint;
BEGIN
    SELECT count(*) INTO v_pending FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND status = 'Pending';
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.created_at DESC),'[]'::jsonb) INTO v FROM (
        SELECT l.leave_id, l.teacher_id, t.employee_code, t.first_name, t.last_name, l.from_date, l.to_date, l.days, l.leave_type, l.reason,
               l.status, l.decided_at, l.decision_note, l.created_at
          FROM academics.teacher_leave l JOIN academics.teacher t ON t.teacher_id = l.teacher_id
         WHERE l.tenant_id = p_tenant_id AND (v_status IS NULL OR l.status = v_status)
           AND (v_search = '' OR lower(t.first_name || ' ' || COALESCE(t.last_name,'')) LIKE '%' || v_search || '%' OR lower(t.employee_code) LIKE '%' || v_search || '%')
         LIMIT 200) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v,'pending',v_pending));
END; $$;

-- Payload: {leave_id, decision, note?, actor}. Can also change an earlier decision.
CREATE OR REPLACE FUNCTION academics.fn_tleave_decide(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_l academics.teacher_leave; v_dec text := p_payload->>'decision'; v_note text := NULLIF(trim(COALESCE(p_payload->>'note','')),'');
        v_actor bigint := NULLIF(p_payload->>'actor','')::bigint; v_user bigint;
BEGIN
    IF v_dec IS NULL OR v_dec NOT IN ('Approved','Rejected') THEN RETURN jsonb_build_object('result_code',3,'message','Decision must be Approved or Rejected','data',NULL); END IF;
    IF v_dec = 'Rejected' AND v_note IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Please give a reason for rejecting','data',NULL); END IF;
    SELECT * INTO v_l FROM academics.teacher_leave WHERE leave_id = (p_payload->>'leave_id')::bigint AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Leave request not found','data',NULL); END IF;
    IF v_l.status = 'Cancelled' THEN RETURN jsonb_build_object('result_code',3,'message','The teacher cancelled this request','data',NULL); END IF;
    IF v_l.status = v_dec THEN RETURN jsonb_build_object('result_code',3,'message','Already ' || lower(v_dec),'data',NULL); END IF;

    -- leaving "Approved": remove the Leave attendance it created
    IF v_l.status = 'Approved' THEN
        DELETE FROM academics.teacher_attendance WHERE teacher_id = v_l.teacher_id AND source = 'Leave' AND attend_date BETWEEN v_l.from_date AND v_l.to_date;
    END IF;
    IF v_dec = 'Approved' THEN
        INSERT INTO academics.teacher_attendance AS ta (tenant_id, teacher_id, attend_date, status, remark, source, marked_by)
        SELECT p_tenant_id, v_l.teacher_id, d::date, 'Leave', v_l.leave_type || ' leave', 'Leave', v_actor
          FROM generate_series(v_l.from_date, v_l.to_date, interval '1 day') d WHERE extract(isodow FROM d) <> 7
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
-- Salary structure
-- =============================================================================
-- Payload: {TeacherId, EffectiveFrom, Basic, Hra, Transport, OtherAllowance, Pf, Tax, OtherDeduction, Note, ActorUserId}
CREATE OR REPLACE FUNCTION academics.fn_tsal_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tid bigint := (p_payload->>'TeacherId')::bigint; v_from date := COALESCE(NULLIF(p_payload->>'EffectiveFrom','')::date, current_date);
        v_basic numeric := COALESCE(NULLIF(p_payload->>'Basic','')::numeric,0); v_hra numeric := COALESCE(NULLIF(p_payload->>'Hra','')::numeric,0);
        v_tr numeric := COALESCE(NULLIF(p_payload->>'Transport','')::numeric,0); v_oa numeric := COALESCE(NULLIF(p_payload->>'OtherAllowance','')::numeric,0);
        v_pf numeric := COALESCE(NULLIF(p_payload->>'Pf','')::numeric,0); v_tax numeric := COALESCE(NULLIF(p_payload->>'Tax','')::numeric,0);
        v_od numeric := COALESCE(NULLIF(p_payload->>'OtherDeduction','')::numeric,0); v_user bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM academics.teacher WHERE teacher_id = v_tid AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',4,'message','Teacher not found','data',NULL);
    END IF;
    IF v_basic <= 0 THEN RETURN jsonb_build_object('result_code',3,'message','Basic salary must be greater than 0','data',NULL); END IF;
    IF LEAST(v_hra, v_tr, v_oa, v_pf, v_tax, v_od) < 0 THEN RETURN jsonb_build_object('result_code',3,'message','Amounts cannot be negative','data',NULL); END IF;
    IF v_pf + v_tax + v_od > v_basic + v_hra + v_tr + v_oa THEN
        RETURN jsonb_build_object('result_code',3,'message','Deductions cannot be more than the gross salary','data',NULL);
    END IF;
    INSERT INTO academics.teacher_salary (tenant_id, teacher_id, effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction, note, created_by)
    VALUES (p_tenant_id, v_tid, v_from, v_basic, v_hra, v_tr, v_oa, v_pf, v_tax, v_od, NULLIF(p_payload->>'Note',''), NULLIF(p_payload->>'ActorUserId','')::bigint)
    ON CONFLICT (teacher_id, effective_from) DO UPDATE SET basic = EXCLUDED.basic, hra = EXCLUDED.hra, transport = EXCLUDED.transport,
        other_allowance = EXCLUDED.other_allowance, pf = EXCLUDED.pf, tax = EXCLUDED.tax, other_deduction = EXCLUDED.other_deduction, note = EXCLUDED.note;
    SELECT user_id INTO v_user FROM academics.teacher WHERE teacher_id = v_tid;
    PERFORM core.inbox_push_user(p_tenant_id, v_user, 'Salary', 'Your salary structure was updated', 'Effective from ' || to_char(v_from,'DD Mon YYYY'), '/my-salary');
    RETURN jsonb_build_object('result_code',0,'message','Salary saved','data',NULL);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- All teachers with current salary. Payload: {search?}
CREATE OR REPLACE FUNCTION academics.fn_tsal_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_items jsonb; v_total numeric; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, t.status,
               s.salary_id, s.effective_from, s.basic, s.hra, s.transport, s.other_allowance, s.pf, s.tax, s.other_deduction,
               (s.basic + s.hra + s.transport + s.other_allowance) AS gross,
               (s.basic + s.hra + s.transport + s.other_allowance - s.pf - s.tax - s.other_deduction) AS net
          FROM academics.teacher t
          LEFT JOIN LATERAL (SELECT * FROM academics.teacher_salary ss WHERE ss.teacher_id = t.teacher_id
                              ORDER BY (ss.effective_from <= current_date) DESC, ss.effective_from DESC LIMIT 1) s ON true
         WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')
           AND (v_search = '' OR lower(t.first_name || ' ' || COALESCE(t.last_name,'')) LIKE '%' || v_search || '%' OR lower(t.employee_code) LIKE '%' || v_search || '%')) x;
    SELECT COALESCE(sum((i->>'net')::numeric),0) INTO v_total FROM jsonb_array_elements(v_items) i WHERE i->>'net' IS NOT NULL;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'items',v_items,'monthly_net_total',v_total,'currency_code',v_cur,
        'without_salary',(SELECT count(*) FROM jsonb_array_elements(v_items) i WHERE i->>'salary_id' IS NULL)));
END; $$;

-- Payload: {teacher_id}
CREATE OR REPLACE FUNCTION academics.fn_tsal_history(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.effective_from DESC),'[]'::jsonb) INTO v FROM (
        SELECT salary_id, effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction, note,
               (basic + hra + transport + other_allowance) AS gross,
               (basic + hra + transport + other_allowance - pf - tax - other_deduction) AS net
          FROM academics.teacher_salary WHERE tenant_id = p_tenant_id AND teacher_id = (p_payload->>'teacher_id')::bigint) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- =============================================================================
-- Payroll
-- =============================================================================
-- Build/refresh Draft payslips for a month from attendance. Payload: {year, month, teacher_id?}
CREATE OR REPLACE FUNCTION academics.fn_payroll_generate(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := (p_payload->>'year')::int; v_m int := (p_payload->>'month')::int; v_only bigint := NULLIF(p_payload->>'teacher_id','')::bigint;
        v_from date; v_to date; t record; s academics.teacher_salary; v_wd int; v_present numeric; v_half numeric; v_absent numeric; v_leave numeric; v_unpaid_leave numeric;
        v_marked int; v_gross numeric; v_ded numeric; v_unpaid numeric; v_absded numeric; v_n int := 0; v_skipped int := 0; v_nosal int := 0; v_bonus numeric; v_adj numeric; v_net numeric;
BEGIN
    IF v_y IS NULL OR v_m IS NULL OR v_m NOT BETWEEN 1 AND 12 THEN RETURN jsonb_build_object('result_code',3,'message','Choose a valid month','data',NULL); END IF;
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    IF v_from > current_date THEN RETURN jsonb_build_object('result_code',3,'message','Payroll cannot be generated for a future month','data',NULL); END IF;
    v_wd := academics.working_days(v_from, v_to);

    FOR t IN SELECT * FROM academics.teacher WHERE tenant_id = p_tenant_id AND status IN ('Active','OnLeave') AND (v_only IS NULL OR teacher_id = v_only) LOOP
        SELECT * INTO s FROM academics.teacher_salary WHERE teacher_id = t.teacher_id AND effective_from <= v_to ORDER BY effective_from DESC LIMIT 1;
        IF s.salary_id IS NULL THEN v_nosal := v_nosal + 1; CONTINUE; END IF;
        IF EXISTS (SELECT 1 FROM academics.teacher_payslip WHERE teacher_id = t.teacher_id AND year = v_y AND month = v_m AND status = 'Paid') THEN v_skipped := v_skipped + 1; CONTINUE; END IF;

        SELECT count(*) FILTER (WHERE status IN ('Present','Late')), count(*) FILTER (WHERE status = 'HalfDay'), count(*) FILTER (WHERE status = 'Absent'),
               count(*) FILTER (WHERE status = 'Leave'), count(*)
          INTO v_present, v_half, v_absent, v_leave, v_marked
          FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = t.teacher_id AND attend_date BETWEEN v_from AND v_to AND extract(isodow FROM attend_date) <> 7;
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

-- Payload: {year, month}
CREATE OR REPLACE FUNCTION academics.fn_payroll_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int); v_items jsonb; v_sum jsonb; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT p.payslip_id, p.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, p.working_days, p.present_days, p.paid_leave_days,
               p.unpaid_days, p.unmarked_days, p.gross, p.pf + p.tax + p.other_deduction AS deductions, p.absence_deduction, p.bonus, p.adjustment, p.net,
               p.status, p.paid_on, p.pay_mode, p.note
          FROM academics.teacher_payslip p JOIN academics.teacher t ON t.teacher_id = p.teacher_id
         WHERE p.tenant_id = p_tenant_id AND p.year = v_y AND p.month = v_m) x;
    SELECT jsonb_build_object('total_net', COALESCE(sum(net),0), 'paid', COALESCE(sum(net) FILTER (WHERE status='Paid'),0),
             'pending', COALESCE(sum(net) FILTER (WHERE status='Draft'),0), 'count', count(*), 'paid_count', count(*) FILTER (WHERE status='Paid'))
      INTO v_sum FROM academics.teacher_payslip WHERE tenant_id = p_tenant_id AND year = v_y AND month = v_m;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'currency_code',v_cur,'items',v_items,'summary',v_sum,
        'teachers_without_payslip',(SELECT count(*) FROM academics.teacher t WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')
            AND NOT EXISTS (SELECT 1 FROM academics.teacher_payslip p WHERE p.teacher_id = t.teacher_id AND p.year = v_y AND p.month = v_m))));
END; $$;

-- Payload: {PayslipId, Bonus, Adjustment, Note}
CREATE OR REPLACE FUNCTION academics.fn_payroll_adjust(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p academics.teacher_payslip; v_bonus numeric := COALESCE(NULLIF(p_payload->>'Bonus','')::numeric,0); v_adj numeric := COALESCE(NULLIF(p_payload->>'Adjustment','')::numeric,0);
BEGIN
    SELECT * INTO p FROM academics.teacher_payslip WHERE payslip_id = (p_payload->>'PayslipId')::bigint AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Payslip not found','data',NULL); END IF;
    IF p.status = 'Paid' THEN RETURN jsonb_build_object('result_code',3,'message','A paid payslip cannot be changed','data',NULL); END IF;
    IF v_bonus < 0 OR v_adj < 0 THEN RETURN jsonb_build_object('result_code',3,'message','Amounts cannot be negative','data',NULL); END IF;
    IF p.gross - p.pf - p.tax - p.other_deduction - p.absence_deduction + v_bonus - v_adj < 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Net salary cannot be below zero','data',NULL);
    END IF;
    UPDATE academics.teacher_payslip SET bonus = v_bonus, adjustment = v_adj, note = NULLIF(p_payload->>'Note',''),
           net = gross - pf - tax - other_deduction - absence_deduction + v_bonus - v_adj WHERE payslip_id = p.payslip_id;
    RETURN jsonb_build_object('result_code',0,'message','Payslip updated','data',NULL);
END; $$;

-- Payload: {PayslipIds:[], PaidOn, Mode, Reference?}
CREATE OR REPLACE FUNCTION academics.fn_payroll_pay(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_paid date := COALESCE(NULLIF(p_payload->>'PaidOn','')::date, current_date); v_mode text := COALESCE(NULLIF(p_payload->>'Mode',''),'Bank transfer');
        r record; v_n int := 0; v_ids bigint[];
BEGIN
    IF jsonb_typeof(p_payload->'PayslipIds') <> 'array' OR jsonb_array_length(p_payload->'PayslipIds') = 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Select at least one payslip','data',NULL);
    END IF;
    IF v_paid > current_date THEN RETURN jsonb_build_object('result_code',3,'message','Payment date cannot be in the future','data',NULL); END IF;
    SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'PayslipIds') x;
    FOR r IN SELECT p.payslip_id, p.net, p.month, p.year, t.user_id FROM academics.teacher_payslip p JOIN academics.teacher t ON t.teacher_id = p.teacher_id
              WHERE p.tenant_id = p_tenant_id AND p.status = 'Draft' AND p.payslip_id = ANY (v_ids) LOOP
        UPDATE academics.teacher_payslip SET status = 'Paid', paid_on = v_paid, pay_mode = v_mode, pay_ref = NULLIF(p_payload->>'Reference','') WHERE payslip_id = r.payslip_id;
        PERFORM core.inbox_push_user(p_tenant_id, r.user_id, 'Salary', 'Salary paid for ' || to_char(make_date(r.year, r.month, 1),'Mon YYYY'),
            'Net amount ' || r.net || ' paid on ' || to_char(v_paid,'DD Mon YYYY') || ' (' || v_mode || ')', '/my-salary');
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Marked as paid','data',jsonb_build_object('paid',v_n));
END; $$;

-- Full payslip. Payload: {payslip_id, user_id?} ; with user_id only the owner's PAID slip is returned.
CREATE OR REPLACE FUNCTION academics.fn_payslip_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb; v_user bigint := NULLIF(p_payload->>'user_id','')::bigint;
BEGIN
    SELECT to_jsonb(p) - 'tenant_id' || jsonb_build_object('school_name', tn.name, 'currency_code', tn.currency_code,
             'teacher_name', trim(t.first_name || ' ' || COALESCE(t.last_name,'')), 'employee_code', t.employee_code, 'designation', t.designation)
      INTO v
      FROM academics.teacher_payslip p JOIN academics.teacher t ON t.teacher_id = p.teacher_id JOIN core.tenant tn ON tn.tenant_id = p.tenant_id
     WHERE p.payslip_id = (p_payload->>'payslip_id')::bigint AND p.tenant_id = p_tenant_id
       AND (v_user IS NULL OR (t.user_id = v_user AND p.status = 'Paid'));
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Payslip not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Teacher's own salary page. Payload: {user_id}
CREATE OR REPLACE FUNCTION academics.fn_tsal_mine(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v_cur jsonb; v_slips jsonb; v_c text;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login','data',NULL); END IF;
    SELECT currency_code INTO v_c FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT to_jsonb(x) INTO v_cur FROM (
        SELECT effective_from, basic, hra, transport, other_allowance, pf, tax, other_deduction,
               (basic + hra + transport + other_allowance) AS gross,
               (basic + hra + transport + other_allowance - pf - tax - other_deduction) AS net
          FROM academics.teacher_salary WHERE teacher_id = v_t.teacher_id
         ORDER BY (effective_from <= current_date) DESC, effective_from DESC LIMIT 1) x;
    SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.year DESC, s.month DESC),'[]'::jsonb) INTO v_slips FROM (
        SELECT payslip_id, year, month, net, gross, paid_on, pay_mode FROM academics.teacher_payslip
         WHERE teacher_id = v_t.teacher_id AND status = 'Paid') s;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('currency_code',v_c,'current',v_cur,'payslips',v_slips));
END; $$;

-- =============================================================================
-- Dashboard extras (merged into the dashboards by the API)
-- Payload: {user_id, kind: 'admin'|'teacher'}
-- =============================================================================
CREATE OR REPLACE FUNCTION core.fn_dashboard_staff(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher; v jsonb;
BEGIN
    IF p_payload->>'kind' = 'teacher' THEN
        v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
        SELECT jsonb_build_object(
            'my_attendance', (SELECT jsonb_build_object('status', a.status, 'check_in', a.check_in::text, 'source', a.source) FROM academics.teacher_attendance a
                               WHERE a.teacher_id = v_t.teacher_id AND a.attend_date = current_date),
            'is_sunday', extract(isodow FROM current_date) = 7,
            'my_pending_leaves', (SELECT count(*) FROM academics.teacher_leave WHERE teacher_id = v_t.teacher_id AND status = 'Pending'))
          INTO v;
    ELSE
        SELECT jsonb_build_object(
            'staff_today', (SELECT jsonb_build_object('total', count(t.*), 'present', count(a.*) FILTER (WHERE a.status IN ('Present','Late','HalfDay')),
                               'absent', count(a.*) FILTER (WHERE a.status = 'Absent'), 'leave', count(a.*) FILTER (WHERE a.status = 'Leave'),
                               'unmarked', count(t.*) FILTER (WHERE a.att_id IS NULL))
                              FROM academics.teacher t LEFT JOIN academics.teacher_attendance a ON a.teacher_id = t.teacher_id AND a.attend_date = current_date
                             WHERE t.tenant_id = p_tenant_id AND t.status IN ('Active','OnLeave')),
            'staff_leave_pending', (SELECT count(*) FROM academics.teacher_leave WHERE tenant_id = p_tenant_id AND status = 'Pending'),
            'payroll_draft', (SELECT count(*) FROM academics.teacher_payslip WHERE tenant_id = p_tenant_id AND status = 'Draft'))
          INTO v;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- =============================================================================
-- Assignments limited to one teacher (REPLACE of module 30 functions)
--   list: payload.teacher_user_id => only assignments the teacher created or
--         for a subject/class the teacher is assigned to.
--   save/delete: payload.enforce_teacher_user_id => a teacher may only change their own.
-- =============================================================================
CREATE OR REPLACE FUNCTION academics.fn_assignment_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_class bigint := NULLIF(p_payload->>'class_id','')::bigint;
        v_section bigint := NULLIF(p_payload->>'section_id','')::bigint;
        v_subject bigint := NULLIF(p_payload->>'subject_id','')::bigint;
        v_tuser bigint := NULLIF(p_payload->>'teacher_user_id','')::bigint;
        v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.due_date DESC NULLS LAST, t.created_at DESC),'[]'::jsonb) INTO v FROM (
        SELECT a.assignment_id, a.class_id, c.name AS class_name, a.section_id, sec.name AS section_name,
               a.subject_id, sub.name AS subject_name, a.teacher_id, COALESCE(u.full_name,u.username) AS teacher_name,
               a.title, a.description, a.due_date, a.max_marks, a.created_at,
               (SELECT count(*) FROM academics.assignment_submission s WHERE s.assignment_id=a.assignment_id) AS submission_count
          FROM academics.assignment a
          LEFT JOIN academics.school_class  c   ON c.class_id=a.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id=a.section_id
          LEFT JOIN academics.subject       sub ON sub.subject_id=a.subject_id
          LEFT JOIN core.app_user           u   ON u.user_id=a.teacher_id
         WHERE a.tenant_id=p_tenant_id
           AND (v_class IS NULL OR a.class_id=v_class)
           AND (v_section IS NULL OR a.section_id IS NOT DISTINCT FROM v_section)
           AND (v_subject IS NULL OR a.subject_id=v_subject)
           AND (v_tuser IS NULL OR a.teacher_id = v_tuser OR EXISTS (
                 SELECT 1 FROM academics.teacher te JOIN academics.teacher_subject ts ON ts.teacher_id = te.teacher_id
                  WHERE te.user_id = v_tuser AND te.tenant_id = p_tenant_id AND ts.subject_id = a.subject_id
                    AND (ts.class_id IS NULL OR ts.class_id = a.class_id)))
    ) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_assignment_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'assignment_id','')::bigint;
        v_class bigint := NULLIF(p_payload->>'class_id','')::bigint;
        v_title text := NULLIF(p_payload->>'title','');
        v_enforce bigint := NULLIF(p_payload->>'enforce_teacher_user_id','')::bigint;
        v_owner integer; v_teacher bigint;
BEGIN
    IF v_class IS NULL OR v_title IS NULL THEN
        RETURN jsonb_build_object('result_code',3,'message','Class and title are required','data',NULL);
    END IF;
    IF v_id IS NULL THEN
        INSERT INTO academics.assignment
            (tenant_id, class_id, section_id, subject_id, teacher_id, title, description, due_date, max_marks)
        VALUES (p_tenant_id, v_class, NULLIF(p_payload->>'section_id','')::bigint,
                NULLIF(p_payload->>'subject_id','')::bigint, COALESCE(v_enforce, NULLIF(p_payload->>'teacher_id','')::bigint),
                v_title, NULLIF(p_payload->>'description',''), NULLIF(p_payload->>'due_date','')::date,
                NULLIF(p_payload->>'max_marks','')::numeric)
        RETURNING assignment_id INTO v_id;
    ELSE
        SELECT tenant_id, teacher_id INTO v_owner, v_teacher FROM academics.assignment WHERE assignment_id=v_id;
        IF v_owner IS NULL OR v_owner<>p_tenant_id THEN
            RETURN jsonb_build_object('result_code',4,'message','Assignment not found','data',NULL);
        END IF;
        IF v_enforce IS NOT NULL AND v_teacher IS DISTINCT FROM v_enforce THEN
            RETURN jsonb_build_object('result_code',6,'message','You can only change your own assignments','data',NULL);
        END IF;
        UPDATE academics.assignment SET
            class_id=v_class, section_id=NULLIF(p_payload->>'section_id','')::bigint,
            subject_id=NULLIF(p_payload->>'subject_id','')::bigint,
            teacher_id=COALESCE(v_enforce, NULLIF(p_payload->>'teacher_id','')::bigint),
            title=v_title, description=NULLIF(p_payload->>'description',''),
            due_date=NULLIF(p_payload->>'due_date','')::date, max_marks=NULLIF(p_payload->>'max_marks','')::numeric,
            updated_at=now()
         WHERE assignment_id=v_id AND tenant_id=p_tenant_id;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Saved','data',jsonb_build_object('assignment_id',v_id));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_assignment_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'assignment_id')::bigint; v_owner integer; v_teacher bigint;
        v_enforce bigint := NULLIF(p_payload->>'enforce_teacher_user_id','')::bigint;
BEGIN
    SELECT tenant_id, teacher_id INTO v_owner, v_teacher FROM academics.assignment WHERE assignment_id=v_id;
    IF v_owner IS NULL OR v_owner<>p_tenant_id THEN
        RETURN jsonb_build_object('result_code',4,'message','Assignment not found','data',NULL);
    END IF;
    IF v_enforce IS NOT NULL AND v_teacher IS DISTINCT FROM v_enforce THEN
        RETURN jsonb_build_object('result_code',6,'message','You can only delete your own assignments','data',NULL);
    END IF;
    DELETE FROM academics.assignment WHERE assignment_id=v_id AND tenant_id=p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',jsonb_build_object('assignment_id',v_id));
END; $$;

-- The signed-in teacher's own full profile (same shape as fn_teacher_get). Payload: {user_id}
CREATE OR REPLACE FUNCTION academics.fn_teacher_me(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_t academics.teacher;
BEGIN
    v_t := academics.teacher_of_user(p_tenant_id, (p_payload->>'user_id')::bigint);
    IF v_t.teacher_id IS NULL THEN
        RETURN jsonb_build_object('result_code',4,'message','No teacher profile is linked to this login. Please ask the admin.','data',NULL);
    END IF;
    RETURN academics.fn_teacher_get(p_tenant_id, jsonb_build_object('teacher_id', v_t.teacher_id));
END; $$;