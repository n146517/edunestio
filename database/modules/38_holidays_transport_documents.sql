-- =============================================================================
-- EduNestIO :: Module — Holidays, Transport, Documents & formats (38_*.sql)
--   * academics.holiday : the school's holiday calendar (public / school / vacation /
--     emergency), visible to students, guardians and staff; staff attendance, leave
--     and payroll treat a holiday like a weekly off.
--   * transport.*       : routes with stops (monthly fare), vehicles, students on
--     transport. A student on transport is billed the stop's fare every month through
--     the normal fee ledger (fee head TRANSPORT).
--   * core.doc_link     : expiring public link to a generated PDF (receipt, salary
--     slip, report card) so guardians/staff can open it from WhatsApp.
--   * core.tenant       : school address/contact and the chosen PDF format for
--     receipts, salary slips and report cards.
-- Idempotent. Apply after modules 32, 36, 37.
-- =============================================================================

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('holiday.manage',   'Holidays',  'Create, edit and cancel holidays and notify everyone'),
 ('transport.view',   'Transport', 'View transport routes, vehicles and students'),
 ('transport.manage', 'Transport', 'Manage routes, vehicles, assign students and bill transport fees')
ON CONFLICT (code) DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('SchoolAdmin','Principal') AND p.code IN ('holiday.manage','transport.view','transport.manage')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name = 'TransportManager' AND p.code IN ('transport.view','transport.manage')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Accountant','Receptionist') AND p.code = 'transport.view'
ON CONFLICT DO NOTHING;
-- Students/guardians can see their own transport details.
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Student','Guardian') AND p.code = 'fee.self'
ON CONFLICT DO NOTHING;

-- ---- School profile + document formats --------------------------------------
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS school_address  varchar(300) NULL;
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS school_phone    varchar(40)  NULL;
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS school_email    varchar(200) NULL;
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS document_footer varchar(200) NULL;
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS receipt_format    varchar(20) NOT NULL DEFAULT 'modern';
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS payslip_format    varchar(20) NOT NULL DEFAULT 'modern';
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS reportcard_format varchar(20) NOT NULL DEFAULT 'modern';

CREATE OR REPLACE FUNCTION core.fn_tenant_settings_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT jsonb_build_object('tenant_id', t.tenant_id, 'name', t.name, 'code', t.code, 'attendance_mode', t.attendance_mode,
             'locale', t.locale, 'time_zone', t.time_zone, 'currency_code', t.currency_code,
             'school_address', t.school_address, 'school_phone', t.school_phone, 'school_email', t.school_email, 'document_footer', t.document_footer,
             'receipt_format', t.receipt_format, 'payslip_format', t.payslip_format, 'reportcard_format', t.reportcard_format)
      INTO v FROM core.tenant t WHERE t.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Tenant not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Payload keys (all optional): attendance_mode, school_address, school_phone, school_email, document_footer,
--   receipt_format, payslip_format, reportcard_format
CREATE OR REPLACE FUNCTION core.fn_tenant_settings_set(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_mode text := NULLIF(p_payload->>'attendance_mode',''); v_fmts text[] := ARRAY['classic','modern','compact','elegant','minimal']; k text; v_email text;
BEGIN
    IF v_mode IS NOT NULL AND v_mode NOT IN ('Daily','Subject') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid attendance mode','data',NULL); END IF;
    FOREACH k IN ARRAY ARRAY['receipt_format','payslip_format','reportcard_format'] LOOP
        IF p_payload ? k AND NOT ((p_payload->>k) = ANY (v_fmts)) THEN RETURN jsonb_build_object('result_code',3,'message','Unknown document format','data',NULL); END IF;
    END LOOP;
    v_email := NULLIF(trim(COALESCE(p_payload->>'school_email','')),'');
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN jsonb_build_object('result_code',3,'message','Enter a valid school email','data',NULL); END IF;
    IF p_payload ? 'school_phone' AND length(COALESCE(p_payload->>'school_phone','')) > 40 THEN RETURN jsonb_build_object('result_code',3,'message','Phone is too long','data',NULL); END IF;
    UPDATE core.tenant SET
        attendance_mode = COALESCE(v_mode, attendance_mode),
        school_address  = CASE WHEN p_payload ? 'school_address'  THEN NULLIF(trim(p_payload->>'school_address'),'')  ELSE school_address END,
        school_phone    = CASE WHEN p_payload ? 'school_phone'    THEN NULLIF(trim(p_payload->>'school_phone'),'')    ELSE school_phone END,
        school_email    = CASE WHEN p_payload ? 'school_email'    THEN v_email ELSE school_email END,
        document_footer = CASE WHEN p_payload ? 'document_footer' THEN NULLIF(trim(p_payload->>'document_footer'),'') ELSE document_footer END,
        receipt_format    = COALESCE(NULLIF(p_payload->>'receipt_format',''), receipt_format),
        payslip_format    = COALESCE(NULLIF(p_payload->>'payslip_format',''), payslip_format),
        reportcard_format = COALESCE(NULLIF(p_payload->>'reportcard_format',''), reportcard_format),
        updated_at = now()
     WHERE tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Settings updated','data',NULL);
END; $$;

-- =============================================================================
-- Holidays
-- =============================================================================
CREATE TABLE IF NOT EXISTS academics.holiday (
    holiday_id     bigserial    PRIMARY KEY,
    tenant_id      integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    title          varchar(200) NOT NULL,
    description    varchar(500) NULL,
    start_date     date         NOT NULL,
    end_date       date         NOT NULL,
    holiday_type   varchar(12)  NOT NULL DEFAULT 'School',   -- Public|School|Vacation|Emergency
    applies_to     varchar(10)  NOT NULL DEFAULT 'All',      -- All|Students|Staff
    notified_at    timestamptz  NULL,
    notified_count integer      NOT NULL DEFAULT 0,
    created_by     bigint       NULL,
    created_at     timestamptz  NOT NULL DEFAULT now(),
    updated_at     timestamptz  NULL,
    CONSTRAINT ck_holiday_type CHECK (holiday_type IN ('Public','School','Vacation','Emergency')),
    CONSTRAINT ck_holiday_audience CHECK (applies_to IN ('All','Students','Staff')),
    CONSTRAINT ck_holiday_dates CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS ix_holiday_tenant_date ON academics.holiday (tenant_id, start_date, end_date);

-- is this date a holiday for staff?  (used by attendance, leave and payroll)
CREATE OR REPLACE FUNCTION academics.is_staff_holiday(p_tenant integer, p_date date)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM academics.holiday h WHERE h.tenant_id = p_tenant AND h.applies_to IN ('All','Staff') AND p_date BETWEEN h.start_date AND h.end_date);
$$;

-- weekly off OR staff holiday
CREATE OR REPLACE FUNCTION academics.is_staff_off(p_tenant integer, p_date date, p_dpw integer)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT academics.is_off_day(p_date, p_dpw) OR academics.is_staff_holiday(p_tenant, p_date);
$$;

-- number of holiday days in a range that are not already weekly offs
CREATE OR REPLACE FUNCTION academics.holiday_days(p_tenant integer, p_from date, p_to date, p_dpw integer)
RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT count(*)::int FROM generate_series(p_from, p_to, interval '1 day') d
     WHERE NOT academics.is_off_day(d::date, p_dpw) AND academics.is_staff_holiday(p_tenant, d::date);
$$;

-- in-app notification to a whole audience
CREATE OR REPLACE FUNCTION core.inbox_push_audience(p_tenant integer, p_audience text, p_type text, p_title text, p_body text, p_link text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_n int;
BEGIN
    INSERT INTO core.app_notification (tenant_id, user_id, type, title, body, link)
    SELECT p_tenant, u.user_id, p_type, left(p_title,200), left(p_body,500), p_link
      FROM core.app_user u
     WHERE u.tenant_id = p_tenant AND u.is_active
       AND (p_audience = 'All'
            OR (p_audience = 'Students' AND EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('Student','Guardian')))
            OR (p_audience = 'Staff' AND NOT EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('Student','Guardian'))));
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END; $$;

