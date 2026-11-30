-- =============================================================================
-- EduNestIO :: Module — Fees: online payment, pay links, bulk generate, reports
-- (32_fees_online_and_reports.sql)
--   * finance.payment_order : an online payment attempt (gateway order) that,
--     once verified, is converted into a normal receipt via fn_payment_record.
--   * finance.pay_link      : unguessable token sent to a guardian so they can
--     open the school's pay page from WhatsApp without logging in.
--   * Bulk "generate fees" from fee structures, edit/waive/delete a demand,
--     student search with balances, payments list, receipt detail, overview KPIs.
--   * Student/Guardian self-service permission 'fee.self'.
-- Idempotent. Apply after module 13 (fees) and 25 (student portal).
-- =============================================================================

-- ---- Tables -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS finance.payment_order (
    order_id            bigserial    PRIMARY KEY,
    tenant_id           integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    student_id          bigint       NOT NULL REFERENCES academics.student(student_id) ON DELETE CASCADE,
    amount              numeric(12,2) NOT NULL CHECK (amount > 0),
    status              varchar(20)  NOT NULL DEFAULT 'Created',   -- Created|Paid|Failed
    provider            varchar(30)  NOT NULL DEFAULT 'Mock',
    provider_order_id   varchar(100) NULL,
    provider_payment_id varchar(100) NULL,
    source              varchar(20)  NOT NULL DEFAULT 'Portal',    -- Portal|PayLink
    payment_id          bigint       NULL REFERENCES finance.payment(payment_id) ON DELETE SET NULL,
    created_by          bigint       NULL,
    created_at          timestamptz  NOT NULL DEFAULT now(),
    paid_at             timestamptz  NULL,
    failure_reason      varchar(300) NULL,
    CONSTRAINT ck_payment_order_status CHECK (status IN ('Created','Paid','Failed'))
);
CREATE INDEX IF NOT EXISTS ix_payment_order_student ON finance.payment_order (tenant_id, student_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_order_provider ON finance.payment_order (provider, provider_order_id)
    WHERE provider_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS finance.pay_link (
    link_id     bigserial    PRIMARY KEY,
    tenant_id   integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE RESTRICT,
    student_id  bigint       NOT NULL REFERENCES academics.student(student_id) ON DELETE CASCADE,
    token       varchar(80)  NOT NULL,
    expires_at  timestamptz  NOT NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_pay_link_token UNIQUE (token)
);
CREATE INDEX IF NOT EXISTS ix_pay_link_student ON finance.pay_link (tenant_id, student_id, expires_at DESC);

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('fee.self', 'Fees', 'View and pay own fees (student / guardian portal)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Student','Guardian') AND p.code = 'fee.self'
ON CONFLICT DO NOTHING;

-- =============================================================================
-- Fee structure delete / demand edit / delete / bulk generate
-- =============================================================================
CREATE OR REPLACE FUNCTION finance.fn_fee_structure_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'FeeStructureId')::bigint; v_owner integer;
BEGIN
    SELECT tenant_id INTO v_owner FROM finance.fee_structure WHERE fee_structure_id = v_id;
    IF v_owner IS NULL OR v_owner <> p_tenant_id THEN
        RETURN jsonb_build_object('result_code',4,'message','Fee structure not found','data',NULL);
    END IF;
    DELETE FROM finance.fee_structure WHERE fee_structure_id = v_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',jsonb_build_object('fee_structure_id',v_id));
END; $$;

-- Edit a student's demand. Payload: {FeeAssignmentId, Discount?, DueDate?, Note?, Waive?}
CREATE OR REPLACE FUNCTION finance.fn_fee_assignment_update(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'FeeAssignmentId')::bigint; v_fa finance.fee_assignment%ROWTYPE;
        v_discount numeric(12,2); v_status text; v_waive boolean := COALESCE((p_payload->>'Waive')::boolean,false);
