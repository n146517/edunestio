-- =============================================================================
-- EduNestIO :: Module — Communication (33_communication.sql)
--   * core.message_outbox   : every WhatsApp message the system creates for a
--                             guardian (fees, receipts, absence, marks, activities)
--                             with delivery status; de-duplicated by dedupe_key.
--   * academics.school_activity : school events / notices that can be broadcast.
--   * Context functions used by the API to build message text.
-- Idempotent. Apply after modules 16 and 30.
-- =============================================================================

CREATE TABLE IF NOT EXISTS core.message_outbox (
    outbox_id      bigserial    PRIMARY KEY,
    tenant_id      integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    student_id     bigint       NULL REFERENCES academics.student(student_id) ON DELETE SET NULL,
    recipient_name varchar(200) NULL,
    phone          varchar(40)  NULL,
    channel        varchar(20)  NOT NULL DEFAULT 'WhatsApp',
    category       varchar(30)  NOT NULL,          -- Fee|Payment|Attendance|Assignment|Activity|General
    body           text         NOT NULL,
    status         varchar(20)  NOT NULL DEFAULT 'Pending', -- Pending|Sent|Failed|Skipped
    provider       varchar(30)  NULL,
    provider_ref   varchar(120) NULL,
    error          varchar(500) NULL,
    dedupe_key     varchar(160) NULL,
    created_by     bigint       NULL,
    created_at     timestamptz  NOT NULL DEFAULT now(),
    sent_at        timestamptz  NULL,
    CONSTRAINT ck_outbox_status CHECK (status IN ('Pending','Sent','Failed','Skipped'))
);
CREATE INDEX IF NOT EXISTS ix_outbox_tenant ON core.message_outbox (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_outbox_student ON core.message_outbox (tenant_id, student_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_outbox_dedupe ON core.message_outbox (tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS academics.school_activity (
    activity_id    bigserial    PRIMARY KEY,
    tenant_id      integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    title          varchar(200) NOT NULL,
    description    varchar(1500) NULL,
    activity_type  varchar(30)  NOT NULL DEFAULT 'Event',  -- Event|Holiday|Sports|Meeting|Notice|Cultural
    start_date     date         NOT NULL,
    end_date       date         NULL,
    start_time     time         NULL,
    venue          varchar(200) NULL,
    class_id       bigint       NULL REFERENCES academics.school_class(class_id) ON DELETE SET NULL, -- NULL = whole school
    notified_at    timestamptz  NULL,
    notified_count integer      NOT NULL DEFAULT 0,
    created_by     bigint       NULL,
    created_at     timestamptz  NOT NULL DEFAULT now(),
    updated_at     timestamptz  NULL,
    CONSTRAINT ck_activity_dates CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS ix_activity_tenant_date ON academics.school_activity (tenant_id, start_date DESC);

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('communication.view',   'Communication', 'View school activities and the WhatsApp message log'),
 ('communication.manage', 'Communication', 'Create activities and send WhatsApp messages to guardians')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('SchoolAdmin','Principal') AND p.code IN ('communication.view','communication.manage')
ON CONFLICT DO NOTHING;

-- Teachers and class teachers can see the school calendar.
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Teacher','ClassTeacher','Accountant','Receptionist') AND p.code = 'communication.view'
ON CONFLICT DO NOTHING;

-- =============================================================================
-- Outbox
-- =============================================================================
-- Payload: {student_id?, recipient_name?, phone?, category, body, dedupe_key?, created_by?, status?}
CREATE OR REPLACE FUNCTION core.fn_outbox_add(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
    IF COALESCE(p_payload->>'body','') = '' OR COALESCE(p_payload->>'category','') = '' THEN
        RETURN jsonb_build_object('result_code',3,'message','category and body are required','data',NULL);
    END IF;
    INSERT INTO core.message_outbox (tenant_id, student_id, recipient_name, phone, category, body, status, error, dedupe_key, created_by)
    VALUES (p_tenant_id, NULLIF(p_payload->>'student_id','')::bigint, NULLIF(p_payload->>'recipient_name',''),
            NULLIF(p_payload->>'phone',''), p_payload->>'category', p_payload->>'body',
            COALESCE(NULLIF(p_payload->>'status',''),'Pending'), NULLIF(p_payload->>'error',''),
            NULLIF(p_payload->>'dedupe_key',''), NULLIF(p_payload->>'created_by','')::bigint)
    ON CONFLICT (tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING outbox_id INTO v_id;
    IF v_id IS NULL THEN
        RETURN jsonb_build_object('result_code',0,'message','Duplicate','data',jsonb_build_object('outbox_id',NULL,'duplicate',true));
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Queued','data',jsonb_build_object('outbox_id',v_id,'duplicate',false));
END; $$;

-- Payload: {outbox_id, status, provider?, provider_ref?, error?}
CREATE OR REPLACE FUNCTION core.fn_outbox_mark(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_status text := p_payload->>'status';
BEGIN
    IF v_status NOT IN ('Pending','Sent','Failed','Skipped') THEN
        RETURN jsonb_build_object('result_code',3,'message','Invalid status','data',NULL);
    END IF;
    UPDATE core.message_outbox
       SET status = v_status, provider = COALESCE(NULLIF(p_payload->>'provider',''), provider),
           provider_ref = COALESCE(NULLIF(p_payload->>'provider_ref',''), provider_ref),
           error = CASE WHEN v_status = 'Sent' THEN NULL ELSE left(NULLIF(p_payload->>'error',''),500) END,
           sent_at = CASE WHEN v_status = 'Sent' THEN now() ELSE sent_at END
     WHERE outbox_id = (p_payload->>'outbox_id')::bigint AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Message not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION core.fn_outbox_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT to_jsonb(o) - 'tenant_id' INTO v FROM core.message_outbox o
     WHERE o.outbox_id = (p_payload->>'outbox_id')::bigint AND o.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Message not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Payload: {category?, status?, search?, page?, page_size?}
CREATE OR REPLACE FUNCTION core.fn_outbox_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_cat text := NULLIF(p_payload->>'category',''); v_status text := NULLIF(p_payload->>'status','');
        v_search text := lower(COALESCE(p_payload->>'search',''));
        v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
        v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,15),1),100);
        v_total bigint; v_items jsonb; v_stats jsonb;
BEGIN
    SELECT count(*) INTO v_total FROM core.message_outbox o
     WHERE o.tenant_id = p_tenant_id AND (v_cat IS NULL OR o.category = v_cat) AND (v_status IS NULL OR o.status = v_status)
       AND (v_search = '' OR lower(COALESCE(o.recipient_name,'')) LIKE '%'||v_search||'%' OR COALESCE(o.phone,'') LIKE '%'||v_search||'%'
            OR lower(o.body) LIKE '%'||v_search||'%');
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_items FROM (
        SELECT o.outbox_id, o.student_id, o.recipient_name, o.phone, o.category, o.body, o.status, o.provider,
               o.error, o.created_at, o.sent_at
          FROM core.message_outbox o
         WHERE o.tenant_id = p_tenant_id AND (v_cat IS NULL OR o.category = v_cat) AND (v_status IS NULL OR o.status = v_status)
           AND (v_search = '' OR lower(COALESCE(o.recipient_name,'')) LIKE '%'||v_search||'%' OR COALESCE(o.phone,'') LIKE '%'||v_search||'%'
                OR lower(o.body) LIKE '%'||v_search||'%')
         ORDER BY o.created_at DESC, o.outbox_id DESC LIMIT v_size OFFSET (v_page-1)*v_size) t;
    SELECT COALESCE(jsonb_object_agg(status, n),'{}'::jsonb) INTO v_stats FROM (
        SELECT status, count(*) n FROM core.message_outbox WHERE tenant_id = p_tenant_id GROUP BY status) s;
    RETURN jsonb_build_object('result_code',0,'message','Success',
        'data',jsonb_build_object('items',v_items,'total',v_total,'page',v_page,'page_size',v_size,'stats',v_stats));
END; $$;

-- =============================================================================
-- Context for building messages
-- =============================================================================
-- Guardian contact + class info for students. Payload: {student_ids?[], class_id?, section_id?, attend_date?}
-- With attend_date the row also carries this month's absent / marked day counts.
CREATE OR REPLACE FUNCTION academics.fn_notify_students(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_ids bigint[]; v_class bigint := NULLIF(p_payload->>'class_id','')::bigint;
        v_section bigint := NULLIF(p_payload->>'section_id','')::bigint;
        v_date date := NULLIF(p_payload->>'attend_date','')::date; v jsonb;
BEGIN
    IF jsonb_typeof(p_payload->'student_ids') = 'array' THEN
        SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'student_ids') x;
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v FROM (
        SELECT s.student_id, trim(s.first_name||' '||COALESCE(s.last_name,'')) AS student_name, s.admission_number,
               c.name AS class_name, sec.name AS section_name, s.guardian_name,
               COALESCE(NULLIF(s.guardian_phone,''), NULLIF(s.guardian_alt_phone,'')) AS phone,
               tn.name AS school_name,
               CASE WHEN v_date IS NULL THEN NULL ELSE
                 (SELECT count(*) FROM academics.attendance a WHERE a.tenant_id = s.tenant_id AND a.student_id = s.student_id
                     AND a.status = 'Absent' AND date_trunc('month',a.attend_date) = date_trunc('month',v_date)) END AS month_absent,
               CASE WHEN v_date IS NULL THEN NULL ELSE
                 (SELECT count(*) FROM academics.attendance a WHERE a.tenant_id = s.tenant_id AND a.student_id = s.student_id
                     AND date_trunc('month',a.attend_date) = date_trunc('month',v_date)) END AS month_marked
          FROM academics.student s
          JOIN core.tenant tn ON tn.tenant_id = s.tenant_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE s.tenant_id = p_tenant_id AND s.status = 'Active'
           AND (v_ids IS NULL OR s.student_id = ANY (v_ids))
           AND (v_class IS NULL OR s.class_id = v_class)
           AND (v_section IS NULL OR s.section_id = v_section)
         ORDER BY s.first_name, s.last_name) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Graded submission details. Payload: {submission_id}
CREATE OR REPLACE FUNCTION academics.fn_assignment_grade_ctx(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT jsonb_build_object('submission_id', sb.submission_id, 'student_id', sb.student_id, 'title', a.title,
             'subject_name', sub.name, 'max_marks', a.max_marks, 'marks', sb.marks, 'feedback', sb.feedback,
             'due_date', a.due_date, 'status', sb.status)
      INTO v
      FROM academics.assignment_submission sb
      JOIN academics.assignment a ON a.assignment_id = sb.assignment_id
      LEFT JOIN academics.subject sub ON sub.subject_id = a.subject_id
     WHERE sb.submission_id = (p_payload->>'submission_id')::bigint AND sb.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Submission not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- =============================================================================
-- School activities
-- =============================================================================
-- Payload: {ActivityId?, Title, Description?, ActivityType, StartDate, EndDate?, StartTime?, Venue?, ClassId?, ActorUserId}
CREATE OR REPLACE FUNCTION academics.fn_activity_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := NULLIF(p_payload->>'ActivityId','')::bigint; v_class bigint := NULLIF(p_payload->>'ClassId','')::bigint;
        v_owner integer; v_start date := NULLIF(p_payload->>'StartDate','')::date; v_end date := NULLIF(p_payload->>'EndDate','')::date;
BEGIN
    IF COALESCE(trim(p_payload->>'Title'),'') = '' OR v_start IS NULL THEN
        RETURN jsonb_build_object('result_code',3,'message','Title and start date are required','data',NULL);
    END IF;
    IF v_end IS NOT NULL AND v_end < v_start THEN
        RETURN jsonb_build_object('result_code',3,'message','End date cannot be before the start date','data',NULL);
    END IF;
    IF v_class IS NOT NULL AND NOT EXISTS (SELECT 1 FROM academics.school_class WHERE class_id = v_class AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',8,'message','Invalid class for tenant','data',NULL);
    END IF;
    IF v_id IS NULL THEN
        INSERT INTO academics.school_activity (tenant_id, title, description, activity_type, start_date, end_date, start_time, venue, class_id, created_by)
        VALUES (p_tenant_id, trim(p_payload->>'Title'), NULLIF(p_payload->>'Description',''),
                COALESCE(NULLIF(p_payload->>'ActivityType',''),'Event'), v_start, v_end,
                NULLIF(p_payload->>'StartTime','')::time, NULLIF(p_payload->>'Venue',''), v_class, NULLIF(p_payload->>'ActorUserId','')::bigint)
        RETURNING activity_id INTO v_id;
    ELSE
        SELECT tenant_id INTO v_owner FROM academics.school_activity WHERE activity_id = v_id;
        IF v_owner IS NULL OR v_owner <> p_tenant_id THEN
            RETURN jsonb_build_object('result_code',4,'message','Activity not found','data',NULL);
        END IF;
        UPDATE academics.school_activity SET title = trim(p_payload->>'Title'), description = NULLIF(p_payload->>'Description',''),
               activity_type = COALESCE(NULLIF(p_payload->>'ActivityType',''), activity_type), start_date = v_start, end_date = v_end,
               start_time = NULLIF(p_payload->>'StartTime','')::time, venue = NULLIF(p_payload->>'Venue',''),
               class_id = v_class, updated_at = now()
         WHERE activity_id = v_id AND tenant_id = p_tenant_id;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Saved','data',jsonb_build_object('activity_id',v_id));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {scope? ('upcoming'|'past'|null), type?, search?}
CREATE OR REPLACE FUNCTION academics.fn_activity_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_scope text := NULLIF(p_payload->>'scope',''); v_type text := NULLIF(p_payload->>'type','');
        v_search text := lower(COALESCE(p_payload->>'search','')); v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v FROM (
        SELECT a.activity_id, a.title, a.description, a.activity_type, a.start_date, a.end_date, a.start_time::text AS start_time,
               a.venue, a.class_id, c.name AS class_name, a.notified_at, a.notified_count, a.created_at
          FROM academics.school_activity a LEFT JOIN academics.school_class c ON c.class_id = a.class_id
         WHERE a.tenant_id = p_tenant_id
           AND (v_type IS NULL OR a.activity_type = v_type)
           AND (v_scope IS NULL OR (v_scope = 'upcoming' AND COALESCE(a.end_date,a.start_date) >= current_date)
                                OR (v_scope = 'past' AND COALESCE(a.end_date,a.start_date) < current_date))
           AND (v_search = '' OR lower(a.title) LIKE '%'||v_search||'%' OR lower(COALESCE(a.venue,'')) LIKE '%'||v_search||'%')
         ORDER BY CASE WHEN v_scope = 'past' THEN NULL ELSE a.start_date END ASC, a.start_date DESC) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_activity_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT jsonb_build_object('activity_id', a.activity_id, 'title', a.title, 'description', a.description,
             'activity_type', a.activity_type, 'start_date', a.start_date, 'end_date', a.end_date,
             'start_time', a.start_time::text, 'venue', a.venue, 'class_id', a.class_id, 'class_name', c.name,
             'notified_at', a.notified_at, 'notified_count', a.notified_count)
      INTO v FROM academics.school_activity a LEFT JOIN academics.school_class c ON c.class_id = a.class_id
     WHERE a.activity_id = (p_payload->>'activity_id')::bigint AND a.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Activity not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

CREATE OR REPLACE FUNCTION academics.fn_activity_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM academics.school_activity WHERE activity_id = (p_payload->>'activity_id')::bigint AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Activity not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',NULL);
END; $$;

-- Payload: {activity_id, count}
CREATE OR REPLACE FUNCTION academics.fn_activity_mark_notified(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE academics.school_activity SET notified_at = now(), notified_count = COALESCE(NULLIF(p_payload->>'count','')::int,0)
     WHERE activity_id = (p_payload->>'activity_id')::bigint AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;