-- Payload: {HolidayId?, Title, Description?, StartDate, EndDate?, HolidayType, AppliesTo, Notify?, ActorUserId?}
CREATE OR REPLACE FUNCTION academics.fn_holiday_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'HolidayId','')::bigint; v_title text := trim(COALESCE(p_payload->>'Title',''));
        v_start date := NULLIF(p_payload->>'StartDate','')::date; v_end date; v_type text := COALESCE(NULLIF(p_payload->>'HolidayType',''),'School');
        v_aud text := COALESCE(NULLIF(p_payload->>'AppliesTo',''),'All'); v_notify boolean := COALESCE((p_payload->>'Notify')::boolean,false); v_row academics.holiday; v_n int := 0;
BEGIN
    v_end := COALESCE(NULLIF(p_payload->>'EndDate','')::date, v_start);
    IF v_title = '' THEN RETURN jsonb_build_object('result_code',3,'message','Holiday title is required','data',NULL); END IF;
    IF length(v_title) > 200 THEN RETURN jsonb_build_object('result_code',3,'message','Title is too long (max 200)','data',NULL); END IF;
    IF v_start IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Start date is required','data',NULL); END IF;
    IF v_end < v_start THEN RETURN jsonb_build_object('result_code',3,'message','End date cannot be before the start date','data',NULL); END IF;
    IF v_end - v_start > 120 THEN RETURN jsonb_build_object('result_code',3,'message','A holiday cannot be longer than 120 days','data',NULL); END IF;
    IF v_type NOT IN ('Public','School','Vacation','Emergency') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid holiday type','data',NULL); END IF;
    IF v_aud NOT IN ('All','Students','Staff') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid audience','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM academics.holiday h WHERE h.tenant_id = p_tenant_id AND lower(h.title) = lower(v_title) AND h.start_date = v_start
                  AND h.holiday_id IS DISTINCT FROM v_id) THEN
        RETURN jsonb_build_object('result_code',7,'message','This holiday already exists on that date','data',NULL);
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO academics.holiday (tenant_id, title, description, start_date, end_date, holiday_type, applies_to, created_by)
        VALUES (p_tenant_id, v_title, NULLIF(p_payload->>'Description',''), v_start, v_end, v_type, v_aud, NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING holiday_id INTO v_id;
    ELSE
        UPDATE academics.holiday SET title = v_title, description = NULLIF(p_payload->>'Description',''), start_date = v_start, end_date = v_end,
               holiday_type = v_type, applies_to = v_aud, updated_at = now()
         WHERE holiday_id = v_id AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Holiday not found','data',NULL); END IF;
    END IF;

    IF v_notify THEN
        v_n := core.inbox_push_audience(p_tenant_id, v_aud, 'Holiday',
            CASE WHEN v_type = 'Emergency' THEN '🚨 Emergency holiday: ' ELSE 'Holiday: ' END || v_title,
            CASE WHEN v_end = v_start THEN to_char(v_start,'DD Mon YYYY') ELSE to_char(v_start,'DD Mon') || ' to ' || to_char(v_end,'DD Mon YYYY') END
              || COALESCE('. ' || NULLIF(p_payload->>'Description',''),''), '/holidays');
    END IF;
    SELECT * INTO v_row FROM academics.holiday WHERE holiday_id = v_id;
    RETURN jsonb_build_object('result_code',0,'message','Holiday saved','data',jsonb_build_object('holiday', to_jsonb(v_row) - 'tenant_id', 'app_notified', v_n));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {year?, from?, to?, audience? ('Students'|'Staff'), upcoming?, limit?}
CREATE OR REPLACE FUNCTION academics.fn_holiday_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_year int := NULLIF(p_payload->>'year','')::int; v_from date := NULLIF(p_payload->>'from','')::date; v_to date := NULLIF(p_payload->>'to','')::date;
        v_aud text := NULLIF(p_payload->>'audience',''); v_up boolean := COALESCE((p_payload->>'upcoming')::boolean,false);
        v_limit int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'limit','')::int,500),1),500); v jsonb;