BEGIN
    SELECT * INTO v_fa FROM finance.fee_assignment WHERE fee_assignment_id = v_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Fee demand not found','data',NULL); END IF;

    IF v_waive THEN
        v_discount := v_fa.amount - v_fa.paid;
    ELSE
        v_discount := COALESCE(NULLIF(p_payload->>'Discount','')::numeric, v_fa.discount);
    END IF;
    IF v_discount < 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Discount cannot be negative','data',NULL);
    END IF;
    IF v_fa.amount - v_discount < v_fa.paid THEN
        RETURN jsonb_build_object('result_code',3,'message','Discount cannot exceed the unpaid amount','data',NULL);
    END IF;

    v_status := CASE WHEN v_fa.amount - v_discount - v_fa.paid <= 0 THEN (CASE WHEN v_fa.paid > 0 THEN 'Paid' ELSE 'Waived' END)
                     WHEN v_fa.paid > 0 THEN 'Partial' ELSE 'Pending' END;

    UPDATE finance.fee_assignment
       SET discount = v_discount, status = v_status,
           due_date = CASE WHEN p_payload ? 'DueDate' THEN NULLIF(p_payload->>'DueDate','')::date ELSE due_date END,
           note     = CASE WHEN p_payload ? 'Note' THEN NULLIF(p_payload->>'Note','') ELSE note END,
           updated_at = now()
     WHERE fee_assignment_id = v_id;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',jsonb_build_object('fee_assignment_id',v_id,'status',v_status));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION finance.fn_fee_assignment_delete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'FeeAssignmentId')::bigint; v_fa finance.fee_assignment%ROWTYPE;
BEGIN
    SELECT * INTO v_fa FROM finance.fee_assignment WHERE fee_assignment_id = v_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Fee demand not found','data',NULL); END IF;
    IF v_fa.paid > 0 OR EXISTS (SELECT 1 FROM finance.payment_allocation WHERE fee_assignment_id = v_id) THEN
        RETURN jsonb_build_object('result_code',3,'message','A demand with payments cannot be deleted. Reverse the payments or waive it instead.','data',NULL);
    END IF;
    DELETE FROM finance.fee_assignment WHERE fee_assignment_id = v_id AND tenant_id = p_tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Deleted','data',jsonb_build_object('fee_assignment_id',v_id));
END; $$;

-- Generate demands for every active student of a class from the fee structures.
-- Payload: {ClassId, SectionId?, DueDate?, Label?, FeeStructureIds?[], ActorUserId}
-- Skips a student+head+label+due-date that already exists, so it is safe to re-run.
CREATE OR REPLACE FUNCTION finance.fn_fee_generate(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_class bigint := NULLIF(p_payload->>'ClassId','')::bigint;
        v_section bigint := NULLIF(p_payload->>'SectionId','')::bigint;
        v_due date := NULLIF(p_payload->>'DueDate','')::date;
        v_label text := NULLIF(p_payload->>'Label','');
        v_actor bigint := NULLIF(p_payload->>'ActorUserId','')::bigint;
        v_ids bigint[]; v_created integer := 0; v_skipped integer := 0; v_students integer; v_rows integer;
        v_s record; v_fs record;
BEGIN
    IF v_class IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Class is required','data',NULL); END IF;
    IF NOT EXISTS (SELECT 1 FROM academics.school_class WHERE class_id = v_class AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',4,'message','Class not found','data',NULL);
    END IF;
    IF jsonb_typeof(p_payload->'FeeStructureIds') = 'array' AND jsonb_array_length(p_payload->'FeeStructureIds') > 0 THEN
        SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'FeeStructureIds') x;
    END IF;

    SELECT count(*) INTO v_students FROM academics.student
     WHERE tenant_id = p_tenant_id AND class_id = v_class AND status = 'Active'
       AND (v_section IS NULL OR section_id = v_section);

    FOR v_fs IN
        SELECT fs.fee_structure_id, fs.fee_head_id, fs.amount FROM finance.fee_structure fs
          JOIN finance.fee_head fh ON fh.fee_head_id = fs.fee_head_id AND fh.is_active
         WHERE fs.tenant_id = p_tenant_id AND (fs.class_id = v_class OR fs.class_id IS NULL)
           AND (v_ids IS NULL OR fs.fee_structure_id = ANY (v_ids))
    LOOP
        FOR v_s IN SELECT student_id FROM academics.student
                    WHERE tenant_id = p_tenant_id AND class_id = v_class AND status = 'Active'
                      AND (v_section IS NULL OR section_id = v_section)
        LOOP
            IF EXISTS (SELECT 1 FROM finance.fee_assignment fa
                        WHERE fa.tenant_id = p_tenant_id AND fa.student_id = v_s.student_id AND fa.fee_head_id = v_fs.fee_head_id
                          AND COALESCE(fa.note,'') = COALESCE(v_label,'') AND fa.due_date IS NOT DISTINCT FROM v_due) THEN
                v_skipped := v_skipped + 1;
            ELSE
                INSERT INTO finance.fee_assignment (tenant_id, student_id, fee_head_id, amount, discount, due_date, note, created_by)
                VALUES (p_tenant_id, v_s.student_id, v_fs.fee_head_id, v_fs.amount, 0, v_due, v_label, v_actor);
                v_created := v_created + 1;
            END IF;
        END LOOP;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Generated',
        'data',jsonb_build_object('created',v_created,'skipped',v_skipped,'students',v_students));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Student fee ledger (REPLACE of module 13): adds currency and the student's name/class.
CREATE OR REPLACE FUNCTION finance.fn_fee_ledger(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_student bigint := (p_payload->>'student_id')::bigint; v_items jsonb;
        v_total numeric(12,2); v_paid numeric(12,2); v_balance numeric(12,2); v_info jsonb;
BEGIN
    SELECT jsonb_build_object('student_name', trim(s.first_name||' '||COALESCE(s.last_name,'')), 'admission_number', s.admission_number,
             'class_name', c.name, 'section_name', sec.name, 'guardian_name', s.guardian_name, 'guardian_phone', s.guardian_phone,
             'currency_code', t.currency_code)
      INTO v_info
      FROM academics.student s JOIN core.tenant t ON t.tenant_id = s.tenant_id
      LEFT JOIN academics.school_class c ON c.class_id = s.class_id
      LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
     WHERE s.student_id = v_student AND s.tenant_id = p_tenant_id;
    IF v_info IS NULL THEN
        RETURN jsonb_build_object('result_code',4,'message','Student not found','data',NULL);
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at),'[]'::jsonb) INTO v_items FROM (
        SELECT fa.fee_assignment_id, fh.name AS fee_head_name, fa.amount, fa.discount, fa.paid,
               (fa.amount - fa.discount - fa.paid) AS balance, fa.due_date, fa.status, fa.note, fa.created_at,
               (fa.due_date IS NOT NULL AND fa.due_date < current_date AND fa.amount - fa.discount - fa.paid > 0) AS overdue
          FROM finance.fee_assignment fa JOIN finance.fee_head fh ON fh.fee_head_id=fa.fee_head_id
         WHERE fa.tenant_id=p_tenant_id AND fa.student_id=v_student) t;
    SELECT COALESCE(sum(amount-discount),0), COALESCE(sum(paid),0), COALESCE(sum(GREATEST(amount-discount-paid,0)),0)
      INTO v_total, v_paid, v_balance
      FROM finance.fee_assignment WHERE tenant_id=p_tenant_id AND student_id=v_student;
    RETURN jsonb_build_object('result_code',0,'message','Success',
        'data', v_info || jsonb_build_object('items',v_items,'net_total',v_total,'paid_total',v_paid,'balance',v_balance));