BEGIN
    IF v_year IS NOT NULL THEN v_from := make_date(v_year,1,1); v_to := make_date(v_year,12,31); END IF;
    IF v_up THEN v_from := current_date; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.start_date, x.holiday_id),'[]'::jsonb) INTO v FROM (
        SELECT h.holiday_id, h.title, h.description, h.start_date, h.end_date, (h.end_date - h.start_date + 1) AS days, h.holiday_type, h.applies_to,
               h.notified_at, h.notified_count
          FROM academics.holiday h
         WHERE h.tenant_id = p_tenant_id
           AND (v_from IS NULL OR h.end_date >= v_from) AND (v_to IS NULL OR h.start_date <= v_to)
           AND (v_aud IS NULL OR h.applies_to IN ('All', v_aud))
         ORDER BY h.start_date, h.holiday_id LIMIT v_limit) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Delete (cancel) a holiday; returns the row so the API can tell people. Payload: {holiday_id, notify?}
CREATE OR REPLACE FUNCTION academics.fn_holiday_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_row academics.holiday; v_notify boolean := COALESCE((p_payload->>'notify')::boolean,false); v_n int := 0;
BEGIN
    DELETE FROM academics.holiday WHERE holiday_id = (p_payload->>'holiday_id')::bigint AND tenant_id = p_tenant_id RETURNING * INTO v_row;
    IF v_row.holiday_id IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Holiday not found','data',NULL); END IF;
    IF v_notify THEN
        v_n := core.inbox_push_audience(p_tenant_id, v_row.applies_to, 'Holiday', 'Holiday cancelled: ' || v_row.title,
            'The holiday on ' || to_char(v_row.start_date,'DD Mon YYYY') || ' is cancelled. Normal classes/work continue.', '/holidays');
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Holiday removed','data',jsonb_build_object('holiday', to_jsonb(v_row) - 'tenant_id', 'app_notified', v_n));
END; $$;