END; $$;
-- =============================================================================
-- Collect screen helpers + reports
-- =============================================================================
-- Student search with outstanding balance. Payload: {search?, class_id?}
CREATE OR REPLACE FUNCTION finance.fn_fee_student_search(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_class bigint := NULLIF(p_payload->>'class_id','')::bigint; v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.first_name, t.last_name),'[]'::jsonb) INTO v FROM (
        SELECT s.student_id, s.admission_number, s.roll_number, s.first_name, s.last_name,
               c.name AS class_name, sec.name AS section_name, s.guardian_name, s.guardian_phone,
               COALESCE((SELECT sum(GREATEST(fa.amount-fa.discount-fa.paid,0)) FROM finance.fee_assignment fa
                          WHERE fa.tenant_id = p_tenant_id AND fa.student_id = s.student_id),0) AS balance
          FROM academics.student s
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE s.tenant_id = p_tenant_id AND s.status = 'Active'
           AND (v_class IS NULL OR s.class_id = v_class)
           AND (v_search = '' OR lower(s.first_name||' '||COALESCE(s.last_name,'')) LIKE '%'||v_search||'%'
                OR lower(s.admission_number) LIKE '%'||v_search||'%'
                OR lower(COALESCE(s.roll_number,'')) = v_search
                OR COALESCE(s.guardian_phone,'') LIKE '%'||v_search||'%')
         ORDER BY s.first_name, s.last_name LIMIT 20) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Defaulters (REPLACE): adds guardian contact, section, overdue amount, oldest due date.
CREATE OR REPLACE FUNCTION finance.fn_fee_defaulters(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_class bigint := NULLIF(p_payload->>'class_id','')::bigint; v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.balance DESC),'[]'::jsonb) INTO v FROM (
        SELECT s.student_id, s.admission_number, s.first_name, s.last_name, c.name AS class_name, sec.name AS section_name,
               s.guardian_name, s.guardian_phone,
               sum(fa.amount-fa.discount-fa.paid) AS balance,
               COALESCE(sum(fa.amount-fa.discount-fa.paid) FILTER (WHERE fa.due_date < current_date),0) AS overdue,
               min(fa.due_date) FILTER (WHERE fa.amount-fa.discount-fa.paid > 0) AS oldest_due
          FROM finance.fee_assignment fa
          JOIN academics.student s ON s.student_id = fa.student_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE fa.tenant_id = p_tenant_id AND fa.status IN ('Pending','Partial')
           AND (v_class IS NULL OR s.class_id = v_class)
         GROUP BY s.student_id, s.admission_number, s.first_name, s.last_name, c.name, sec.name, s.guardian_name, s.guardian_phone
        HAVING sum(fa.amount-fa.discount-fa.paid) > 0) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Dashboard-style fee KPIs. Payload: {}
CREATE OR REPLACE FUNCTION finance.fn_fee_overview(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_demand numeric; v_paid numeric; v_pending numeric; v_overdue numeric; v_def bigint;
        v_today numeric; v_month numeric; v_trend jsonb; v_modes jsonb; v_recent jsonb; v_classes jsonb;
BEGIN
    SELECT COALESCE(sum(amount-discount),0), COALESCE(sum(paid),0),
           COALESCE(sum(GREATEST(amount-discount-paid,0)),0),
           COALESCE(sum(GREATEST(amount-discount-paid,0)) FILTER (WHERE due_date < current_date),0),
           count(DISTINCT student_id) FILTER (WHERE amount-discount-paid > 0)
      INTO v_demand, v_paid, v_pending, v_overdue, v_def
      FROM finance.fee_assignment WHERE tenant_id = p_tenant_id;

    SELECT COALESCE(sum(amount) FILTER (WHERE paid_at::date = current_date),0),
           COALESCE(sum(amount) FILTER (WHERE date_trunc('month',paid_at) = date_trunc('month',now())),0)
      INTO v_today, v_month FROM finance.payment WHERE tenant_id = p_tenant_id AND reversed = false;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('month', to_char(m,'Mon'), 'amount', COALESCE(x.amt,0)) ORDER BY m),'[]'::jsonb)
      INTO v_trend
      FROM generate_series(date_trunc('month',now()) - interval '5 months', date_trunc('month',now()), interval '1 month') m
      LEFT JOIN (SELECT date_trunc('month',paid_at)::date mm, sum(amount) amt FROM finance.payment
                  WHERE tenant_id = p_tenant_id AND reversed = false GROUP BY 1) x ON x.mm = m::date;

    SELECT COALESCE(jsonb_object_agg(mode, amt),'{}'::jsonb) INTO v_modes FROM (
        SELECT mode, sum(amount) amt FROM finance.payment
         WHERE tenant_id = p_tenant_id AND reversed = false AND date_trunc('month',paid_at) = date_trunc('month',now())
         GROUP BY mode) s;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_recent FROM (
        SELECT p.payment_id, p.receipt_number, p.amount, p.mode, p.paid_at, p.reversed,
               s.first_name, s.last_name, c.name AS class_name
          FROM finance.payment p JOIN academics.student s ON s.student_id = p.student_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
         WHERE p.tenant_id = p_tenant_id ORDER BY p.paid_at DESC LIMIT 8) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_classes FROM (
        SELECT COALESCE(c.name,'Unassigned') AS class_name, sum(fa.amount-fa.discount-fa.paid) AS pending
          FROM finance.fee_assignment fa JOIN academics.student s ON s.student_id = fa.student_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
         WHERE fa.tenant_id = p_tenant_id AND fa.amount-fa.discount-fa.paid > 0
         GROUP BY c.name ORDER BY 2 DESC LIMIT 6) t;

    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'currency_code',(SELECT currency_code FROM core.tenant WHERE tenant_id = p_tenant_id),'total_demand',v_demand,'total_collected',v_paid,'total_pending',v_pending,'total_overdue',v_overdue,
        'defaulter_count',v_def,'collected_today',v_today,'collected_month',v_month,
        'collection_rate', CASE WHEN v_demand > 0 THEN round(v_paid / v_demand * 100, 1) ELSE 0 END,
        'trend',v_trend,'by_mode',v_modes,'recent',v_recent,'pending_by_class',v_classes));
END; $$;

-- Paged payments list. Payload: {search?, mode?, from?, to?, state? ('Active'|'Reversed'), page?, page_size?}
CREATE OR REPLACE FUNCTION finance.fn_payment_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_search text := lower(COALESCE(p_payload->>'search','')); v_mode text := NULLIF(p_payload->>'mode','');
        v_from date := NULLIF(p_payload->>'from','')::date; v_to date := NULLIF(p_payload->>'to','')::date;
        v_state text := NULLIF(p_payload->>'state','');
        v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
        v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,15),1),100);
        v_total bigint; v_items jsonb;
BEGIN
    SELECT count(*) INTO v_total
      FROM finance.payment p JOIN academics.student s ON s.student_id = p.student_id
     WHERE p.tenant_id = p_tenant_id
       AND (v_mode IS NULL OR p.mode = v_mode)
       AND (v_from IS NULL OR p.paid_at::date >= v_from) AND (v_to IS NULL OR p.paid_at::date <= v_to)
       AND (v_state IS NULL OR (v_state = 'Reversed') = p.reversed)
       AND (v_search = '' OR lower(p.receipt_number) LIKE '%'||v_search||'%'
            OR lower(s.first_name||' '||COALESCE(s.last_name,'')) LIKE '%'||v_search||'%'
            OR lower(s.admission_number) LIKE '%'||v_search||'%');

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_items FROM (
        SELECT p.payment_id, p.receipt_number, p.student_id, s.admission_number, s.first_name, s.last_name,
               c.name AS class_name, p.amount, p.mode, p.reference, p.paid_at, p.reversed, p.reversed_reason
          FROM finance.payment p JOIN academics.student s ON s.student_id = p.student_id
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
         WHERE p.tenant_id = p_tenant_id
           AND (v_mode IS NULL OR p.mode = v_mode)
           AND (v_from IS NULL OR p.paid_at::date >= v_from) AND (v_to IS NULL OR p.paid_at::date <= v_to)
           AND (v_state IS NULL OR (v_state = 'Reversed') = p.reversed)
           AND (v_search = '' OR lower(p.receipt_number) LIKE '%'||v_search||'%'
                OR lower(s.first_name||' '||COALESCE(s.last_name,'')) LIKE '%'||v_search||'%'
                OR lower(s.admission_number) LIKE '%'||v_search||'%')
         ORDER BY p.paid_at DESC, p.payment_id DESC
         LIMIT v_size OFFSET (v_page-1)*v_size) t;
    RETURN jsonb_build_object('result_code',0,'message','Success',
        'data',jsonb_build_object('items',v_items,'total',v_total,'page',v_page,'page_size',v_size));