-- Payload: {holiday_id, count}
CREATE OR REPLACE FUNCTION academics.fn_holiday_mark_notified(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE academics.holiday SET notified_at = now(), notified_count = COALESCE(NULLIF(p_payload->>'count','')::int,0)
     WHERE holiday_id = (p_payload->>'holiday_id')::bigint AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

-- Staff phone numbers for WhatsApp. Payload: {teacher_ids?[]}
CREATE OR REPLACE FUNCTION academics.fn_notify_staff(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_ids bigint[]; v jsonb;
BEGIN
    IF jsonb_typeof(p_payload->'teacher_ids') = 'array' THEN SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'teacher_ids') x; END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v FROM (
        SELECT te.teacher_id, trim(te.first_name || ' ' || COALESCE(te.last_name,'')) AS name, te.phone, te.user_id, sp.name AS position_name, tn.name AS school_name
          FROM academics.teacher te JOIN core.tenant tn ON tn.tenant_id = te.tenant_id LEFT JOIN academics.staff_position sp ON sp.position_id = te.position_id
         WHERE te.tenant_id = p_tenant_id AND te.status IN ('Active','OnLeave') AND (v_ids IS NULL OR te.teacher_id = ANY (v_ids))
         ORDER BY te.first_name) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- =============================================================================
-- Transport
-- =============================================================================
CREATE SCHEMA IF NOT EXISTS transport;

CREATE TABLE IF NOT EXISTS transport.route (
    route_id    bigserial    PRIMARY KEY,
    tenant_id   integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    name        varchar(120) NOT NULL,
    start_point varchar(150) NULL,
    end_point   varchar(150) NULL,
    description varchar(300) NULL,
    is_active   boolean      NOT NULL DEFAULT true,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_at  timestamptz  NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_route_name ON transport.route (tenant_id, lower(name));

CREATE TABLE IF NOT EXISTS transport.stop (
    stop_id      bigserial    PRIMARY KEY,
    tenant_id    integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    route_id     bigint       NOT NULL REFERENCES transport.route(route_id) ON DELETE CASCADE,
    name         varchar(150) NOT NULL,
    pickup_time  time         NULL,
    seq          integer      NOT NULL DEFAULT 1,
    monthly_fare numeric(12,2) NOT NULL CHECK (monthly_fare >= 0)
);
CREATE INDEX IF NOT EXISTS ix_stop_route ON transport.stop (route_id, seq);

CREATE TABLE IF NOT EXISTS transport.vehicle (
    vehicle_id    bigserial    PRIMARY KEY,
    tenant_id     integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    reg_number    varchar(30)  NOT NULL,
    vehicle_type  varchar(20)  NOT NULL DEFAULT 'Bus',    -- Bus|Van|Mini bus|Other
    capacity      integer      NOT NULL CHECK (capacity BETWEEN 1 AND 200),
    driver_name   varchar(120) NULL,
    driver_phone  varchar(40)  NULL,
    attendant_name varchar(120) NULL,
    route_id      bigint       NULL REFERENCES transport.route(route_id) ON DELETE SET NULL,
    is_active     boolean      NOT NULL DEFAULT true,
    created_at    timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vehicle_reg ON transport.vehicle (tenant_id, upper(reg_number));

CREATE TABLE IF NOT EXISTS transport.student_transport (
    st_id       bigserial   PRIMARY KEY,
    tenant_id   integer     NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    student_id  bigint      NOT NULL REFERENCES academics.student(student_id) ON DELETE CASCADE,
    route_id    bigint      NOT NULL REFERENCES transport.route(route_id) ON DELETE RESTRICT,
    stop_id     bigint      NOT NULL REFERENCES transport.stop(stop_id) ON DELETE RESTRICT,
    start_date  date        NOT NULL,
    end_date    date        NULL,
    status      varchar(10) NOT NULL DEFAULT 'Active',   -- Active|Stopped
    stop_reason varchar(300) NULL,
    created_by  bigint      NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_st_status CHECK (status IN ('Active','Stopped')),
    CONSTRAINT ck_st_dates CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_st_active ON transport.student_transport (student_id) WHERE status = 'Active';
CREATE INDEX IF NOT EXISTS ix_st_route ON transport.student_transport (tenant_id, route_id, status);

-- make sure the fee head exists and return its id
CREATE OR REPLACE FUNCTION transport.ensure_fee_head(p_tenant integer) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
    SELECT fee_head_id INTO v_id FROM finance.fee_head WHERE tenant_id = p_tenant AND code = 'TRANSPORT';
    IF v_id IS NULL THEN
        INSERT INTO finance.fee_head (tenant_id, name, code, is_active) VALUES (p_tenant, 'Transport fee', 'TRANSPORT', true) RETURNING fee_head_id INTO v_id;
    END IF;
    RETURN v_id;
END; $$;

-- Bill one student's transport for a month (idempotent). Returns true when a demand was created.
CREATE OR REPLACE FUNCTION transport.bill_month(p_tenant integer, p_st_id bigint, p_year integer, p_month integer, p_due date, p_actor bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE s transport.student_transport; v_fare numeric; v_head bigint; v_note text; v_first date := make_date(p_year, p_month, 1); v_last date := (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date;
BEGIN
    SELECT * INTO s FROM transport.student_transport WHERE st_id = p_st_id AND tenant_id = p_tenant;
    IF s.st_id IS NULL OR s.start_date > v_last OR (s.end_date IS NOT NULL AND s.end_date < v_first) THEN RETURN false; END IF;
    SELECT monthly_fare INTO v_fare FROM transport.stop WHERE stop_id = s.stop_id;
    IF COALESCE(v_fare,0) <= 0 THEN RETURN false; END IF;
    v_head := transport.ensure_fee_head(p_tenant);
    v_note := 'Transport ' || to_char(v_first,'Mon YYYY');
    IF EXISTS (SELECT 1 FROM finance.fee_assignment WHERE tenant_id = p_tenant AND student_id = s.student_id AND fee_head_id = v_head AND note = v_note) THEN RETURN false; END IF;
    INSERT INTO finance.fee_assignment (tenant_id, student_id, fee_head_id, amount, discount, due_date, note, created_by)
    VALUES (p_tenant, s.student_id, v_head, v_fare, 0, p_due, v_note, p_actor);
    RETURN true;
END; $$;

-- Payload: {RouteId?, Name, StartPoint?, EndPoint?, Description?, IsActive, Stops:[{StopId?, Name, PickupTime?, MonthlyFare}]}
CREATE OR REPLACE FUNCTION transport.fn_route_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'RouteId','')::bigint; v_name text := trim(COALESCE(p_payload->>'Name','')); s jsonb; v_i int := 0; v_keep bigint[] := '{}'; v_sid bigint;
BEGIN
    IF v_name = '' THEN RETURN jsonb_build_object('result_code',3,'message','Route name is required','data',NULL); END IF;
    IF jsonb_typeof(p_payload->'Stops') <> 'array' OR jsonb_array_length(p_payload->'Stops') = 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Add at least one stop','data',NULL);
    END IF;
    FOR s IN SELECT * FROM jsonb_array_elements(p_payload->'Stops') LOOP
        IF trim(COALESCE(s->>'Name','')) = '' THEN RETURN jsonb_build_object('result_code',3,'message','Every stop needs a name','data',NULL); END IF;
        IF COALESCE(NULLIF(s->>'MonthlyFare','')::numeric,-1) < 0 THEN RETURN jsonb_build_object('result_code',3,'message','Every stop needs a monthly fare (0 or more)','data',NULL); END IF;
    END LOOP;
    IF v_id IS NULL THEN
        INSERT INTO transport.route (tenant_id, name, start_point, end_point, description, is_active)
        VALUES (p_tenant_id, v_name, NULLIF(p_payload->>'StartPoint',''), NULLIF(p_payload->>'EndPoint',''), NULLIF(p_payload->>'Description',''), COALESCE((p_payload->>'IsActive')::boolean,true))
        RETURNING route_id INTO v_id;
    ELSE
        UPDATE transport.route SET name = v_name, start_point = NULLIF(p_payload->>'StartPoint',''), end_point = NULLIF(p_payload->>'EndPoint',''),
               description = NULLIF(p_payload->>'Description',''), is_active = COALESCE((p_payload->>'IsActive')::boolean,true), updated_at = now()
         WHERE route_id = v_id AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Route not found','data',NULL); END IF;
    END IF;
    FOR s IN SELECT * FROM jsonb_array_elements(p_payload->'Stops') LOOP
        v_i := v_i + 1; v_sid := NULLIF(s->>'StopId','')::bigint;
        IF v_sid IS NOT NULL AND EXISTS (SELECT 1 FROM transport.stop WHERE stop_id = v_sid AND route_id = v_id AND tenant_id = p_tenant_id) THEN
            UPDATE transport.stop SET name = trim(s->>'Name'), pickup_time = NULLIF(s->>'PickupTime','')::time, seq = v_i, monthly_fare = (s->>'MonthlyFare')::numeric WHERE stop_id = v_sid;
        ELSE
            INSERT INTO transport.stop (tenant_id, route_id, name, pickup_time, seq, monthly_fare)
            VALUES (p_tenant_id, v_id, trim(s->>'Name'), NULLIF(s->>'PickupTime','')::time, v_i, (s->>'MonthlyFare')::numeric) RETURNING stop_id INTO v_sid;
        END IF;
        v_keep := v_keep || v_sid;
    END LOOP;
    IF EXISTS (SELECT 1 FROM transport.stop st WHERE st.route_id = v_id AND NOT (st.stop_id = ANY (v_keep))
                  AND EXISTS (SELECT 1 FROM transport.student_transport x WHERE x.stop_id = st.stop_id)) THEN
        RAISE EXCEPTION 'A stop you removed has students (current or past). Keep the stop or move those students first.';
    END IF;
    DELETE FROM transport.stop WHERE route_id = v_id AND NOT (stop_id = ANY (v_keep));
    RETURN jsonb_build_object('result_code',0,'message','Route saved','data',jsonb_build_object('route_id',v_id));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','A route with this name already exists','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION transport.fn_route_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.name),'[]'::jsonb) INTO v FROM (
        SELECT r.route_id, r.name, r.start_point, r.end_point, r.description, r.is_active,
               (SELECT count(*) FROM transport.student_transport st WHERE st.route_id = r.route_id AND st.status = 'Active') AS students,
               (SELECT COALESCE(sum(capacity),0) FROM transport.vehicle v WHERE v.route_id = r.route_id AND v.is_active) AS capacity,
               (SELECT COALESCE(jsonb_agg(jsonb_build_object('stop_id', s.stop_id, 'name', s.name, 'pickup_time', s.pickup_time::text, 'monthly_fare', s.monthly_fare,
                          'students', (SELECT count(*) FROM transport.student_transport st WHERE st.stop_id = s.stop_id AND st.status = 'Active')) ORDER BY s.seq),'[]'::jsonb)
                  FROM transport.stop s WHERE s.route_id = r.route_id) AS stops
          FROM transport.route r WHERE r.tenant_id = p_tenant_id) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v,'currency_code',v_cur));
END; $$;

CREATE OR REPLACE FUNCTION transport.fn_route_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'route_id')::bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM transport.route WHERE route_id = v_id AND tenant_id = p_tenant_id) THEN RETURN jsonb_build_object('result_code',4,'message','Route not found','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM transport.student_transport WHERE route_id = v_id) THEN
        RETURN jsonb_build_object('result_code',3,'message','Students are or were on this route. Mark the route inactive instead of deleting it.','data',NULL);
    END IF;
    DELETE FROM transport.route WHERE route_id = v_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Route deleted','data',NULL);
END; $$;

-- Payload: {VehicleId?, RegNumber, VehicleType, Capacity, DriverName?, DriverPhone?, AttendantName?, RouteId?, IsActive}
CREATE OR REPLACE FUNCTION transport.fn_vehicle_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'VehicleId','')::bigint; v_reg text := upper(trim(COALESCE(p_payload->>'RegNumber',''))); v_cap int := NULLIF(p_payload->>'Capacity','')::int;
        v_route bigint := NULLIF(p_payload->>'RouteId','')::bigint; v_phone text := NULLIF(trim(COALESCE(p_payload->>'DriverPhone','')),'');