END; $$;

-- A student's own payments. Payload: {student_id}
CREATE OR REPLACE FUNCTION finance.fn_payment_by_student(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v FROM (
        SELECT payment_id, receipt_number, amount, mode, reference, paid_at, reversed
          FROM finance.payment
         WHERE tenant_id = p_tenant_id AND student_id = (p_payload->>'student_id')::bigint
         ORDER BY paid_at DESC LIMIT 100) t;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items',v));
END; $$;

-- Full receipt. Payload: {payment_id}
CREATE OR REPLACE FUNCTION finance.fn_payment_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint := (p_payload->>'payment_id')::bigint; v jsonb;
BEGIN
    SELECT jsonb_build_object(
             'payment_id', p.payment_id, 'receipt_number', p.receipt_number, 'student_id', p.student_id,
             'amount', p.amount, 'mode', p.mode, 'reference', p.reference, 'paid_at', p.paid_at,
             'reversed', p.reversed, 'reversed_reason', p.reversed_reason,
             'school_name', t.name, 'currency_code', t.currency_code,
             'student_name', trim(s.first_name||' '||COALESCE(s.last_name,'')), 'admission_number', s.admission_number,
             'class_name', c.name, 'section_name', sec.name, 'guardian_name', s.guardian_name,
             'balance', COALESCE((SELECT sum(GREATEST(fa.amount-fa.discount-fa.paid,0)) FROM finance.fee_assignment fa
                                   WHERE fa.tenant_id = p.tenant_id AND fa.student_id = p.student_id),0),
             'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('fee_head_name', fh.name, 'note', fa.note, 'amount', pa.amount) ORDER BY pa.allocation_id)
                                  FROM finance.payment_allocation pa
                                  JOIN finance.fee_assignment fa ON fa.fee_assignment_id = pa.fee_assignment_id
                                  JOIN finance.fee_head fh ON fh.fee_head_id = fa.fee_head_id
                                 WHERE pa.payment_id = p.payment_id),'[]'::jsonb))
      INTO v
      FROM finance.payment p
      JOIN core.tenant t ON t.tenant_id = p.tenant_id
      JOIN academics.student s ON s.student_id = p.student_id
      LEFT JOIN academics.school_class c ON c.class_id = s.class_id
      LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
     WHERE p.payment_id = v_id AND p.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Receipt not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- =============================================================================