BEGIN
    IF v_reg = '' THEN RETURN jsonb_build_object('result_code',3,'message','Registration number is required','data',NULL); END IF;
    IF v_cap IS NULL OR v_cap < 1 OR v_cap > 200 THEN RETURN jsonb_build_object('result_code',3,'message','Capacity must be between 1 and 200','data',NULL); END IF;
    IF v_phone IS NOT NULL AND length(regexp_replace(v_phone,'[^0-9]','','g')) NOT BETWEEN 7 AND 15 THEN RETURN jsonb_build_object('result_code',3,'message','Enter a valid driver phone','data',NULL); END IF;
    IF v_route IS NOT NULL AND NOT EXISTS (SELECT 1 FROM transport.route WHERE route_id = v_route AND tenant_id = p_tenant_id) THEN RETURN jsonb_build_object('result_code',8,'message','Invalid route','data',NULL); END IF;
    IF v_id IS NULL THEN
        INSERT INTO transport.vehicle (tenant_id, reg_number, vehicle_type, capacity, driver_name, driver_phone, attendant_name, route_id, is_active)
        VALUES (p_tenant_id, v_reg, COALESCE(NULLIF(p_payload->>'VehicleType',''),'Bus'), v_cap, NULLIF(p_payload->>'DriverName',''), v_phone, NULLIF(p_payload->>'AttendantName',''), v_route,
                COALESCE((p_payload->>'IsActive')::boolean,true)) RETURNING vehicle_id INTO v_id;
    ELSE
        UPDATE transport.vehicle SET reg_number = v_reg, vehicle_type = COALESCE(NULLIF(p_payload->>'VehicleType',''),vehicle_type), capacity = v_cap, driver_name = NULLIF(p_payload->>'DriverName',''),
               driver_phone = v_phone, attendant_name = NULLIF(p_payload->>'AttendantName',''), route_id = v_route, is_active = COALESCE((p_payload->>'IsActive')::boolean,true)
         WHERE vehicle_id = v_id AND tenant_id = p_tenant_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Vehicle not found','data',NULL); END IF;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Vehicle saved','data',jsonb_build_object('vehicle_id',v_id));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','A vehicle with this registration already exists','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION transport.fn_vehicle_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.reg_number),'[]'::jsonb) INTO v FROM (
        SELECT v.vehicle_id, v.reg_number, v.vehicle_type, v.capacity, v.driver_name, v.driver_phone, v.attendant_name, v.route_id, r.name AS route_name, v.is_active,
               (SELECT count(*) FROM transport.student_transport st WHERE st.route_id = v.route_id AND st.status = 'Active') AS route_students
          FROM transport.vehicle v LEFT JOIN transport.route r ON r.route_id = v.route_id WHERE v.tenant_id = p_tenant_id) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

CREATE OR REPLACE FUNCTION transport.fn_vehicle_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM transport.vehicle WHERE vehicle_id = (p_payload->>'vehicle_id')::bigint AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Vehicle not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Vehicle deleted','data',NULL);
END; $$;

-- Put a student on transport and bill this month. Payload: {StudentId, RouteId, StopId, StartDate?, ActorUserId?}
CREATE OR REPLACE FUNCTION transport.fn_student_assign(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_sid bigint := (p_payload->>'StudentId')::bigint; v_route bigint := (p_payload->>'RouteId')::bigint; v_stop bigint := (p_payload->>'StopId')::bigint;
        v_start date := COALESCE(NULLIF(p_payload->>'StartDate','')::date, current_date); v_id bigint; v_cap int; v_cnt int; v_billed boolean; v_actor bigint := NULLIF(p_payload->>'ActorUserId','')::bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM academics.student WHERE student_id = v_sid AND tenant_id = p_tenant_id AND status = 'Active') THEN RETURN jsonb_build_object('result_code',4,'message','Active student not found','data',NULL); END IF;
    IF NOT EXISTS (SELECT 1 FROM transport.route WHERE route_id = v_route AND tenant_id = p_tenant_id AND is_active) THEN RETURN jsonb_build_object('result_code',3,'message','Choose an active route','data',NULL); END IF;
    IF NOT EXISTS (SELECT 1 FROM transport.stop WHERE stop_id = v_stop AND route_id = v_route) THEN RETURN jsonb_build_object('result_code',3,'message','Choose a stop on that route','data',NULL); END IF;
    IF v_start > current_date + 60 THEN RETURN jsonb_build_object('result_code',3,'message','Start date is too far in the future','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM transport.student_transport WHERE student_id = v_sid AND status = 'Active') THEN
        RETURN jsonb_build_object('result_code',7,'message','This student is already on transport. Stop the current transport first.','data',NULL);
    END IF;
    SELECT COALESCE(sum(capacity),0) INTO v_cap FROM transport.vehicle WHERE route_id = v_route AND is_active;
    SELECT count(*) INTO v_cnt FROM transport.student_transport WHERE route_id = v_route AND status = 'Active';
    IF v_cap > 0 AND v_cnt >= v_cap THEN RETURN jsonb_build_object('result_code',3,'message','The vehicles on this route are full (' || v_cap || ' seats)','data',NULL); END IF;
    INSERT INTO transport.student_transport (tenant_id, student_id, route_id, stop_id, start_date, created_by)
    VALUES (p_tenant_id, v_sid, v_route, v_stop, v_start, v_actor) RETURNING st_id INTO v_id;
    v_billed := transport.bill_month(p_tenant_id, v_id, extract(year FROM GREATEST(v_start,current_date))::int, extract(month FROM GREATEST(v_start,current_date))::int,
                                     (date_trunc('month', GREATEST(v_start,current_date)) + interval '9 days')::date, v_actor);
    RETURN jsonb_build_object('result_code',0,'message','Student added to transport','data',jsonb_build_object('st_id',v_id,'billed',v_billed));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','This student is already on transport','data',NULL);
WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Change route/stop of a student already on transport (future months use the new fare). Payload: {StId, RouteId, StopId}
CREATE OR REPLACE FUNCTION transport.fn_student_change(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_route bigint := (p_payload->>'RouteId')::bigint; v_stop bigint := (p_payload->>'StopId')::bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM transport.stop WHERE stop_id = v_stop AND route_id = v_route AND tenant_id = p_tenant_id) THEN RETURN jsonb_build_object('result_code',3,'message','Choose a stop on that route','data',NULL); END IF;
    UPDATE transport.student_transport SET route_id = v_route, stop_id = v_stop WHERE st_id = (p_payload->>'StId')::bigint AND tenant_id = p_tenant_id AND status = 'Active';
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Active transport record not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Transport updated. Fees already billed are not changed.','data',NULL);
END; $$;

-- Payload: {StId, EndDate?, Reason?}
CREATE OR REPLACE FUNCTION transport.fn_student_stop(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_end date := COALESCE(NULLIF(p_payload->>'EndDate','')::date, current_date);
BEGIN
    UPDATE transport.student_transport SET status = 'Stopped', end_date = GREATEST(v_end, start_date), stop_reason = NULLIF(trim(COALESCE(p_payload->>'Reason','')),'')
     WHERE st_id = (p_payload->>'StId')::bigint AND tenant_id = p_tenant_id AND status = 'Active';
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Active transport record not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Transport stopped. No more monthly fees will be created.','data',NULL);
END; $$;

-- Payload: {route_id?, search?, status? ('Active'|'Stopped')}
CREATE OR REPLACE FUNCTION transport.fn_student_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_route bigint := NULLIF(p_payload->>'route_id','')::bigint; v_search text := lower(COALESCE(p_payload->>'search','')); v_status text := COALESCE(NULLIF(p_payload->>'status',''),'Active'); v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name, x.last_name),'[]'::jsonb) INTO v FROM (
        SELECT st.st_id, st.student_id, s.admission_number, s.first_name, s.last_name, c.name AS class_name, sec.name AS section_name, s.guardian_phone,
               r.route_id, r.name AS route_name, sp.stop_id, sp.name AS stop_name, sp.monthly_fare, st.start_date, st.end_date, st.status, st.stop_reason
          FROM transport.student_transport st
          JOIN academics.student s ON s.student_id = st.student_id
          JOIN transport.route r ON r.route_id = st.route_id JOIN transport.stop sp ON sp.stop_id = st.stop_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE st.tenant_id = p_tenant_id AND st.status = v_status AND (v_route IS NULL OR st.route_id = v_route)
           AND (v_search = '' OR lower(s.first_name || ' ' || COALESCE(s.last_name,'')) LIKE '%' || v_search || '%' OR lower(s.admission_number) LIKE '%' || v_search || '%')) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Student's own transport. Payload: {student_id}