-- Online payment orders
-- =============================================================================
-- Create an order for a student. Amount defaults to the full balance and may never
-- exceed it. Payload: {student_id, amount?, provider, source, created_by?}
CREATE OR REPLACE FUNCTION finance.fn_order_create(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_sid bigint := (p_payload->>'student_id')::bigint; v_balance numeric(12,2); v_amount numeric(12,2);
        v_id bigint; v_name text; v_school text; v_currency text;
BEGIN
    SELECT trim(s.first_name||' '||COALESCE(s.last_name,'')), t.name, t.currency_code INTO v_name, v_school, v_currency
      FROM academics.student s JOIN core.tenant t ON t.tenant_id = s.tenant_id
     WHERE s.student_id = v_sid AND s.tenant_id = p_tenant_id;
    IF v_name IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Student not found','data',NULL); END IF;

    SELECT COALESCE(sum(GREATEST(amount-discount-paid,0)),0) INTO v_balance
      FROM finance.fee_assignment WHERE tenant_id = p_tenant_id AND student_id = v_sid;
    IF v_balance <= 0 THEN RETURN jsonb_build_object('result_code',3,'message','No fees are due.','data',NULL); END IF;

    v_amount := COALESCE(NULLIF(p_payload->>'amount','')::numeric, v_balance);
    IF v_amount < 1 THEN RETURN jsonb_build_object('result_code',3,'message','Minimum online payment is 1.00','data',NULL); END IF;
    IF v_amount > v_balance THEN
        RETURN jsonb_build_object('result_code',3,'message','Amount cannot exceed the outstanding balance of '||v_balance,'data',NULL);
    END IF;

    INSERT INTO finance.payment_order (tenant_id, student_id, amount, provider, source, created_by)
    VALUES (p_tenant_id, v_sid, round(v_amount,2), COALESCE(NULLIF(p_payload->>'provider',''),'Mock'),
            COALESCE(NULLIF(p_payload->>'source',''),'Portal'), NULLIF(p_payload->>'created_by','')::bigint)
    RETURNING order_id INTO v_id;
    RETURN jsonb_build_object('result_code',0,'message','Order created','data',jsonb_build_object(
        'order_id',v_id,'amount',round(v_amount,2),'balance',v_balance,'student_name',v_name,
        'school_name',v_school,'currency_code',v_currency));
END; $$;

-- Store the gateway's order id. Payload: {order_id, provider_order_id}
CREATE OR REPLACE FUNCTION finance.fn_order_attach(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE finance.payment_order SET provider_order_id = NULLIF(p_payload->>'provider_order_id','')
     WHERE order_id = (p_payload->>'order_id')::bigint AND tenant_id = p_tenant_id AND status = 'Created';
    RETURN jsonb_build_object('result_code',0,'message','Success','data',NULL);
END; $$;

-- Read an order (tenant + student checked by the caller). Payload: {order_id}
CREATE OR REPLACE FUNCTION finance.fn_order_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
    SELECT to_jsonb(o) - 'tenant_id' INTO v FROM finance.payment_order o
     WHERE o.order_id = (p_payload->>'order_id')::bigint AND o.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code',4,'message','Order not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Complete a verified order: books the receipt exactly once (idempotent on retry).
-- Payload: {order_id, provider_payment_id}
CREATE OR REPLACE FUNCTION finance.fn_order_complete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_o finance.payment_order%ROWTYPE; v_res jsonb; v_receipt text; v_pid bigint;
BEGIN
    SELECT * INTO v_o FROM finance.payment_order
     WHERE order_id = (p_payload->>'order_id')::bigint AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Order not found','data',NULL); END IF;

    IF v_o.status = 'Paid' THEN
        SELECT receipt_number INTO v_receipt FROM finance.payment WHERE payment_id = v_o.payment_id;
        RETURN jsonb_build_object('result_code',0,'message','Already paid','data',jsonb_build_object(
            'payment_id',v_o.payment_id,'receipt_number',v_receipt,'amount',v_o.amount,'already',true));
    END IF;
    IF v_o.status <> 'Created' THEN
        RETURN jsonb_build_object('result_code',3,'message','This payment attempt is closed. Please start again.','data',NULL);
    END IF;

    v_res := finance.fn_payment_record(p_tenant_id, jsonb_build_object(
        'StudentId', v_o.student_id, 'Amount', v_o.amount, 'Mode', 'Online',
        'Reference', COALESCE(p_payload->>'provider_payment_id', v_o.provider_order_id),
        'ActorUserId', v_o.created_by));
    IF (v_res->>'result_code')::int <> 0 THEN RETURN v_res; END IF;

    v_pid := (v_res->'data'->>'payment_id')::bigint;
    UPDATE finance.payment_order
       SET status = 'Paid', paid_at = now(), payment_id = v_pid,
           provider_payment_id = NULLIF(p_payload->>'provider_payment_id','')
     WHERE order_id = v_o.order_id;
    RETURN jsonb_build_object('result_code',0,'message','Payment successful','data',jsonb_build_object(
        'payment_id',v_pid,'receipt_number',v_res->'data'->>'receipt_number','amount',v_o.amount,'already',false));
END; $$;

-- Mark a created order as failed. Payload: {order_id, reason?}
CREATE OR REPLACE FUNCTION finance.fn_order_fail(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE finance.payment_order SET status = 'Failed', failure_reason = left(NULLIF(p_payload->>'reason',''),300)
     WHERE order_id = (p_payload->>'order_id')::bigint AND tenant_id = p_tenant_id AND status = 'Created';
    RETURN jsonb_build_object('result_code',0,'message','Success','data',NULL);
END; $$;

-- =============================================================================
-- Pay links (guardian pays from a WhatsApp message without logging in)
-- =============================================================================
-- Issue (or reuse an unexpired) link. Payload: {student_id, days?}
CREATE OR REPLACE FUNCTION finance.fn_paylink_issue(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_sid bigint := (p_payload->>'student_id')::bigint; v_days int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'days','')::int,30),1),180);
        v_token text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM academics.student WHERE student_id = v_sid AND tenant_id = p_tenant_id) THEN
        RETURN jsonb_build_object('result_code',4,'message','Student not found','data',NULL);
    END IF;
    SELECT token INTO v_token FROM finance.pay_link
     WHERE tenant_id = p_tenant_id AND student_id = v_sid AND expires_at > now() + interval '3 days'
     ORDER BY expires_at DESC LIMIT 1;
    IF v_token IS NULL THEN
        v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
        INSERT INTO finance.pay_link (tenant_id, student_id, token, expires_at)
        VALUES (p_tenant_id, v_sid, v_token, now() + make_interval(days => v_days));
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('token',v_token));
END; $$;