CREATE OR REPLACE FUNCTION transport.fn_student_mine(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb; v_cur text;
BEGIN
    SELECT currency_code INTO v_cur FROM core.tenant WHERE tenant_id = p_tenant_id;
    SELECT jsonb_build_object('route_name', r.name, 'start_point', r.start_point, 'end_point', r.end_point, 'stop_name', sp.name, 'pickup_time', sp.pickup_time::text,
             'monthly_fare', sp.monthly_fare, 'since', st.start_date, 'currency_code', v_cur,
             'vehicle', (SELECT jsonb_build_object('reg_number', ve.reg_number, 'driver_name', ve.driver_name, 'driver_phone', ve.driver_phone, 'attendant_name', ve.attendant_name)
                           FROM transport.vehicle ve WHERE ve.route_id = r.route_id AND ve.is_active ORDER BY ve.vehicle_id LIMIT 1))
      INTO v
      FROM transport.student_transport st JOIN transport.route r ON r.route_id = st.route_id JOIN transport.stop sp ON sp.stop_id = st.stop_id
     WHERE st.tenant_id = p_tenant_id AND st.student_id = (p_payload->>'student_id')::bigint AND st.status = 'Active';
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('transport', v));
END; $$;

-- Bill every active transport student for a month. Payload: {Year, Month, DueDate?, ActorUserId?}
CREATE OR REPLACE FUNCTION transport.fn_generate_fees(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := (p_payload->>'Year')::int; v_m int := (p_payload->>'Month')::int; v_due date; r record; v_n int := 0; v_skip int := 0;
BEGIN
    IF v_y IS NULL OR v_m IS NULL OR v_m NOT BETWEEN 1 AND 12 THEN RETURN jsonb_build_object('result_code',3,'message','Choose a valid month','data',NULL); END IF;
    IF make_date(v_y, v_m, 1) > date_trunc('month', current_date + interval '1 month')::date THEN
        RETURN jsonb_build_object('result_code',3,'message','You can bill at most one month ahead','data',NULL);
    END IF;
    v_due := COALESCE(NULLIF(p_payload->>'DueDate','')::date, make_date(v_y, v_m, 10));
    FOR r IN SELECT st_id FROM transport.student_transport WHERE tenant_id = p_tenant_id AND (status = 'Active' OR end_date >= make_date(v_y, v_m, 1)) LOOP
        IF transport.bill_month(p_tenant_id, r.st_id, v_y, v_m, v_due, NULLIF(p_payload->>'ActorUserId','')::bigint) THEN v_n := v_n + 1; ELSE v_skip := v_skip + 1; END IF;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Transport fees generated','data',jsonb_build_object('created',v_n,'skipped',v_skip));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Student search for the assign popup (not already on transport). Payload: {search}
CREATE OR REPLACE FUNCTION transport.fn_student_candidates(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x)),'[]'::jsonb) INTO v FROM (
        SELECT s.student_id, s.admission_number, s.first_name, s.last_name, c.name AS class_name, sec.name AS section_name
          FROM academics.student s LEFT JOIN academics.school_class c ON c.class_id = s.class_id LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE s.tenant_id = p_tenant_id AND s.status = 'Active'
           AND NOT EXISTS (SELECT 1 FROM transport.student_transport st WHERE st.student_id = s.student_id AND st.status = 'Active')
           AND (v_search = '' OR lower(s.first_name || ' ' || COALESCE(s.last_name,'')) LIKE '%' || v_search || '%' OR lower(s.admission_number) LIKE '%' || v_search || '%')
         ORDER BY s.first_name LIMIT 20) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- =============================================================================
-- Document links (public, expiring)
-- =============================================================================
CREATE TABLE IF NOT EXISTS core.doc_link (
    link_id    bigserial   PRIMARY KEY,
    tenant_id  integer     NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    token      varchar(80) NOT NULL,
    doc_type   varchar(20) NOT NULL,           -- Receipt|Payslip|ReportCard
    ref_id     bigint      NOT NULL,
    ref2_id    bigint      NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_doc_link_token UNIQUE (token),
    CONSTRAINT ck_doc_type CHECK (doc_type IN ('Receipt','Payslip','ReportCard'))
);

-- Payload: {doc_type, ref_id, ref2_id?, days?}  (re-uses an unexpired link)
CREATE OR REPLACE FUNCTION core.fn_doclink_issue(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_token text; v_days int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'days','')::int,90),1),365);
BEGIN
    SELECT token INTO v_token FROM core.doc_link WHERE tenant_id = p_tenant_id AND doc_type = p_payload->>'doc_type' AND ref_id = (p_payload->>'ref_id')::bigint
       AND ref2_id IS NOT DISTINCT FROM NULLIF(p_payload->>'ref2_id','')::bigint AND expires_at > now() + interval '7 days' LIMIT 1;
    IF v_token IS NULL THEN
        v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
        INSERT INTO core.doc_link (tenant_id, token, doc_type, ref_id, ref2_id, expires_at)
        VALUES (p_tenant_id, v_token, p_payload->>'doc_type', (p_payload->>'ref_id')::bigint, NULLIF(p_payload->>'ref2_id','')::bigint, now() + make_interval(days => v_days));
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('token',v_token));
END; $$;

-- Public lookup (tenant argument ignored). Payload: {token}
CREATE OR REPLACE FUNCTION core.fn_doclink_resolve(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE l core.doc_link;
BEGIN
    SELECT * INTO l FROM core.doc_link WHERE token = COALESCE(p_payload->>'token','') AND expires_at > now();
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','This link is invalid or has expired','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('tenant_id',l.tenant_id,'doc_type',l.doc_type,'ref_id',l.ref_id,'ref2_id',l.ref2_id));
END; $$;

-- =============================================================================
-- Holiday-aware versions of the staff attendance / leave / payroll functions
-- (copies of module 37 with weekly-off checks widened to weekly off OR staff holiday)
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
    IF academics.is_staff_off(p_tenant_id, current_date, COALESCE(v_p.work_days_per_week,6)) THEN
        RETURN jsonb_build_object('result_code',3,'message','Today is a holiday or your weekly off. Attendance is not needed.','data',NULL);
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
             'working_days', academics.working_days(v_from, v_to, v_dpw) - academics.holiday_days(p_tenant_id, v_from, v_to, v_dpw))
      INTO v_sum FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = v_t.teacher_id AND attend_date BETWEEN v_from AND v_to;
    SELECT jsonb_build_object('status', a.status, 'check_in', a.check_in::text, 'remark', a.remark, 'source', a.source)
      INTO v_today FROM academics.teacher_attendance a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_t.teacher_id AND a.attend_date = current_date;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'year',v_y,'month',v_m,'days',v_days,'summary',v_sum,'today',v_today,
        'today_is_sunday',academics.is_staff_off(p_tenant_id, current_date, v_dpw),'days_per_week',v_dpw,
        'self_attendance',COALESCE(v_p.self_attendance,true),'shift_start',v_p.shift_start::text,'grace_minutes',COALESCE(v_p.grace_minutes,0),
        'position_name',v_p.name));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_tatt_sheet(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_date date := COALESCE(NULLIF(p_payload->>'date','')::date, current_date); v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_items jsonb; v_sum jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.position_name, x.first_name, x.last_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, t.designation, sp.position_id, sp.name AS position_name,
               a.status, a.check_in::text AS check_in, a.remark, a.source,
               academics.is_staff_off(p_tenant_id, v_date, COALESCE(sp.work_days_per_week,6)) AS off_day,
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
        IF academics.is_staff_off(p_tenant_id, v_date, academics.staff_dpw(v_t.teacher_id)) THEN v_skip := v_skip + 1; CONTINUE; END IF;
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

CREATE OR REPLACE FUNCTION academics.fn_tatt_report(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_y int := COALESCE(NULLIF(p_payload->>'year','')::int, extract(year FROM current_date)::int);
        v_m int := COALESCE(NULLIF(p_payload->>'month','')::int, extract(month FROM current_date)::int);
        v_pos bigint := NULLIF(p_payload->>'position_id','')::bigint; v_from date; v_to date; v_items jsonb;
BEGIN
    v_from := make_date(v_y, v_m, 1); v_to := (v_from + interval '1 month - 1 day')::date;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.first_name),'[]'::jsonb) INTO v_items FROM (
        SELECT t.teacher_id, t.employee_code, t.first_name, t.last_name, sp.name AS position_name,
               academics.working_days(v_from, LEAST(v_to, current_date), COALESCE(sp.work_days_per_week,6)) - academics.holiday_days(p_tenant_id, v_from, LEAST(v_to, current_date), COALESCE(sp.work_days_per_week,6)) AS working_days,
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
    v_days := academics.working_days(v_from, v_to, academics.staff_dpw(v_t.teacher_id)) - academics.holiday_days(p_tenant_id, v_from, v_to, academics.staff_dpw(v_t.teacher_id));
    IF v_days = 0 THEN RETURN jsonb_build_object('result_code',3,'message','The selected dates are all weekly offs or holidays','data',NULL); END IF;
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
          FROM generate_series(v_l.from_date, v_l.to_date, interval '1 day') d WHERE NOT academics.is_staff_off(p_tenant_id, d::date, v_dpw)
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
        v_wd := academics.working_days(v_from, v_to, v_dpw) - academics.holiday_days(p_tenant_id, v_from, v_to, v_dpw);
        SELECT count(*) FILTER (WHERE status IN ('Present','Late')), count(*) FILTER (WHERE status = 'HalfDay'), count(*) FILTER (WHERE status = 'Absent'),
               count(*) FILTER (WHERE status = 'Leave'), count(*)
          INTO v_present, v_half, v_absent, v_leave, v_marked
          FROM academics.teacher_attendance WHERE tenant_id = p_tenant_id AND teacher_id = t.teacher_id AND attend_date BETWEEN v_from AND v_to AND NOT academics.is_staff_off(p_tenant_id, attend_date, v_dpw);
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
            'is_sunday', academics.is_staff_off(p_tenant_id, current_date, COALESCE(v_p.work_days_per_week,6)),
            'my_pending_leaves', (SELECT count(*) FROM academics.teacher_leave WHERE teacher_id = v_t.teacher_id AND status = 'Pending'),
            'my_position', v_p.name, 'has_staff_profile', v_t.teacher_id IS NOT NULL, 'self_attendance', COALESCE(v_p.self_attendance,true))
          INTO v;
    ELSE
        SELECT jsonb_build_object(
            'staff_today', (SELECT jsonb_build_object('total', count(t.*), 'present', count(a.*) FILTER (WHERE a.status IN ('Present','Late','HalfDay')),
                               'absent', count(a.*) FILTER (WHERE a.status = 'Absent'), 'leave', count(a.*) FILTER (WHERE a.status = 'Leave'),
                               'unmarked', count(t.*) FILTER (WHERE a.att_id IS NULL AND NOT academics.is_staff_off(p_tenant_id, current_date, COALESCE(sp.work_days_per_week,6))))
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