-- Public lookup by token (tenant argument ignored). Payload: {token}
CREATE OR REPLACE FUNCTION finance.fn_paylink_info(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_l finance.pay_link%ROWTYPE; v_ledger jsonb; v jsonb; v_pay jsonb;
BEGIN
    SELECT * INTO v_l FROM finance.pay_link WHERE token = COALESCE(p_payload->>'token','') AND expires_at > now();
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','This payment link is invalid or has expired.','data',NULL); END IF;

    v_ledger := finance.fn_fee_ledger(v_l.tenant_id, jsonb_build_object('student_id', v_l.student_id))->'data';
    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_pay FROM (
        SELECT payment_id, receipt_number, amount, mode, paid_at FROM finance.payment
         WHERE tenant_id = v_l.tenant_id AND student_id = v_l.student_id AND reversed = false
         ORDER BY paid_at DESC LIMIT 5) t;

    SELECT jsonb_build_object('tenant_id', v_l.tenant_id, 'student_id', v_l.student_id,
             'school_name', t.name, 'currency_code', t.currency_code,
             'student_name', trim(s.first_name||' '||COALESCE(s.last_name,'')), 'admission_number', s.admission_number,
             'class_name', c.name, 'section_name', sec.name, 'guardian_name', s.guardian_name,
             'ledger', v_ledger, 'recent_payments', v_pay)
      INTO v
      FROM academics.student s JOIN core.tenant t ON t.tenant_id = s.tenant_id
      LEFT JOIN academics.school_class c ON c.class_id = s.class_id
      LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
     WHERE s.student_id = v_l.student_id;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;
