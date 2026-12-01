-- =============================================================================
-- EduNestIO :: Module - SaaS subscription billing (40_saas_billing.sql)
--
-- Platform-owner portal + school billing:
--   * billing.plan          dynamic plans (Monthly/Yearly, flat and/or per-student price,
--                           trial days, grace ("cooling") days)
--   * billing.subscription  one per school; copies plan prices so the owner can override
--   * billing.invoice       one per billing period (student count captured at issue time)
--   * billing.payment       online / offline payments + numbered receipts
--   * billing.notification  owner and school notifications (due, overdue, expired, paid)
-- Also: tenant enable/disable (login block), school onboarding, user enable/disable.
--
-- Period model: subscription.current_period_end is the last COVERED day (inclusive).
-- The next invoice covers [end+1, end+cycle] and is due on end+1. After the due date the
-- school is in "Grace" for grace_days, then "Expired" (restricted to the Billing page when
-- auto_restrict is on). Paying the invoice extends current_period_end.
-- Billing dates use the platform billing time zone (Asia/Kolkata).
-- Idempotent. Apply after module 39.
-- =============================================================================
CREATE SCHEMA IF NOT EXISTS billing;

ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS access_note varchar(300) NULL;

-- ---- Tables -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS billing.plan (
    plan_id           serial        PRIMARY KEY,
    code              varchar(40)   NOT NULL,
    name              varchar(120)  NOT NULL,
    description       varchar(500)  NULL,
    billing_cycle     varchar(10)   NOT NULL,
    base_price        numeric(12,2) NOT NULL DEFAULT 0,
    per_student_price numeric(12,2) NOT NULL DEFAULT 0,
    currency_code     varchar(3)    NOT NULL DEFAULT 'INR',
    trial_days        integer       NOT NULL DEFAULT 0,
    grace_days        integer       NOT NULL DEFAULT 7,
    is_active         boolean       NOT NULL DEFAULT true,
    sort_order        integer       NOT NULL DEFAULT 0,
    created_at        timestamptz   NOT NULL DEFAULT now(),
    updated_at        timestamptz   NULL,
    CONSTRAINT uq_billing_plan_code UNIQUE (code),
    CONSTRAINT ck_billing_plan_cycle CHECK (billing_cycle IN ('Monthly','Yearly')),
    CONSTRAINT ck_billing_plan_price CHECK (base_price >= 0 AND per_student_price >= 0),
    CONSTRAINT ck_billing_plan_days CHECK (trial_days BETWEEN 0 AND 365 AND grace_days BETWEEN 0 AND 90)
);

CREATE TABLE IF NOT EXISTS billing.subscription (
    subscription_id   serial        PRIMARY KEY,
    tenant_id         integer       NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    plan_id           integer       NULL REFERENCES billing.plan(plan_id) ON DELETE SET NULL,
    plan_name         varchar(120)  NOT NULL,
    billing_cycle     varchar(10)   NOT NULL,
    base_price        numeric(12,2) NOT NULL DEFAULT 0,
    per_student_price numeric(12,2) NOT NULL DEFAULT 0,
    discount_percent  numeric(5,2)  NOT NULL DEFAULT 0,
    currency_code     varchar(3)    NOT NULL DEFAULT 'INR',
    grace_days        integer       NOT NULL DEFAULT 7,
    auto_restrict     boolean       NOT NULL DEFAULT true,
    status            varchar(12)   NOT NULL DEFAULT 'Trial',   -- Trial|Active|Grace|Expired|Cancelled
    has_paid          boolean       NOT NULL DEFAULT false,
    start_date        date          NOT NULL,
    current_period_end date         NOT NULL,
    contact_name      varchar(150)  NULL,
    contact_phone     varchar(40)   NULL,
    contact_email     varchar(200)  NULL,
    notes             varchar(500)  NULL,
    cancelled_at      timestamptz   NULL,
    created_at        timestamptz   NOT NULL DEFAULT now(),
    updated_at        timestamptz   NULL,
    CONSTRAINT uq_billing_sub_tenant UNIQUE (tenant_id),
    CONSTRAINT ck_billing_sub_cycle CHECK (billing_cycle IN ('Monthly','Yearly')),
    CONSTRAINT ck_billing_sub_status CHECK (status IN ('Trial','Active','Grace','Expired','Cancelled')),
    CONSTRAINT ck_billing_sub_price CHECK (base_price >= 0 AND per_student_price >= 0 AND discount_percent BETWEEN 0 AND 100),
    CONSTRAINT ck_billing_sub_grace CHECK (grace_days BETWEEN 0 AND 90)
);

CREATE SEQUENCE IF NOT EXISTS billing.invoice_seq;
CREATE SEQUENCE IF NOT EXISTS billing.receipt_seq;

CREATE TABLE IF NOT EXISTS billing.invoice (
    invoice_id        bigserial     PRIMARY KEY,
    invoice_number    varchar(30)   NOT NULL,
    tenant_id         integer       NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    subscription_id   integer       NOT NULL REFERENCES billing.subscription(subscription_id) ON DELETE CASCADE,
    plan_name         varchar(120)  NOT NULL,
    billing_cycle     varchar(10)   NOT NULL,
    period_start      date          NOT NULL,
    period_end        date          NOT NULL,
    due_date          date          NOT NULL,
    student_count     integer       NOT NULL DEFAULT 0,
    base_amount       numeric(12,2) NOT NULL DEFAULT 0,
    per_student_price numeric(12,2) NOT NULL DEFAULT 0,
    student_amount    numeric(12,2) NOT NULL DEFAULT 0,
    discount_amount   numeric(12,2) NOT NULL DEFAULT 0,
    total_amount      numeric(12,2) NOT NULL,
    amount_paid       numeric(12,2) NOT NULL DEFAULT 0,
    currency_code     varchar(3)    NOT NULL DEFAULT 'INR',
    status            varchar(12)   NOT NULL DEFAULT 'Pending',  -- Pending|Partial|Paid|Cancelled
    pay_token         varchar(64)   NOT NULL,
    note              varchar(300)  NULL,
    issued_at         timestamptz   NOT NULL DEFAULT now(),
    paid_at           timestamptz   NULL,
    cancelled_at      timestamptz   NULL,
    CONSTRAINT uq_billing_invoice_number UNIQUE (invoice_number),
    CONSTRAINT uq_billing_invoice_token UNIQUE (pay_token),
    CONSTRAINT ck_billing_invoice_status CHECK (status IN ('Pending','Partial','Paid','Cancelled')),
    CONSTRAINT ck_billing_invoice_amounts CHECK (total_amount >= 0 AND amount_paid >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_invoice_period ON billing.invoice (subscription_id, period_start) WHERE status <> 'Cancelled';
CREATE INDEX IF NOT EXISTS ix_billing_invoice_tenant ON billing.invoice (tenant_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS ix_billing_invoice_open ON billing.invoice (status, due_date);

CREATE TABLE IF NOT EXISTS billing.payment (
    payment_id          bigserial     PRIMARY KEY,
    receipt_number      varchar(30)   NULL,
    tenant_id           integer       NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    invoice_id          bigint        NOT NULL REFERENCES billing.invoice(invoice_id) ON DELETE CASCADE,
    amount              numeric(12,2) NOT NULL,
    currency_code       varchar(3)    NOT NULL DEFAULT 'INR',
    method              varchar(20)   NOT NULL,       -- Online|Cash|BankTransfer|UPI|Cheque|Other
    status              varchar(10)   NOT NULL DEFAULT 'Created', -- Created|Success|Failed
    reference           varchar(120)  NULL,
    provider            varchar(20)   NULL,
    provider_order_id   varchar(80)   NULL,
    provider_payment_id varchar(80)   NULL,
    paid_on             timestamptz   NULL,
    note                varchar(300)  NULL,
    recorded_by         bigint        NULL,
    created_at          timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT ck_billing_payment_status CHECK (status IN ('Created','Success','Failed')),
    CONSTRAINT ck_billing_payment_method CHECK (method IN ('Online','Cash','BankTransfer','UPI','Cheque','Other')),
    CONSTRAINT ck_billing_payment_amount CHECK (amount > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_receipt ON billing.payment (receipt_number) WHERE receipt_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_provider_payment ON billing.payment (provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_billing_payment_tenant ON billing.payment (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_billing_payment_invoice ON billing.payment (invoice_id);

CREATE TABLE IF NOT EXISTS billing.notification (
    notification_id bigserial    PRIMARY KEY,
    tenant_id       integer      NOT NULL REFERENCES core.tenant(tenant_id) ON DELETE CASCADE,
    audience        varchar(10)  NOT NULL,   -- Owner | School
    kind            varchar(30)  NOT NULL,   -- InvoiceIssued|Expiring|Overdue|Expired|PaymentReceived|Extended|Disabled|Enabled
    severity        varchar(10)  NOT NULL DEFAULT 'info',  -- info|success|warning|danger
    title           varchar(200) NOT NULL,
    body            varchar(1000) NULL,
    invoice_id      bigint       NULL,
    dedupe_key      varchar(160) NULL,
    is_read         boolean      NOT NULL DEFAULT false,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_billing_notif_audience CHECK (audience IN ('Owner','School'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_notif_dedupe ON billing.notification (tenant_id, audience, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_billing_notif_aud ON billing.notification (audience, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_billing_notif_tenant ON billing.notification (tenant_id, audience, created_at DESC);

-- ---- Permissions ------------------------------------------------------------
INSERT INTO core.permission (code, module, description) VALUES
 ('billing.view', 'Billing', 'View the school''s subscription, invoices, payments and receipts'),
 ('billing.pay',  'Billing', 'Pay subscription invoices and update the billing contact')
ON CONFLICT (code) DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name = 'SchoolAdmin' AND p.code IN ('billing.view','billing.pay')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('Principal','Accountant') AND p.code = 'billing.view'
ON CONFLICT DO NOTHING;

-- ---- Default plans (only when the owner has not created any) ----------------
INSERT INTO billing.plan (code, name, description, billing_cycle, base_price, per_student_price, trial_days, grace_days, sort_order)
SELECT * FROM (VALUES
 ('PER-STUDENT-M', 'Per student - Monthly', 'Pay monthly for every active student.',  'Monthly',     0::numeric,   20::numeric, 14, 7, 1),
 ('PER-STUDENT-Y', 'Per student - Yearly',  'Pay yearly for every active student.',   'Yearly',      0::numeric,  200::numeric, 14, 15, 2),
 ('FLAT-M',        'Standard - Monthly',    'Fixed monthly price for the whole school.','Monthly', 4999::numeric,    0::numeric, 14, 7, 3),
 ('FLAT-Y',        'Standard - Yearly',     'Fixed yearly price for the whole school.', 'Yearly', 49999::numeric,    0::numeric, 14, 15, 4)
) v(code, name, description, billing_cycle, base_price, per_student_price, trial_days, grace_days, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM billing.plan);

-- =============================================================================
-- Helpers
-- =============================================================================
-- Billing "today" in the platform billing time zone.
CREATE OR REPLACE FUNCTION billing.fn_today() RETURNS date
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;

CREATE OR REPLACE FUNCTION billing.fn_period_end(p_start date, p_cycle text) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
    SELECT ((p_start + CASE WHEN p_cycle = 'Yearly' THEN interval '1 year' ELSE interval '1 month' END)::date - 1)
$$;

CREATE OR REPLACE FUNCTION billing.fn_student_count(p_tenant integer) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT count(*)::int FROM academics.student WHERE tenant_id = p_tenant AND status = 'Active' $$;

-- Live status from dates (never trusts the stored column).
CREATE OR REPLACE FUNCTION billing.fn_live_status(p_status text, p_has_paid boolean, p_end date, p_grace integer) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN p_status = 'Cancelled' THEN 'Cancelled'
        WHEN billing.fn_today() <= p_end THEN CASE WHEN p_has_paid THEN 'Active' ELSE 'Trial' END
        WHEN billing.fn_today() <= p_end + p_grace THEN 'Grace'
        ELSE 'Expired' END
$$;

CREATE OR REPLACE FUNCTION billing._recalc_all() RETURNS void
LANGUAGE sql AS $$
    UPDATE billing.subscription s
       SET status = billing.fn_live_status(s.status, s.has_paid, s.current_period_end, s.grace_days), updated_at = now()
     WHERE s.status <> 'Cancelled'
       AND s.status <> billing.fn_live_status(s.status, s.has_paid, s.current_period_end, s.grace_days)
$$;

CREATE OR REPLACE FUNCTION billing.fn_notify(p_tenant integer, p_audience text, p_kind text, p_severity text,
    p_title text, p_body text, p_invoice bigint, p_key text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v bigint;
BEGIN
    INSERT INTO billing.notification (tenant_id, audience, kind, severity, title, body, invoice_id, dedupe_key)
    VALUES (p_tenant, p_audience, p_kind, p_severity, left(p_title,200), left(p_body,1000), p_invoice, p_key)
    ON CONFLICT (tenant_id, audience, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING notification_id INTO v;
    -- Mirror school notices into the in-app bell (core.app_notification) so admins see them in the header.
    IF v IS NOT NULL AND p_audience = 'School' THEN
        PERFORM core.inbox_push_roles(p_tenant, ARRAY['SchoolAdmin','Principal','Accountant'], 'Billing', p_title, p_body, '/billing');
    END IF;
    RETURN v;
END; $$;

CREATE OR REPLACE FUNCTION billing._audit(p_tenant integer, p_actor bigint, p_action text, p_entity text, p_entity_id text, p_changes jsonb) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO core.audit_log (tenant_id, actor_user_id, action, entity, entity_id, changes)
    VALUES (NULLIF(p_tenant,0), p_actor, p_action, p_entity, p_entity_id, p_changes)
$$;

CREATE OR REPLACE FUNCTION billing._money(p_amount numeric, p_cur text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN COALESCE(p_cur,'INR') = 'INR' THEN 'Rs ' ELSE COALESCE(p_cur,'INR') || ' ' END || to_char(p_amount, 'FM999,999,999,990.00') $$;

-- Creates the invoice for the next uncovered period. Returns NULL when none is needed/allowed.
-- Zero-amount plans just extend the period.
CREATE OR REPLACE FUNCTION billing._generate_invoice(p_sub_id integer, p_force boolean) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    s billing.subscription%ROWTYPE;
    v_today date := billing.fn_today();
    v_start date; v_end date; v_count int;
    v_stu numeric(12,2); v_gross numeric(12,2); v_disc numeric(12,2); v_total numeric(12,2);
    v_id bigint;
BEGIN
    SELECT * INTO s FROM billing.subscription WHERE subscription_id = p_sub_id FOR UPDATE;
    IF NOT FOUND OR s.status = 'Cancelled' THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM billing.invoice WHERE subscription_id = s.subscription_id AND status IN ('Pending','Partial')) THEN RETURN NULL; END IF;
    IF NOT p_force AND v_today < s.current_period_end - 7 THEN RETURN NULL; END IF;
    v_start := s.current_period_end + 1;
    v_end := billing.fn_period_end(v_start, s.billing_cycle);
    IF EXISTS (SELECT 1 FROM billing.invoice WHERE subscription_id = s.subscription_id AND period_start = v_start AND status <> 'Cancelled') THEN RETURN NULL; END IF;
    v_count := billing.fn_student_count(s.tenant_id);
    v_stu := round(s.per_student_price * v_count, 2);
    v_gross := s.base_price + v_stu;
    v_disc := round(v_gross * s.discount_percent / 100, 2);
    v_total := v_gross - v_disc;
    IF v_total <= 0 THEN
        -- Nothing to charge. A genuinely free plan (or 100% discount) covers the whole cycle; a priced plan with no students yet
        -- (e.g. a new school) gets one month and is checked again, so it cannot get a free year.
        IF NOT ((s.base_price = 0 AND s.per_student_price = 0) OR s.discount_percent >= 100) THEN v_end := billing.fn_period_end(v_start, 'Monthly'); END IF;
        UPDATE billing.subscription SET current_period_end = v_end, has_paid = true, updated_at = now() WHERE subscription_id = s.subscription_id;
        RETURN NULL;
    END IF;
    INSERT INTO billing.invoice (invoice_number, tenant_id, subscription_id, plan_name, billing_cycle, period_start, period_end, due_date,
                                 student_count, base_amount, per_student_price, student_amount, discount_amount, total_amount, currency_code, pay_token)
    VALUES ('INV-' || to_char(now(),'YYYY') || '-' || lpad(nextval('billing.invoice_seq')::text, 6, '0'),
            s.tenant_id, s.subscription_id, s.plan_name, s.billing_cycle, v_start, v_end, GREATEST(v_start - 1, v_today),
            v_count, s.base_price, s.per_student_price, v_stu, v_disc, v_total, s.currency_code,
            replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    RETURNING invoice_id INTO v_id;
    RETURN v_id;
END; $$;

-- Status + invoice + reminder pass for one subscription. Returns the WhatsApp-worthy events it created.
CREATE OR REPLACE FUNCTION billing._refresh_sub(p_sub_id integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    s billing.subscription%ROWTYPE;
    i billing.invoice%ROWTYPE;
    v_today date := billing.fn_today();
    v_events jsonb := '[]'::jsonb;
    v_inv bigint; v_id bigint; v_status text; v_over int; v_left int; v_name text; v_cur text; v_money text; v_grace_end date; v_new_expired boolean := false;
BEGIN
    SELECT * INTO s FROM billing.subscription WHERE subscription_id = p_sub_id FOR UPDATE;
    IF NOT FOUND OR s.status = 'Cancelled' THEN RETURN v_events; END IF;
    SELECT name INTO v_name FROM core.tenant WHERE tenant_id = s.tenant_id;

    v_inv := billing._generate_invoice(s.subscription_id, false);
    IF v_inv IS NOT NULL THEN
        SELECT * INTO i FROM billing.invoice WHERE invoice_id = v_inv;
        v_id := billing.fn_notify(s.tenant_id, 'School', 'InvoiceIssued', 'info', 'New subscription invoice ' || i.invoice_number,
            'Amount ' || billing._money(i.total_amount, i.currency_code) || ' for ' || to_char(i.period_start,'DD Mon YYYY') || ' to ' || to_char(i.period_end,'DD Mon YYYY')
            || '. Due on ' || to_char(i.due_date,'DD Mon YYYY') || '.', i.invoice_id, 'inv:' || i.invoice_id);
        IF v_id IS NOT NULL THEN v_events := v_events || jsonb_build_array(jsonb_build_object('tenant_id', s.tenant_id, 'invoice_id', i.invoice_id, 'kind', 'InvoiceIssued', 'key', 'inv:' || i.invoice_id)); END IF;
    END IF;

    SELECT * INTO s FROM billing.subscription WHERE subscription_id = p_sub_id;
    v_status := billing.fn_live_status(s.status, s.has_paid, s.current_period_end, s.grace_days);
    IF v_status <> s.status THEN
        UPDATE billing.subscription SET status = v_status, updated_at = now() WHERE subscription_id = s.subscription_id;
    END IF;

    SELECT * INTO i FROM billing.invoice WHERE subscription_id = s.subscription_id AND status IN ('Pending','Partial') ORDER BY due_date LIMIT 1;
    IF FOUND THEN
        v_over := v_today - i.due_date;                -- >0: payment is overdue
        v_left := i.due_date - v_today;                -- >=0: days until the due date
        v_money := billing._money(i.total_amount - i.amount_paid, i.currency_code);
        v_grace_end := s.current_period_end + s.grace_days;
        IF v_over > 0 THEN
            IF v_status = 'Expired' THEN
                v_id := billing.fn_notify(s.tenant_id, 'Owner', 'Expired', 'danger', v_name || ': subscription expired',
                    'Grace period ended on ' || to_char(v_grace_end,'DD Mon YYYY') || '. Invoice ' || i.invoice_number || ' is unpaid.', i.invoice_id, 'expired:' || i.invoice_id);
                v_id := billing.fn_notify(s.tenant_id, 'School', 'Expired', 'danger', 'Subscription expired',
                    'Your subscription expired and the grace period ended on ' || to_char(v_grace_end,'DD Mon YYYY') || '. Pay invoice ' || i.invoice_number || ' to restore access.', i.invoice_id, 'expired:' || i.invoice_id);
                IF v_id IS NOT NULL THEN
                    v_new_expired := true;
                    v_events := v_events || jsonb_build_array(jsonb_build_object('tenant_id', s.tenant_id, 'invoice_id', i.invoice_id, 'kind', 'Expired', 'key', 'expired:' || i.invoice_id));
                END IF;
            END IF;
            v_id := billing.fn_notify(s.tenant_id, 'Owner', 'Overdue', 'danger', v_name || ': payment overdue',
                'Invoice ' || i.invoice_number || ' (' || v_money || ') is ' || v_over || ' day(s) overdue. Due ' || to_char(i.due_date,'DD Mon YYYY') || '.', i.invoice_id, 'overdue:' || i.invoice_id);
            v_id := billing.fn_notify(s.tenant_id, 'School', 'Overdue', 'warning', 'Subscription payment overdue',
                'Invoice ' || i.invoice_number || ' (' || v_money || ') is overdue. '
                || CASE WHEN v_status = 'Grace' THEN 'You are in the grace period until ' || to_char(v_grace_end,'DD Mon YYYY') || '. Please pay to avoid restriction.'
                        ELSE 'Access is restricted until the payment is made.' END,
                i.invoice_id, 'overdue:' || i.invoice_id || ':' || (v_over / 3));
            IF v_id IS NOT NULL AND NOT v_new_expired THEN
                v_events := v_events || jsonb_build_array(jsonb_build_object('tenant_id', s.tenant_id, 'invoice_id', i.invoice_id, 'kind', 'Overdue', 'key', 'overdue:' || i.invoice_id || ':' || (v_over / 3)));
            END IF;        ELSIF v_left IN (0, 1, 3) AND i.issued_at < now() - interval '12 hours' THEN
            v_id := billing.fn_notify(s.tenant_id, 'School', 'Expiring', 'warning', 'Subscription expiring ' || CASE WHEN v_left = 0 THEN 'today' ELSE 'in ' || v_left || ' day(s)' END,
                'Your subscription is covered until ' || to_char(s.current_period_end,'DD Mon YYYY') || '. Pay invoice ' || i.invoice_number || ' (' || v_money || ') to continue without interruption.',
                i.invoice_id, 'expiring:' || i.invoice_id || ':' || v_left);
            IF v_id IS NOT NULL THEN v_events := v_events || jsonb_build_array(jsonb_build_object('tenant_id', s.tenant_id, 'invoice_id', i.invoice_id, 'kind', 'Expiring', 'key', 'expiring:' || i.invoice_id || ':' || v_left)); END IF;
        END IF;
    END IF;
    RETURN v_events;
END; $$;

-- =============================================================================
-- Owner: run the engine for every subscription
-- =============================================================================
CREATE OR REPLACE FUNCTION billing.fn_refresh(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r record; v_events jsonb := '[]'::jsonb; v_n int := 0;
BEGIN
    FOR r IN SELECT subscription_id FROM billing.subscription WHERE status <> 'Cancelled' ORDER BY subscription_id LOOP
        v_events := v_events || billing._refresh_sub(r.subscription_id);
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('result_code',0,'message','Refreshed','data',jsonb_build_object('processed', v_n, 'events', v_events));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Lightweight check used by the API on every request (restricted = expired and auto_restrict).
CREATE OR REPLACE FUNCTION billing.fn_access_check(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE s billing.subscription%ROWTYPE; v_status text;
BEGIN
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',0,'message','OK','data',jsonb_build_object('restricted', false, 'status', 'None')); END IF;
    v_status := billing.fn_live_status(s.status, s.has_paid, s.current_period_end, s.grace_days);
    RETURN jsonb_build_object('result_code',0,'message','OK','data',jsonb_build_object(
        'restricted', (v_status = 'Expired' AND s.auto_restrict), 'status', v_status, 'period_end', s.current_period_end));
END; $$;

-- =============================================================================
-- Plans
-- =============================================================================
-- Payload: {plan_id?, code, name, description?, billing_cycle, base_price, per_student_price, currency_code?, trial_days, grace_days, is_active, sort_order}
CREATE OR REPLACE FUNCTION billing.fn_plan_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_id integer := NULLIF(p_payload->>'plan_id','')::integer;
    v_code text := upper(trim(COALESCE(p_payload->>'code','')));
    v_name text := trim(COALESCE(p_payload->>'name',''));
    v_cycle text := COALESCE(NULLIF(p_payload->>'billing_cycle',''),'Monthly');
    v_base numeric := COALESCE(NULLIF(p_payload->>'base_price','')::numeric, 0);
    v_per numeric := COALESCE(NULLIF(p_payload->>'per_student_price','')::numeric, 0);
BEGIN
    IF v_name = '' THEN RETURN jsonb_build_object('result_code',3,'message','Plan name is required','data',NULL); END IF;
    IF v_code !~ '^[A-Z0-9_-]{2,40}$' THEN RETURN jsonb_build_object('result_code',3,'message','Plan code must be 2-40 letters, digits, - or _','data',NULL); END IF;
    IF v_cycle NOT IN ('Monthly','Yearly') THEN RETURN jsonb_build_object('result_code',3,'message','Billing cycle must be Monthly or Yearly','data',NULL); END IF;
    IF v_base < 0 OR v_per < 0 THEN RETURN jsonb_build_object('result_code',3,'message','Prices cannot be negative','data',NULL); END IF;
    IF COALESCE(NULLIF(p_payload->>'trial_days','')::int,0) NOT BETWEEN 0 AND 365 THEN RETURN jsonb_build_object('result_code',3,'message','Trial days must be 0-365','data',NULL); END IF;
    IF COALESCE(NULLIF(p_payload->>'grace_days','')::int,7) NOT BETWEEN 0 AND 90 THEN RETURN jsonb_build_object('result_code',3,'message','Grace days must be 0-90','data',NULL); END IF;
    IF v_id IS NULL THEN
        INSERT INTO billing.plan (code, name, description, billing_cycle, base_price, per_student_price, currency_code, trial_days, grace_days, is_active, sort_order)
        VALUES (v_code, v_name, NULLIF(trim(COALESCE(p_payload->>'description','')),''), v_cycle, v_base, v_per,
                COALESCE(NULLIF(upper(p_payload->>'currency_code'),''),'INR'), COALESCE(NULLIF(p_payload->>'trial_days','')::int,0),
                COALESCE(NULLIF(p_payload->>'grace_days','')::int,7), COALESCE((p_payload->>'is_active')::boolean, true), COALESCE(NULLIF(p_payload->>'sort_order','')::int,0))
        RETURNING plan_id INTO v_id;
    ELSE
        UPDATE billing.plan SET code = v_code, name = v_name, description = NULLIF(trim(COALESCE(p_payload->>'description','')),''),
               billing_cycle = v_cycle, base_price = v_base, per_student_price = v_per,
               currency_code = COALESCE(NULLIF(upper(p_payload->>'currency_code'),''), currency_code),
               trial_days = COALESCE(NULLIF(p_payload->>'trial_days','')::int, trial_days),
               grace_days = COALESCE(NULLIF(p_payload->>'grace_days','')::int, grace_days),
               is_active = COALESCE((p_payload->>'is_active')::boolean, is_active),
               sort_order = COALESCE(NULLIF(p_payload->>'sort_order','')::int, sort_order), updated_at = now()
         WHERE plan_id = v_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Plan not found','data',NULL); END IF;
    END IF;
    RETURN jsonb_build_object('result_code',0,'message','Plan saved','data',jsonb_build_object('plan_id', v_id));
EXCEPTION
    WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','A plan with this code already exists','data',NULL);
    WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

CREATE OR REPLACE FUNCTION billing.fn_plan_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_items jsonb; v_all boolean := COALESCE((p_payload->>'include_inactive')::boolean, true);
BEGIN
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.sort_order, x.plan_id), '[]'::jsonb) INTO v_items FROM (
        SELECT p.plan_id, p.code, p.name, p.description, p.billing_cycle, p.base_price, p.per_student_price, p.currency_code,
               p.trial_days, p.grace_days, p.is_active, p.sort_order,
               CASE WHEN p.per_student_price > 0 AND p.base_price > 0 THEN 'Hybrid' WHEN p.per_student_price > 0 THEN 'PerStudent' ELSE 'Flat' END AS pricing_model,
               (SELECT count(*) FROM billing.subscription s WHERE s.plan_id = p.plan_id)::int AS subscribers
          FROM billing.plan p WHERE v_all OR p.is_active) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items));
END; $$;

-- =============================================================================
-- Subscription (owner)
-- =============================================================================
-- Payload: {tenant_id, plan_id?, billing_cycle?, base_price?, per_student_price?, discount_percent?, grace_days?, auto_restrict?,
--           trial_days?, start_date?, contact_name?, contact_phone?, contact_email?, notes?, actor_user_id?}
-- Prices not supplied are copied from the plan on first assignment or when the plan changes.
CREATE OR REPLACE FUNCTION billing.fn_subscription_save(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_tenant integer := (p_payload->>'tenant_id')::integer;
    v_plan_id integer := NULLIF(p_payload->>'plan_id','')::integer;
    pl billing.plan%ROWTYPE; s billing.subscription%ROWTYPE;
    v_exists boolean; v_start date; v_trial int; v_cycle text; v_new_plan boolean := false;
    v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM core.tenant WHERE tenant_id = v_tenant) THEN RETURN jsonb_build_object('result_code',4,'message','School not found','data',NULL); END IF;
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = v_tenant FOR UPDATE;
    v_exists := FOUND;
    IF v_plan_id IS NOT NULL THEN
        SELECT * INTO pl FROM billing.plan WHERE plan_id = v_plan_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('result_code',3,'message','Selected plan does not exist','data',NULL); END IF;
        v_new_plan := NOT v_exists OR s.plan_id IS DISTINCT FROM v_plan_id;
    ELSIF NOT v_exists THEN
        RETURN jsonb_build_object('result_code',3,'message','Choose a plan for the first subscription','data',NULL);
    END IF;
    v_cycle := COALESCE(NULLIF(p_payload->>'billing_cycle',''), CASE WHEN v_new_plan THEN pl.billing_cycle ELSE s.billing_cycle END);
    IF v_cycle NOT IN ('Monthly','Yearly') THEN RETURN jsonb_build_object('result_code',3,'message','Billing cycle must be Monthly or Yearly','data',NULL); END IF;
    IF COALESCE(NULLIF(p_payload->>'discount_percent','')::numeric,0) NOT BETWEEN 0 AND 100 THEN RETURN jsonb_build_object('result_code',3,'message','Discount must be 0-100%','data',NULL); END IF;
    IF COALESCE(NULLIF(p_payload->>'base_price','')::numeric,0) < 0 OR COALESCE(NULLIF(p_payload->>'per_student_price','')::numeric,0) < 0 THEN
        RETURN jsonb_build_object('result_code',3,'message','Prices cannot be negative','data',NULL); END IF;

    IF NOT v_exists THEN
        v_start := COALESCE(NULLIF(p_payload->>'start_date','')::date, billing.fn_today());
        v_trial := COALESCE(NULLIF(p_payload->>'trial_days','')::int, pl.trial_days);
        INSERT INTO billing.subscription (tenant_id, plan_id, plan_name, billing_cycle, base_price, per_student_price, discount_percent, currency_code,
               grace_days, auto_restrict, status, has_paid, start_date, current_period_end, contact_name, contact_phone, contact_email, notes)
        VALUES (v_tenant, pl.plan_id, pl.name, v_cycle,
                COALESCE(NULLIF(p_payload->>'base_price','')::numeric, pl.base_price), COALESCE(NULLIF(p_payload->>'per_student_price','')::numeric, pl.per_student_price),
                COALESCE(NULLIF(p_payload->>'discount_percent','')::numeric, 0), pl.currency_code,
                COALESCE(NULLIF(p_payload->>'grace_days','')::int, pl.grace_days), COALESCE((p_payload->>'auto_restrict')::boolean, true),
                'Trial', false, v_start, v_start + v_trial - 1,
                NULLIF(trim(COALESCE(p_payload->>'contact_name','')),''), NULLIF(trim(COALESCE(p_payload->>'contact_phone','')),''),
                NULLIF(trim(COALESCE(p_payload->>'contact_email','')),''), NULLIF(trim(COALESCE(p_payload->>'notes','')),''));
    ELSE
        UPDATE billing.subscription SET
            plan_id = COALESCE(v_plan_id, plan_id),
            plan_name = CASE WHEN v_new_plan THEN pl.name ELSE plan_name END,
            billing_cycle = v_cycle,
            base_price = COALESCE(NULLIF(p_payload->>'base_price','')::numeric, CASE WHEN v_new_plan THEN pl.base_price ELSE base_price END),
            per_student_price = COALESCE(NULLIF(p_payload->>'per_student_price','')::numeric, CASE WHEN v_new_plan THEN pl.per_student_price ELSE per_student_price END),
            discount_percent = COALESCE(NULLIF(p_payload->>'discount_percent','')::numeric, discount_percent),
            currency_code = CASE WHEN v_new_plan THEN pl.currency_code ELSE currency_code END,
            grace_days = COALESCE(NULLIF(p_payload->>'grace_days','')::int, CASE WHEN v_new_plan THEN pl.grace_days ELSE grace_days END),
            auto_restrict = COALESCE((p_payload->>'auto_restrict')::boolean, auto_restrict),
            contact_name = CASE WHEN p_payload ? 'contact_name' THEN NULLIF(trim(p_payload->>'contact_name'),'') ELSE contact_name END,
            contact_phone = CASE WHEN p_payload ? 'contact_phone' THEN NULLIF(trim(p_payload->>'contact_phone'),'') ELSE contact_phone END,
            contact_email = CASE WHEN p_payload ? 'contact_email' THEN NULLIF(trim(p_payload->>'contact_email'),'') ELSE contact_email END,
            notes = CASE WHEN p_payload ? 'notes' THEN NULLIF(trim(p_payload->>'notes'),'') ELSE notes END,
            updated_at = now()
         WHERE tenant_id = v_tenant;
        -- Open invoices keep their amounts; only a cycle/price change applies from the next invoice.
        IF NULLIF(p_payload->>'trial_days','') IS NOT NULL AND NOT s.has_paid THEN
            UPDATE billing.subscription SET current_period_end = start_date + (p_payload->>'trial_days')::int - 1 WHERE tenant_id = v_tenant;
        END IF;
    END IF;
    PERFORM billing._recalc_all();
    IF NOT v_exists OR v_new_plan THEN
        SELECT * INTO s FROM billing.subscription WHERE tenant_id = v_tenant;
        PERFORM billing.fn_notify(v_tenant, 'School', 'PlanAssigned', 'success',
            CASE WHEN NOT v_exists THEN 'Subscription activated' ELSE 'Subscription plan changed' END,
            'Plan: ' || s.plan_name || ' (' || s.billing_cycle || '). Covered until ' || to_char(s.current_period_end,'DD Mon YYYY') || '.',
            NULL, 'plan:' || v_tenant || ':' || (extract(epoch from clock_timestamp())*1000)::bigint);
    END IF;
    PERFORM billing._audit(v_tenant, v_actor, 'subscription.save', 'subscription', v_tenant::text, p_payload - 'actor_user_id' - 'password_hash' - 'password_salt');
    RETURN jsonb_build_object('result_code',0,'message','Subscription saved','data',jsonb_build_object('tenant_id', v_tenant));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {tenant_id, days (1..366), reason?, actor_user_id?}  -- free days / extended cooling period
CREATE OR REPLACE FUNCTION billing.fn_subscription_extend(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tenant integer := (p_payload->>'tenant_id')::integer; v_days int := COALESCE(NULLIF(p_payload->>'days','')::int, 0);
        s billing.subscription%ROWTYPE; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    IF v_days < 1 OR v_days > 366 THEN RETURN jsonb_build_object('result_code',3,'message','Enter 1 to 366 free days','data',NULL); END IF;
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','This school has no subscription','data',NULL); END IF;
    IF s.status = 'Cancelled' THEN RETURN jsonb_build_object('result_code',3,'message','Resume the subscription before adding free days','data',NULL); END IF;
    UPDATE billing.subscription SET current_period_end = current_period_end + v_days, updated_at = now() WHERE tenant_id = v_tenant;
    -- Open (unpaid) invoices move with the new coverage end.
    UPDATE billing.invoice SET period_start = period_start + v_days, period_end = billing.fn_period_end(period_start + v_days, billing_cycle), due_date = due_date + v_days
     WHERE subscription_id = s.subscription_id AND status IN ('Pending','Partial');
    PERFORM billing._recalc_all();
    PERFORM billing.fn_notify(v_tenant, 'School', 'Extended', 'success', v_days || ' free day(s) added to your subscription',
        COALESCE(NULLIF(trim(p_payload->>'reason'),''), 'The platform owner extended your subscription.') || ' Now covered until ' || to_char(s.current_period_end + v_days,'DD Mon YYYY') || '.',
        NULL, 'extended:' || v_tenant || ':' || extract(epoch from clock_timestamp())::bigint);
    PERFORM billing._audit(v_tenant, v_actor, 'subscription.extend', 'subscription', v_tenant::text, jsonb_build_object('days', v_days, 'reason', p_payload->>'reason'));
    RETURN jsonb_build_object('result_code',0,'message','Free days added','data',jsonb_build_object('current_period_end', s.current_period_end + v_days));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {tenant_id, action: 'cancel'|'resume', actor_user_id?}
CREATE OR REPLACE FUNCTION billing.fn_subscription_state(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tenant integer := (p_payload->>'tenant_id')::integer; v_action text := p_payload->>'action'; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint; v_n int;
BEGIN
    IF v_action = 'cancel' THEN
        UPDATE billing.subscription SET status = 'Cancelled', cancelled_at = now(), updated_at = now() WHERE tenant_id = v_tenant AND status <> 'Cancelled';
        GET DIAGNOSTICS v_n = ROW_COUNT;
    ELSIF v_action = 'resume' THEN
        UPDATE billing.subscription SET status = 'Trial', cancelled_at = NULL, updated_at = now() WHERE tenant_id = v_tenant AND status = 'Cancelled';
        GET DIAGNOSTICS v_n = ROW_COUNT;
        PERFORM billing._recalc_all();
    ELSE RETURN jsonb_build_object('result_code',3,'message','Unknown action','data',NULL); END IF;
    IF v_n = 0 THEN RETURN jsonb_build_object('result_code',4,'message','Subscription not found or not in a state that allows this','data',NULL); END IF;
    PERFORM billing._audit(v_tenant, v_actor, 'subscription.' || v_action, 'subscription', v_tenant::text, NULL);
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

-- Payload: {contact_name?, contact_phone?, contact_email?}  (school side: tenant forced)
CREATE OR REPLACE FUNCTION billing.fn_contact_set(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_email text := NULLIF(trim(COALESCE(p_payload->>'contact_email','')),''); v_phone text := NULLIF(trim(COALESCE(p_payload->>'contact_phone','')),'');
BEGIN
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN jsonb_build_object('result_code',3,'message','Enter a valid email','data',NULL); END IF;
    IF v_phone IS NOT NULL AND v_phone !~ '^[0-9+()\- ]{7,20}$' THEN RETURN jsonb_build_object('result_code',3,'message','Enter a valid phone number','data',NULL); END IF;
    UPDATE billing.subscription SET
        contact_name = CASE WHEN p_payload ? 'contact_name' THEN NULLIF(trim(p_payload->>'contact_name'),'') ELSE contact_name END,
        contact_phone = CASE WHEN p_payload ? 'contact_phone' THEN v_phone ELSE contact_phone END,
        contact_email = CASE WHEN p_payload ? 'contact_email' THEN v_email ELSE contact_email END, updated_at = now()
     WHERE tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','No subscription found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Billing contact saved','data',NULL);
END; $$;

-- =============================================================================
-- School side: subscription summary
-- =============================================================================
CREATE OR REPLACE FUNCTION billing.fn_school_subscription(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE s billing.subscription%ROWTYPE; v_status text; v_cnt int; v_gross numeric; v_next numeric; v_open jsonb; v_out numeric;
BEGIN
    PERFORM billing._recalc_all();
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',0,'message','No subscription','data',jsonb_build_object('has_subscription', false)); END IF;
    v_status := s.status;
    v_cnt := billing.fn_student_count(p_tenant_id);
    v_gross := s.base_price + round(s.per_student_price * v_cnt, 2);
    v_next := v_gross - round(v_gross * s.discount_percent / 100, 2);
    SELECT COALESCE(sum(total_amount - amount_paid),0) INTO v_out FROM billing.invoice WHERE tenant_id = p_tenant_id AND status IN ('Pending','Partial');
    SELECT to_jsonb(x) INTO v_open FROM (
        SELECT invoice_id, invoice_number, total_amount, amount_paid, total_amount - amount_paid AS balance, due_date, period_start, period_end, status, currency_code
          FROM billing.invoice WHERE tenant_id = p_tenant_id AND status IN ('Pending','Partial') ORDER BY due_date LIMIT 1) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'has_subscription', true, 'plan_name', s.plan_name, 'billing_cycle', s.billing_cycle,
        'pricing_model', CASE WHEN s.per_student_price > 0 AND s.base_price > 0 THEN 'Hybrid' WHEN s.per_student_price > 0 THEN 'PerStudent' ELSE 'Flat' END,
        'base_price', s.base_price, 'per_student_price', s.per_student_price, 'discount_percent', s.discount_percent, 'currency_code', s.currency_code,
        'status', v_status, 'has_paid', s.has_paid, 'start_date', s.start_date, 'current_period_end', s.current_period_end,
        'days_left', s.current_period_end - billing.fn_today(), 'grace_days', s.grace_days, 'grace_end', s.current_period_end + s.grace_days,
        'restricted', (v_status = 'Expired' AND s.auto_restrict),
        'student_count', v_cnt, 'estimated_next_amount', v_next, 'outstanding', v_out, 'open_invoice', v_open,
        'contact_name', s.contact_name, 'contact_phone', s.contact_phone, 'contact_email', s.contact_email,
        'unread_notifications', (SELECT count(*) FROM billing.notification WHERE tenant_id = p_tenant_id AND audience = 'School' AND NOT is_read)));
END; $$;

-- =============================================================================
-- Invoices
-- =============================================================================
-- Payload: {tenant_id? (owner only), status?, overdue_only?, search?, page, page_size}
CREATE OR REPLACE FUNCTION billing.fn_invoice_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_tenant integer := COALESCE(NULLIF(p_tenant_id,0), NULLIF(p_payload->>'tenant_id','')::integer);
    v_status text := NULLIF(p_payload->>'status','');
    v_over boolean := COALESCE((p_payload->>'overdue_only')::boolean, false);
    v_search text := NULLIF(trim(COALESCE(p_payload->>'search','')),'');
    v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
    v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,20),1),100);
    v_total bigint; v_items jsonb; v_today date := billing.fn_today();
BEGIN
    SELECT count(*) INTO v_total FROM billing.invoice i JOIN core.tenant t ON t.tenant_id = i.tenant_id
     WHERE (v_tenant IS NULL OR i.tenant_id = v_tenant) AND (v_status IS NULL OR i.status = v_status)
       AND (NOT v_over OR (i.status IN ('Pending','Partial') AND i.due_date < v_today))
       AND (v_search IS NULL OR i.invoice_number ILIKE '%'||v_search||'%' OR t.name ILIKE '%'||v_search||'%');
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.issued_at DESC, x.invoice_id DESC), '[]'::jsonb) INTO v_items FROM (
        SELECT i.invoice_id, i.invoice_number, i.tenant_id, t.name AS school_name, i.plan_name, i.billing_cycle, i.period_start, i.period_end, i.due_date,
               i.student_count, i.total_amount, i.amount_paid, i.total_amount - i.amount_paid AS balance, i.currency_code, i.status, i.issued_at, i.paid_at, i.pay_token,
               (i.status IN ('Pending','Partial') AND i.due_date < v_today) AS is_overdue,
               CASE WHEN i.status IN ('Pending','Partial') AND i.due_date < v_today THEN v_today - i.due_date ELSE 0 END AS days_overdue
          FROM billing.invoice i JOIN core.tenant t ON t.tenant_id = i.tenant_id
         WHERE (v_tenant IS NULL OR i.tenant_id = v_tenant) AND (v_status IS NULL OR i.status = v_status)
           AND (NOT v_over OR (i.status IN ('Pending','Partial') AND i.due_date < v_today))
           AND (v_search IS NULL OR i.invoice_number ILIKE '%'||v_search||'%' OR t.name ILIKE '%'||v_search||'%')
         ORDER BY i.issued_at DESC, i.invoice_id DESC OFFSET (v_page-1)*v_size LIMIT v_size) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items, 'page', v_page, 'page_size', v_size, 'total_count', v_total));
END; $$;

-- Payload: {invoice_id}  (tenant forced when p_tenant_id <> 0)
CREATE OR REPLACE FUNCTION billing.fn_invoice_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE i billing.invoice%ROWTYPE; v jsonb; v_pay jsonb; t core.tenant%ROWTYPE; s billing.subscription%ROWTYPE;
BEGIN
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = (p_payload->>'invoice_id')::bigint AND (p_tenant_id = 0 OR tenant_id = p_tenant_id);
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Invoice not found','data',NULL); END IF;
    SELECT * INTO t FROM core.tenant WHERE tenant_id = i.tenant_id;
    SELECT * INTO s FROM billing.subscription WHERE subscription_id = i.subscription_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('payment_id', p.payment_id, 'receipt_number', p.receipt_number, 'amount', p.amount, 'method', p.method,
           'reference', p.reference, 'paid_on', p.paid_on, 'status', p.status) ORDER BY p.paid_on), '[]'::jsonb)
      INTO v_pay FROM billing.payment p WHERE p.invoice_id = i.invoice_id AND p.status = 'Success';
    v := to_jsonb(i);
    v := v || jsonb_build_object('balance', i.total_amount - i.amount_paid, 'school_name', t.name, 'school_code', t.code,
        'school_address', t.school_address, 'school_phone', t.school_phone, 'school_email', t.school_email,
        'contact_name', s.contact_name, 'contact_phone', s.contact_phone, 'grace_days', s.grace_days,
        'is_overdue', (i.status IN ('Pending','Partial') AND i.due_date < billing.fn_today()), 'payments', v_pay);
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Payload: {token}. Used by the public WhatsApp pay link. Returns the invoice (with tenant_id for server-side use).
CREATE OR REPLACE FUNCTION billing.fn_invoice_by_token(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_id bigint; v_res jsonb;
BEGIN
    SELECT invoice_id INTO v_id FROM billing.invoice WHERE pay_token = p_payload->>'token' AND status <> 'Cancelled';
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Invalid link','data',NULL); END IF;
    v_res := billing.fn_invoice_get(0, jsonb_build_object('invoice_id', v_id));
    RETURN v_res;
END; $$;

-- Payload: {tenant_id, actor_user_id?}  Issues the next period's invoice now (owner).
CREATE OR REPLACE FUNCTION billing.fn_invoice_generate(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tenant integer := (p_payload->>'tenant_id')::integer; s billing.subscription%ROWTYPE; v_id bigint; i billing.invoice%ROWTYPE; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = v_tenant;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','This school has no subscription','data',NULL); END IF;
    IF s.status = 'Cancelled' THEN RETURN jsonb_build_object('result_code',3,'message','Subscription is cancelled','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM billing.invoice WHERE subscription_id = s.subscription_id AND status IN ('Pending','Partial')) THEN
        RETURN jsonb_build_object('result_code',7,'message','An unpaid invoice already exists. Cancel or settle it first.','data',NULL); END IF;
    v_id := billing._generate_invoice(s.subscription_id, true);
    IF v_id IS NULL THEN RETURN jsonb_build_object('result_code',0,'message','No invoice needed (zero amount): period extended','data',jsonb_build_object('invoice_id', NULL)); END IF;
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = v_id;
    PERFORM billing.fn_notify(v_tenant, 'School', 'InvoiceIssued', 'info', 'New subscription invoice ' || i.invoice_number,
        'Amount ' || billing._money(i.total_amount, i.currency_code) || ' for ' || to_char(i.period_start,'DD Mon YYYY') || ' to ' || to_char(i.period_end,'DD Mon YYYY')
        || '. Due on ' || to_char(i.due_date,'DD Mon YYYY') || '.', v_id, 'inv:' || v_id);
    PERFORM billing._recalc_all();
    PERFORM billing._audit(v_tenant, v_actor, 'invoice.generate', 'invoice', v_id::text, NULL);
    RETURN jsonb_build_object('result_code',0,'message','Invoice generated','data',jsonb_build_object('invoice_id', v_id, 'invoice_number', i.invoice_number));
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',1,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {invoice_id, reason?, actor_user_id?}  Only invoices with no successful payment can be cancelled.
CREATE OR REPLACE FUNCTION billing.fn_invoice_cancel(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE i billing.invoice%ROWTYPE; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = (p_payload->>'invoice_id')::bigint FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Invoice not found','data',NULL); END IF;
    IF i.status = 'Cancelled' THEN RETURN jsonb_build_object('result_code',3,'message','Invoice is already cancelled','data',NULL); END IF;
    IF i.amount_paid > 0 OR i.status = 'Paid' THEN RETURN jsonb_build_object('result_code',3,'message','An invoice with payments cannot be cancelled','data',NULL); END IF;
    UPDATE billing.invoice SET status = 'Cancelled', cancelled_at = now(), note = left(COALESCE(NULLIF(trim(p_payload->>'reason'),''), note),300) WHERE invoice_id = i.invoice_id;
    UPDATE billing.payment SET status = 'Failed' WHERE invoice_id = i.invoice_id AND status = 'Created';
    PERFORM billing._audit(i.tenant_id, v_actor, 'invoice.cancel', 'invoice', i.invoice_id::text, jsonb_build_object('reason', p_payload->>'reason'));
    RETURN jsonb_build_object('result_code',0,'message','Invoice cancelled','data',NULL);
END; $$;

-- =============================================================================
-- Payments
-- =============================================================================
-- Marks a 'Created' payment as successful: receipt number, invoice/subscription update, notifications.
CREATE OR REPLACE FUNCTION billing._pay_apply(p_payment_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    p billing.payment%ROWTYPE; i billing.invoice%ROWTYPE; s billing.subscription%ROWTYPE;
    v_rcpt text; v_paid numeric; v_full boolean; v_today date := billing.fn_today(); v_ps date; v_pe date; v_name text;
BEGIN
    SELECT * INTO p FROM billing.payment WHERE payment_id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
    IF p.status = 'Success' THEN
        RETURN jsonb_build_object('payment_id', p.payment_id, 'receipt_number', p.receipt_number, 'tenant_id', p.tenant_id, 'invoice_id', p.invoice_id, 'already', true);
    END IF;
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = p.invoice_id FOR UPDATE;
    IF i.status IN ('Paid','Cancelled') THEN RAISE EXCEPTION 'This invoice is already settled or cancelled'; END IF;
    IF p.amount > i.total_amount - i.amount_paid THEN RAISE EXCEPTION 'Amount exceeds the outstanding balance'; END IF;
    v_rcpt := 'SRC-' || to_char(now(),'YYYY') || '-' || lpad(nextval('billing.receipt_seq')::text, 6, '0');
    UPDATE billing.payment SET status = 'Success', receipt_number = v_rcpt, paid_on = COALESCE(paid_on, now()) WHERE payment_id = p.payment_id;
    v_paid := i.amount_paid + p.amount;
    v_full := v_paid >= i.total_amount;
    UPDATE billing.invoice SET amount_paid = v_paid, status = CASE WHEN v_full THEN 'Paid' ELSE 'Partial' END, paid_at = CASE WHEN v_full THEN now() ELSE paid_at END
     WHERE invoice_id = i.invoice_id;
    IF v_full THEN
        SELECT * INTO s FROM billing.subscription WHERE subscription_id = i.subscription_id FOR UPDATE;
        v_ps := i.period_start; v_pe := i.period_end;
        IF v_today > i.due_date + s.grace_days THEN      -- paid after the grace period: coverage restarts today
            v_ps := v_today; v_pe := billing.fn_period_end(v_ps, i.billing_cycle);
            UPDATE billing.invoice SET period_start = v_ps, period_end = v_pe, due_date = v_ps WHERE invoice_id = i.invoice_id;
        END IF;
        UPDATE billing.subscription SET current_period_end = GREATEST(current_period_end, v_pe), has_paid = true, updated_at = now() WHERE subscription_id = s.subscription_id;
        PERFORM billing._recalc_all();
    END IF;
    SELECT name INTO v_name FROM core.tenant WHERE tenant_id = i.tenant_id;
    PERFORM billing.fn_notify(i.tenant_id, 'School', 'PaymentReceived', 'success', 'Payment received',
        billing._money(p.amount, p.currency_code) || ' received for invoice ' || i.invoice_number || '. Receipt ' || v_rcpt || '.', i.invoice_id, 'payment:' || p.payment_id);
    PERFORM billing.fn_notify(i.tenant_id, 'Owner', 'PaymentReceived', 'success', v_name || ': payment received',
        billing._money(p.amount, p.currency_code) || ' via ' || p.method || ' for ' || i.invoice_number || ' (receipt ' || v_rcpt || ').', i.invoice_id, 'payment:' || p.payment_id);
    RETURN jsonb_build_object('payment_id', p.payment_id, 'receipt_number', v_rcpt, 'tenant_id', i.tenant_id, 'invoice_id', i.invoice_id,
        'amount', p.amount, 'fully_paid', v_full, 'already', false);
END; $$;

-- Owner records an offline payment. Payload: {invoice_id, amount?, method, reference?, paid_on?, note?, actor_user_id?}
CREATE OR REPLACE FUNCTION billing.fn_payment_record(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE i billing.invoice%ROWTYPE; v_amount numeric; v_method text := COALESCE(NULLIF(p_payload->>'method',''),'Cash'); v_id bigint; v_res jsonb; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = (p_payload->>'invoice_id')::bigint;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Invoice not found','data',NULL); END IF;
    IF v_method NOT IN ('Cash','BankTransfer','UPI','Cheque','Other') THEN RETURN jsonb_build_object('result_code',3,'message','Choose a valid payment method','data',NULL); END IF;
    v_amount := COALESCE(NULLIF(p_payload->>'amount','')::numeric, i.total_amount - i.amount_paid);
    IF v_amount <= 0 THEN RETURN jsonb_build_object('result_code',3,'message','Amount must be greater than zero','data',NULL); END IF;
    IF v_amount > i.total_amount - i.amount_paid THEN RETURN jsonb_build_object('result_code',3,'message','Amount exceeds the outstanding balance','data',NULL); END IF;
    IF i.status IN ('Paid','Cancelled') THEN RETURN jsonb_build_object('result_code',3,'message','This invoice is already settled or cancelled','data',NULL); END IF;
    INSERT INTO billing.payment (tenant_id, invoice_id, amount, currency_code, method, status, reference, paid_on, note, recorded_by)
    VALUES (i.tenant_id, i.invoice_id, round(v_amount,2), i.currency_code, v_method, 'Created', left(NULLIF(trim(COALESCE(p_payload->>'reference','')),''),120),
            COALESCE(NULLIF(p_payload->>'paid_on','')::timestamptz, now()), left(NULLIF(trim(COALESCE(p_payload->>'note','')),''),300), v_actor)
    RETURNING payment_id INTO v_id;
    v_res := billing._pay_apply(v_id);
    PERFORM billing._audit(i.tenant_id, v_actor, 'payment.record', 'payment', v_id::text, jsonb_build_object('amount', v_amount, 'method', v_method));
    RETURN jsonb_build_object('result_code',0,'message','Payment recorded','data',v_res);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('result_code',3,'message',SQLERRM,'data',NULL);
END; $$;

-- Start an online payment for the full balance. Payload: {invoice_id, actor_user_id?}  (tenant forced when p_tenant_id <> 0)
CREATE OR REPLACE FUNCTION billing.fn_payment_order_create(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE i billing.invoice%ROWTYPE; v_id bigint; v_name text; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = (p_payload->>'invoice_id')::bigint AND (p_tenant_id = 0 OR tenant_id = p_tenant_id);
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Invoice not found','data',NULL); END IF;
    IF i.status IN ('Paid','Cancelled') THEN RETURN jsonb_build_object('result_code',3,'message','This invoice is already settled or cancelled','data',NULL); END IF;
    SELECT name INTO v_name FROM core.tenant WHERE tenant_id = i.tenant_id;
    UPDATE billing.payment SET status = 'Failed' WHERE invoice_id = i.invoice_id AND status = 'Created';
    INSERT INTO billing.payment (tenant_id, invoice_id, amount, currency_code, method, status, provider, recorded_by)
    VALUES (i.tenant_id, i.invoice_id, i.total_amount - i.amount_paid, i.currency_code, 'Online', 'Created', 'Online', v_actor)
    RETURNING payment_id INTO v_id;
    RETURN jsonb_build_object('result_code',0,'message','Order created','data',jsonb_build_object('order_id', v_id, 'amount', i.total_amount - i.amount_paid,
        'currency', i.currency_code, 'invoice_number', i.invoice_number, 'school_name', v_name, 'tenant_id', i.tenant_id));
END; $$;

-- Payload: {order_id, provider, provider_order_id}
CREATE OR REPLACE FUNCTION billing.fn_payment_order_attach(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    UPDATE billing.payment SET provider = left(p_payload->>'provider',20), provider_order_id = left(p_payload->>'provider_order_id',80)
     WHERE payment_id = (p_payload->>'order_id')::bigint AND status = 'Created' AND (p_tenant_id = 0 OR tenant_id = p_tenant_id);
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Order not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','OK','data',NULL);
END; $$;

-- Payload: {order_id, provider_order_id, provider_payment_id}. Signature is verified by the API before this call.
CREATE OR REPLACE FUNCTION billing.fn_payment_order_complete(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p billing.payment%ROWTYPE; v_res jsonb;
BEGIN
    SELECT * INTO p FROM billing.payment WHERE payment_id = (p_payload->>'order_id')::bigint AND (p_tenant_id = 0 OR tenant_id = p_tenant_id) FOR UPDATE;
    IF NOT FOUND OR (NULLIF(p_payload->>'invoice_id','') IS NOT NULL AND p.invoice_id <> (p_payload->>'invoice_id')::bigint) THEN RETURN jsonb_build_object('result_code',4,'message','Order not found','data',NULL); END IF;
    IF p.provider_order_id IS DISTINCT FROM p_payload->>'provider_order_id' THEN RETURN jsonb_build_object('result_code',3,'message','Payment does not match the order','data',NULL); END IF;
    IF p.status = 'Success' THEN
        RETURN jsonb_build_object('result_code',0,'message','Payment already recorded','data',billing._pay_apply(p.payment_id));
    END IF;
    IF p.status <> 'Created' THEN RETURN jsonb_build_object('result_code',3,'message','This payment attempt is no longer valid. Start again.','data',NULL); END IF;
    UPDATE billing.payment SET provider_payment_id = left(p_payload->>'provider_payment_id',80), reference = left(p_payload->>'provider_payment_id',120), paid_on = now() WHERE payment_id = p.payment_id;
    v_res := billing._pay_apply(p.payment_id);
    RETURN jsonb_build_object('result_code',0,'message','Payment successful','data',v_res);
EXCEPTION
    WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','This payment was already used','data',NULL);
    WHEN OTHERS THEN RETURN jsonb_build_object('result_code',3,'message',SQLERRM,'data',NULL);
END; $$;

-- Payload: {tenant_id? (owner), method?, search?, from?, to?, page, page_size}
CREATE OR REPLACE FUNCTION billing.fn_payment_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_tenant integer := COALESCE(NULLIF(p_tenant_id,0), NULLIF(p_payload->>'tenant_id','')::integer);
    v_method text := NULLIF(p_payload->>'method','');
    v_search text := NULLIF(trim(COALESCE(p_payload->>'search','')),'');
    v_from date := NULLIF(p_payload->>'from','')::date; v_to date := NULLIF(p_payload->>'to','')::date;
    v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
    v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,20),1),100);
    v_total bigint; v_sum numeric; v_items jsonb;
BEGIN
    SELECT count(*), COALESCE(sum(p.amount),0) INTO v_total, v_sum FROM billing.payment p JOIN billing.invoice i ON i.invoice_id = p.invoice_id JOIN core.tenant t ON t.tenant_id = p.tenant_id
     WHERE p.status = 'Success' AND (v_tenant IS NULL OR p.tenant_id = v_tenant) AND (v_method IS NULL OR p.method = v_method)
       AND (v_from IS NULL OR p.paid_on::date >= v_from) AND (v_to IS NULL OR p.paid_on::date <= v_to)
       AND (v_search IS NULL OR p.receipt_number ILIKE '%'||v_search||'%' OR i.invoice_number ILIKE '%'||v_search||'%' OR t.name ILIKE '%'||v_search||'%' OR p.reference ILIKE '%'||v_search||'%');
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.paid_on DESC, x.payment_id DESC), '[]'::jsonb) INTO v_items FROM (
        SELECT p.payment_id, p.receipt_number, p.tenant_id, t.name AS school_name, p.invoice_id, i.invoice_number, p.amount, p.currency_code, p.method, p.reference, p.paid_on
          FROM billing.payment p JOIN billing.invoice i ON i.invoice_id = p.invoice_id JOIN core.tenant t ON t.tenant_id = p.tenant_id
         WHERE p.status = 'Success' AND (v_tenant IS NULL OR p.tenant_id = v_tenant) AND (v_method IS NULL OR p.method = v_method)
           AND (v_from IS NULL OR p.paid_on::date >= v_from) AND (v_to IS NULL OR p.paid_on::date <= v_to)
           AND (v_search IS NULL OR p.receipt_number ILIKE '%'||v_search||'%' OR i.invoice_number ILIKE '%'||v_search||'%' OR t.name ILIKE '%'||v_search||'%' OR p.reference ILIKE '%'||v_search||'%')
         ORDER BY p.paid_on DESC, p.payment_id DESC OFFSET (v_page-1)*v_size LIMIT v_size) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items, 'page', v_page, 'page_size', v_size, 'total_count', v_total, 'total_amount', v_sum));
END; $$;

-- Receipt data. Payload: {payment_id}  (tenant forced when p_tenant_id <> 0)
CREATE OR REPLACE FUNCTION billing.fn_payment_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p billing.payment%ROWTYPE; i billing.invoice%ROWTYPE; t core.tenant%ROWTYPE;
BEGIN
    SELECT * INTO p FROM billing.payment WHERE payment_id = (p_payload->>'payment_id')::bigint AND status = 'Success' AND (p_tenant_id = 0 OR tenant_id = p_tenant_id);
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Receipt not found','data',NULL); END IF;
    SELECT * INTO i FROM billing.invoice WHERE invoice_id = p.invoice_id;
    SELECT * INTO t FROM core.tenant WHERE tenant_id = p.tenant_id;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'payment_id', p.payment_id, 'receipt_number', p.receipt_number, 'amount', p.amount, 'currency_code', p.currency_code, 'method', p.method,
        'reference', p.reference, 'paid_on', p.paid_on, 'tenant_id', p.tenant_id, 'school_name', t.name, 'school_address', t.school_address,
        'school_phone', t.school_phone, 'invoice_id', i.invoice_id, 'invoice_number', i.invoice_number, 'plan_name', i.plan_name, 'billing_cycle', i.billing_cycle,
        'period_start', i.period_start, 'period_end', i.period_end, 'student_count', i.student_count, 'invoice_total', i.total_amount,
        'invoice_paid', i.amount_paid, 'invoice_balance', i.total_amount - i.amount_paid, 'invoice_status', i.status));
END; $$;

-- =============================================================================
-- Notifications
-- =============================================================================
-- Payload: {unread_only?, page, page_size}. School callers (p_tenant_id <> 0) see only their own; owner (0) sees all schools' Owner notifications.
CREATE OR REPLACE FUNCTION billing.fn_notification_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_aud text := CASE WHEN p_tenant_id = 0 THEN 'Owner' ELSE 'School' END;
    v_unread boolean := COALESCE((p_payload->>'unread_only')::boolean, false);
    v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
    v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,20),1),100);
    v_items jsonb; v_total bigint; v_unread_count bigint;
BEGIN
    SELECT count(*) INTO v_total FROM billing.notification n WHERE n.audience = v_aud AND (p_tenant_id = 0 OR n.tenant_id = p_tenant_id) AND (NOT v_unread OR NOT n.is_read);
    SELECT count(*) INTO v_unread_count FROM billing.notification n WHERE n.audience = v_aud AND (p_tenant_id = 0 OR n.tenant_id = p_tenant_id) AND NOT n.is_read;
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.notification_id DESC), '[]'::jsonb) INTO v_items FROM (
        SELECT n.notification_id, n.tenant_id, t.name AS school_name, n.kind, n.severity, n.title, n.body, n.invoice_id, n.is_read, n.created_at
          FROM billing.notification n JOIN core.tenant t ON t.tenant_id = n.tenant_id
         WHERE n.audience = v_aud AND (p_tenant_id = 0 OR n.tenant_id = p_tenant_id) AND (NOT v_unread OR NOT n.is_read)
         ORDER BY n.created_at DESC, n.notification_id DESC OFFSET (v_page-1)*v_size LIMIT v_size) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items, 'page', v_page, 'page_size', v_size, 'total_count', v_total, 'unread_count', v_unread_count));
END; $$;

-- Payload: {notification_id?}  (omit = mark all as read)
CREATE OR REPLACE FUNCTION billing.fn_notification_read(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_aud text := CASE WHEN p_tenant_id = 0 THEN 'Owner' ELSE 'School' END; v_id bigint := NULLIF(p_payload->>'notification_id','')::bigint;
BEGIN
    UPDATE billing.notification SET is_read = true
     WHERE audience = v_aud AND (p_tenant_id = 0 OR tenant_id = p_tenant_id) AND NOT is_read AND (v_id IS NULL OR notification_id = v_id);
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

-- =============================================================================
-- Owner: dashboard, schools, onboarding, access control
-- =============================================================================
CREATE OR REPLACE FUNCTION billing.fn_dashboard(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_today date := billing.fn_today(); v jsonb; v_over jsonb; v_recent jsonb; v_exp jsonb; v_month numeric; v_year numeric; v_out numeric; v_mrr numeric;
BEGIN
    PERFORM billing._recalc_all();
    SELECT COALESCE(sum(amount),0) INTO v_month FROM billing.payment WHERE status = 'Success' AND date_trunc('month', paid_on AT TIME ZONE 'Asia/Kolkata') = date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata');
    SELECT COALESCE(sum(amount),0) INTO v_year FROM billing.payment WHERE status = 'Success' AND date_trunc('year', paid_on AT TIME ZONE 'Asia/Kolkata') = date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata');
    SELECT COALESCE(sum(total_amount - amount_paid),0) INTO v_out FROM billing.invoice WHERE status IN ('Pending','Partial');
    SELECT COALESCE(sum(
        ((s.base_price + s.per_student_price * billing.fn_student_count(s.tenant_id)) * (1 - s.discount_percent / 100)) / CASE WHEN s.billing_cycle = 'Yearly' THEN 12 ELSE 1 END), 0)
      INTO v_mrr FROM billing.subscription s WHERE s.status IN ('Trial','Active','Grace');
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.days_overdue DESC), '[]'::jsonb) INTO v_over FROM (
        SELECT i.tenant_id, t.name AS school_name, i.invoice_id, i.invoice_number, i.due_date, i.total_amount - i.amount_paid AS balance, i.currency_code,
               v_today - i.due_date AS days_overdue, s.status AS subscription_status
          FROM billing.invoice i JOIN core.tenant t ON t.tenant_id = i.tenant_id JOIN billing.subscription s ON s.subscription_id = i.subscription_id
         WHERE i.status IN ('Pending','Partial') AND i.due_date < v_today ORDER BY i.due_date LIMIT 20) x;
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO v_exp FROM (
        SELECT s.tenant_id, t.name AS school_name, s.plan_name, s.current_period_end, s.current_period_end - v_today AS days_left, s.status
          FROM billing.subscription s JOIN core.tenant t ON t.tenant_id = s.tenant_id
         WHERE s.status IN ('Trial','Active') AND s.current_period_end BETWEEN v_today AND v_today + 7 ORDER BY s.current_period_end LIMIT 20) x;
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO v_recent FROM (
        SELECT p.payment_id, p.receipt_number, t.name AS school_name, p.amount, p.currency_code, p.method, p.paid_on
          FROM billing.payment p JOIN core.tenant t ON t.tenant_id = p.tenant_id WHERE p.status = 'Success' ORDER BY p.paid_on DESC LIMIT 8) x;
    v := jsonb_build_object(
        'schools_total', (SELECT count(*) FROM core.tenant),
        'schools_disabled', (SELECT count(*) FROM core.tenant WHERE status = 'Suspended'),
        'schools_no_plan', (SELECT count(*) FROM core.tenant t WHERE NOT EXISTS (SELECT 1 FROM billing.subscription s WHERE s.tenant_id = t.tenant_id)),
        'trial', (SELECT count(*) FROM billing.subscription WHERE status = 'Trial'),
        'active', (SELECT count(*) FROM billing.subscription WHERE status = 'Active'),
        'grace', (SELECT count(*) FROM billing.subscription WHERE status = 'Grace'),
        'expired', (SELECT count(*) FROM billing.subscription WHERE status = 'Expired'),
        'cancelled', (SELECT count(*) FROM billing.subscription WHERE status = 'Cancelled'),
        'collected_this_month', v_month, 'collected_this_year', v_year, 'outstanding', v_out, 'monthly_recurring_estimate', round(v_mrr,2),
        'overdue_count', (SELECT count(*) FROM billing.invoice WHERE status IN ('Pending','Partial') AND due_date < v_today), 'overdue', v_over, 'expiring_soon', v_exp, 'recent_payments', v_recent,
        'unread_notifications', (SELECT count(*) FROM billing.notification WHERE audience = 'Owner' AND NOT is_read));
    RETURN jsonb_build_object('result_code',0,'message','Success','data',v);
END; $$;

-- Payload: {search?, status? (Trial|Active|Grace|Expired|Cancelled|None|Disabled|Overdue), page, page_size}
CREATE OR REPLACE FUNCTION billing.fn_school_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_search text := NULLIF(trim(COALESCE(p_payload->>'search','')),''); v_status text := NULLIF(p_payload->>'status','');
    v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1);
    v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,20),1),100);
    v_today date := billing.fn_today(); v_total bigint; v_items jsonb;
BEGIN
    PERFORM billing._recalc_all();
    WITH r AS (
        SELECT t.tenant_id, t.name, t.code, t.status AS tenant_status, t.access_note, t.created_at,
               s.plan_name, s.billing_cycle, s.status AS sub_status, s.current_period_end, s.grace_days, s.auto_restrict,
               s.base_price, s.per_student_price, s.discount_percent, s.currency_code, s.contact_name, s.contact_phone,
               (SELECT count(*) FROM academics.student st WHERE st.tenant_id = t.tenant_id AND st.status = 'Active')::int AS student_count,
               COALESCE((SELECT sum(i.total_amount - i.amount_paid) FROM billing.invoice i WHERE i.tenant_id = t.tenant_id AND i.status IN ('Pending','Partial')),0) AS outstanding,
               EXISTS (SELECT 1 FROM billing.invoice i WHERE i.tenant_id = t.tenant_id AND i.status IN ('Pending','Partial') AND i.due_date < v_today) AS is_overdue
          FROM core.tenant t LEFT JOIN billing.subscription s ON s.tenant_id = t.tenant_id
         WHERE (v_search IS NULL OR t.name ILIKE '%'||v_search||'%' OR t.code ILIKE '%'||v_search||'%')
    ), f AS (
        SELECT * FROM r WHERE v_status IS NULL
            OR (v_status = 'None' AND r.sub_status IS NULL) OR (v_status = 'Disabled' AND r.tenant_status = 'Suspended')
            OR (v_status = 'Overdue' AND r.is_overdue) OR (v_status NOT IN ('None','Disabled','Overdue') AND r.sub_status = v_status)
    ), pg AS (
        SELECT * FROM f ORDER BY tenant_id OFFSET (v_page-1)*v_size LIMIT v_size
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(pg) ORDER BY pg.tenant_id), '[]'::jsonb), (SELECT count(*) FROM f) INTO v_items, v_total FROM pg;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items, 'page', v_page, 'page_size', v_size, 'total_count', v_total));
END; $$;
-- Payload: {tenant_id}
CREATE OR REPLACE FUNCTION billing.fn_school_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tenant integer := (p_payload->>'tenant_id')::integer; t core.tenant%ROWTYPE; s billing.subscription%ROWTYPE; v_sub jsonb; v_users jsonb; v_inv jsonb; v_pay jsonb; v_cnt int; v_gross numeric;
BEGIN
    PERFORM billing._recalc_all();
    SELECT * INTO t FROM core.tenant WHERE tenant_id = v_tenant;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','School not found','data',NULL); END IF;
    v_cnt := billing.fn_student_count(v_tenant);
    SELECT * INTO s FROM billing.subscription WHERE tenant_id = v_tenant;
    IF FOUND THEN
        v_gross := s.base_price + round(s.per_student_price * v_cnt, 2);
        v_sub := to_jsonb(s) || jsonb_build_object('days_left', s.current_period_end - billing.fn_today(), 'grace_end', s.current_period_end + s.grace_days,
            'restricted', (s.status = 'Expired' AND s.auto_restrict), 'estimated_next_amount', v_gross - round(v_gross * s.discount_percent / 100, 2),
            'pricing_model', CASE WHEN s.per_student_price > 0 AND s.base_price > 0 THEN 'Hybrid' WHEN s.per_student_price > 0 THEN 'PerStudent' ELSE 'Flat' END);
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'username', u.username, 'full_name', u.full_name, 'email', u.email, 'is_active', u.is_active,
           'last_login_at', u.last_login_at, 'roles', (SELECT COALESCE(jsonb_agg(r.name), '[]'::jsonb) FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id))
           ORDER BY u.user_id), '[]'::jsonb) INTO v_users
      FROM core.app_user u WHERE u.tenant_id = v_tenant
       AND EXISTS (SELECT 1 FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id AND r.name IN ('SchoolAdmin','Principal'));
    v_inv := (billing.fn_invoice_list(0, jsonb_build_object('tenant_id', v_tenant, 'page_size', 12)))->'data'->'items';
    v_pay := (billing.fn_payment_list(0, jsonb_build_object('tenant_id', v_tenant, 'page_size', 12)))->'data'->'items';
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'tenant_id', t.tenant_id, 'name', t.name, 'code', t.code, 'tenant_status', t.status, 'access_note', t.access_note, 'created_at', t.created_at,
        'school_phone', t.school_phone, 'school_email', t.school_email, 'school_address', t.school_address,
        'student_count', v_cnt, 'subscription', v_sub, 'admins', v_users, 'invoices', v_inv, 'payments', v_pay));
END; $$;

-- Onboard a school. Payload: {name, code, school_phone?, school_email?, school_address?, currency_code?, admin_username, admin_full_name?, admin_email?,
--   password_hash, password_salt, plan_id?, + subscription fields, actor_user_id?}
CREATE OR REPLACE FUNCTION billing.fn_school_create(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_name text := trim(COALESCE(p_payload->>'name','')); v_code text := lower(trim(COALESCE(p_payload->>'code','')));
    v_user text := trim(COALESCE(p_payload->>'admin_username','')); v_tid integer; v_res jsonb; v_sub jsonb; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    IF v_name = '' THEN RETURN jsonb_build_object('result_code',3,'message','School name is required','data',NULL); END IF;
    IF v_code !~ '^[a-z0-9][a-z0-9_-]{1,29}$' THEN RETURN jsonb_build_object('result_code',3,'message','School code must be 2-30 lowercase letters, digits, - or _','data',NULL); END IF;
    IF v_user !~ '^[A-Za-z0-9._-]{3,60}$' THEN RETURN jsonb_build_object('result_code',3,'message','Admin username must be 3-60 letters, digits, . _ or -','data',NULL); END IF;
    IF COALESCE(p_payload->>'password_hash','') = '' THEN RETURN jsonb_build_object('result_code',3,'message','Admin password is required','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM core.tenant WHERE code = v_code) THEN RETURN jsonb_build_object('result_code',7,'message','A school with this code already exists','data',NULL); END IF;
    IF EXISTS (SELECT 1 FROM core.app_user WHERE lower(username) = lower(v_user)) THEN RETURN jsonb_build_object('result_code',7,'message','This username is already taken','data',NULL); END IF;
    IF NULLIF(p_payload->>'plan_id','') IS NULL THEN RETURN jsonb_build_object('result_code',3,'message','Choose a plan','data',NULL); END IF;
    INSERT INTO core.tenant (name, code, status, subscription_plan, currency_code, time_zone, locale, school_phone, school_email, school_address)
    VALUES (left(v_name,200), v_code, 'Active', 'Subscription', COALESCE(NULLIF(upper(p_payload->>'currency_code'),''),'INR'), 'Asia/Kolkata', 'en-IN',
            NULLIF(trim(COALESCE(p_payload->>'school_phone','')),''), NULLIF(trim(COALESCE(p_payload->>'school_email','')),''), NULLIF(trim(COALESCE(p_payload->>'school_address','')),''))
    RETURNING tenant_id INTO v_tid;
    INSERT INTO core.campus (tenant_id, name, code, is_primary) VALUES (v_tid, left(v_name,180) || ' Main Campus', 'main', true);
    v_res := core.fn_upsert_user(v_tid, jsonb_build_object('username', v_user, 'email', NULLIF(p_payload->>'admin_email',''), 'full_name', COALESCE(NULLIF(p_payload->>'admin_full_name',''), v_user),
             'password_hash', p_payload->>'password_hash', 'password_salt', p_payload->>'password_salt', 'roles', jsonb_build_array('SchoolAdmin')));
    IF (v_res->>'result_code')::int <> 0 THEN RAISE EXCEPTION '%', v_res->>'message'; END IF;
    v_sub := billing.fn_subscription_save(0, (p_payload - 'name' - 'code' - 'password_hash' - 'password_salt') || jsonb_build_object('tenant_id', v_tid,
             'contact_name', COALESCE(NULLIF(p_payload->>'contact_name',''), NULLIF(p_payload->>'admin_full_name','')),
             'contact_email', COALESCE(NULLIF(p_payload->>'contact_email',''), NULLIF(p_payload->>'admin_email','')),
             'contact_phone', COALESCE(NULLIF(p_payload->>'contact_phone',''), NULLIF(p_payload->>'school_phone',''))));
    IF (v_sub->>'result_code')::int <> 0 THEN RAISE EXCEPTION '%', v_sub->>'message'; END IF;
    PERFORM billing._audit(v_tid, v_actor, 'school.create', 'tenant', v_tid::text, jsonb_build_object('name', v_name, 'code', v_code));
    RETURN jsonb_build_object('result_code',0,'message','School created','data',jsonb_build_object('tenant_id', v_tid));
EXCEPTION
    WHEN unique_violation THEN RETURN jsonb_build_object('result_code',7,'message','School code or username already exists','data',NULL);
    WHEN OTHERS THEN RETURN jsonb_build_object('result_code',3,'message',SQLERRM,'data',NULL);
END; $$;

-- Enable/disable every login of a school. Payload: {tenant_id, enabled, reason?, actor_user_id?}
CREATE OR REPLACE FUNCTION billing.fn_tenant_set_access(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_tenant integer := (p_payload->>'tenant_id')::integer; v_on boolean := COALESCE((p_payload->>'enabled')::boolean, true); v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    UPDATE core.tenant SET status = CASE WHEN v_on THEN 'Active' ELSE 'Suspended' END,
           access_note = CASE WHEN v_on THEN NULL ELSE left(NULLIF(trim(COALESCE(p_payload->>'reason','')),''),300) END, updated_at = now()
     WHERE tenant_id = v_tenant;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','School not found','data',NULL); END IF;
    IF NOT v_on THEN
        UPDATE core.user_session SET revoked_at = now() WHERE tenant_id = v_tenant AND revoked_at IS NULL;
    END IF;
    PERFORM billing._audit(v_tenant, v_actor, CASE WHEN v_on THEN 'school.enable' ELSE 'school.disable' END, 'tenant', v_tenant::text, jsonb_build_object('reason', p_payload->>'reason'));
    RETURN jsonb_build_object('result_code',0,'message',CASE WHEN v_on THEN 'School logins enabled' ELSE 'School logins disabled' END,'data',NULL);
END; $$;

-- Payload: {user_id, active, actor_user_id?}. Only school users (never platform admins).
CREATE OR REPLACE FUNCTION billing.fn_user_set_active(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_user bigint := (p_payload->>'user_id')::bigint; v_on boolean := COALESCE((p_payload->>'active')::boolean, true); u core.app_user%ROWTYPE; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO u FROM core.app_user WHERE user_id = v_user AND tenant_id IS NOT NULL;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','User not found','data',NULL); END IF;
    UPDATE core.app_user SET is_active = v_on, failed_attempts = CASE WHEN v_on THEN 0 ELSE failed_attempts END, locked_until = CASE WHEN v_on THEN NULL ELSE locked_until END, updated_at = now() WHERE user_id = v_user;
    IF NOT v_on THEN UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_user AND revoked_at IS NULL; END IF;
    PERFORM billing._audit(u.tenant_id, v_actor, CASE WHEN v_on THEN 'user.enable' ELSE 'user.disable' END, 'user', v_user::text, jsonb_build_object('username', u.username));
    RETURN jsonb_build_object('result_code',0,'message',CASE WHEN v_on THEN 'Login enabled' ELSE 'Login disabled' END,'data',NULL);
END; $$;

-- Payload: {user_id, password_hash, password_salt, actor_user_id?}
CREATE OR REPLACE FUNCTION billing.fn_user_reset_password(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_user bigint := (p_payload->>'user_id')::bigint; u core.app_user%ROWTYPE; v_actor bigint := NULLIF(p_payload->>'actor_user_id','')::bigint;
BEGIN
    SELECT * INTO u FROM core.app_user WHERE user_id = v_user AND tenant_id IS NOT NULL;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','User not found','data',NULL); END IF;
    UPDATE core.app_user SET password_hash = p_payload->>'password_hash', password_salt = p_payload->>'password_salt', failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE user_id = v_user;
    UPDATE core.user_session SET revoked_at = now() WHERE user_id = v_user AND revoked_at IS NULL;
    PERFORM billing._audit(u.tenant_id, v_actor, 'user.reset_password', 'user', v_user::text, jsonb_build_object('username', u.username));
    RETURN jsonb_build_object('result_code',0,'message','Password reset','data',NULL);
END; $$;

-- =============================================================================
-- WhatsApp billing messages (owner view across schools)
-- =============================================================================
-- Payload: {status?, search?, page, page_size}
CREATE OR REPLACE FUNCTION billing.fn_message_list(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_status text := NULLIF(p_payload->>'status',''); v_search text := NULLIF(trim(COALESCE(p_payload->>'search','')),'');
    v_page int := GREATEST(COALESCE(NULLIF(p_payload->>'page','')::int,1),1); v_size int := LEAST(GREATEST(COALESCE(NULLIF(p_payload->>'page_size','')::int,20),1),100);
    v_total bigint; v_items jsonb;
BEGIN
    SELECT count(*) INTO v_total FROM core.message_outbox o JOIN core.tenant t ON t.tenant_id = o.tenant_id
     WHERE o.category = 'Billing' AND (v_status IS NULL OR o.status = v_status) AND (v_search IS NULL OR t.name ILIKE '%'||v_search||'%' OR o.phone ILIKE '%'||v_search||'%');
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.outbox_id DESC), '[]'::jsonb) INTO v_items FROM (
        SELECT o.outbox_id, o.tenant_id, t.name AS school_name, o.recipient_name, o.phone, o.body, o.status, o.error, o.created_at, o.sent_at
          FROM core.message_outbox o JOIN core.tenant t ON t.tenant_id = o.tenant_id
         WHERE o.category = 'Billing' AND (v_status IS NULL OR o.status = v_status) AND (v_search IS NULL OR t.name ILIKE '%'||v_search||'%' OR o.phone ILIKE '%'||v_search||'%')
         ORDER BY o.created_at DESC, o.outbox_id DESC OFFSET (v_page-1)*v_size LIMIT v_size) x;
    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object('items', v_items, 'page', v_page, 'page_size', v_size, 'total_count', v_total));
END; $$;

-- Payload: {outbox_id, status}  (owner marks a queued message as sent after opening WhatsApp)
CREATE OR REPLACE FUNCTION billing.fn_message_mark(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    IF COALESCE(p_payload->>'status','') NOT IN ('Sent','Pending','Skipped') THEN RETURN jsonb_build_object('result_code',3,'message','Invalid status','data',NULL); END IF;
    UPDATE core.message_outbox SET status = p_payload->>'status', error = NULL, sent_at = CASE WHEN p_payload->>'status' = 'Sent' THEN now() ELSE sent_at END
     WHERE outbox_id = (p_payload->>'outbox_id')::bigint AND category = 'Billing';
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code',4,'message','Message not found','data',NULL); END IF;
    RETURN jsonb_build_object('result_code',0,'message','Updated','data',NULL);
END; $$;

-- =============================================================================
-- Login / session: disabled schools cannot sign in; open sessions stop working.
-- (Replaces the functions from module 25; adds tenant_status/access_note.)
-- =============================================================================
-- Custom (school-defined) roles keep a unique internal name; display_name is what users see (module 41).
ALTER TABLE core.role ADD COLUMN IF NOT EXISTS display_name varchar(80) NULL;
-- A login created by an admin with a temporary password must pick its own password on first sign-in (module 42).
ALTER TABLE core.app_user ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION core.fn_authenticate(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_username text := p_payload->>'username';
    v_user     core.app_user%ROWTYPE;
    v_roles    jsonb;
    v_perms    jsonb;
    v_tenant_name text; v_tenant_status text; v_access_note text;
    v_student_id bigint;
BEGIN
    IF v_username IS NULL OR length(v_username) = 0 THEN
        RETURN jsonb_build_object('result_code', 3, 'message', 'username required', 'data', NULL);
    END IF;
    SELECT * INTO v_user
      FROM core.app_user u
     WHERE lower(u.username) = lower(v_username)
       AND (p_tenant_id = 0 OR u.tenant_id = p_tenant_id OR u.tenant_id IS NULL)
     ORDER BY u.tenant_id NULLS FIRST
     LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result_code', 4, 'message', 'Not found', 'data', NULL);
    END IF;
    SELECT jsonb_agg(COALESCE(r.display_name, r.name)) INTO v_roles
      FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id
     WHERE ur.user_id = v_user.user_id;
    SELECT jsonb_agg(DISTINCT p.code) INTO v_perms
      FROM core.user_role ur
      JOIN core.role_permission rp ON rp.role_id = ur.role_id
      JOIN core.permission p ON p.permission_id = rp.permission_id
     WHERE ur.user_id = v_user.user_id;
    SELECT name, status, access_note INTO v_tenant_name, v_tenant_status, v_access_note FROM core.tenant WHERE tenant_id = v_user.tenant_id;
    SELECT student_id INTO v_student_id
      FROM academics.student WHERE user_id = v_user.user_id AND tenant_id = v_user.tenant_id LIMIT 1;
    RETURN jsonb_build_object(
        'result_code', 0, 'message', 'Success',
        'data', jsonb_build_object(
            'user_id', v_user.user_id, 'tenant_id', v_user.tenant_id, 'username', v_user.username,
            'email', v_user.email, 'full_name', v_user.full_name,
            'password_hash', v_user.password_hash, 'password_salt', v_user.password_salt,
            'is_active', v_user.is_active, 'locked_until', v_user.locked_until,
            'tenant_name', v_tenant_name, 'tenant_status', v_tenant_status, 'access_note', v_access_note,
            'student_id', v_student_id,
            'must_change_password', v_user.must_change_password,
            'roles', COALESCE(v_roles, '[]'::jsonb), 'permissions', COALESCE(v_perms, '[]'::jsonb)));
END;
$$;

CREATE OR REPLACE FUNCTION core.fn_validate_session(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_token text := p_payload->>'token';
    v_sess  core.user_session%ROWTYPE;
    v_user  core.app_user%ROWTYPE;
    v_roles jsonb; v_perms jsonb; v_student_id bigint;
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
    SELECT jsonb_agg(COALESCE(r.display_name, r.name)) INTO v_roles
      FROM core.user_role ur JOIN core.role r ON r.role_id = ur.role_id WHERE ur.user_id = v_user.user_id;
    SELECT jsonb_agg(DISTINCT p.code) INTO v_perms
      FROM core.user_role ur
      JOIN core.role_permission rp ON rp.role_id = ur.role_id
      JOIN core.permission p ON p.permission_id = rp.permission_id
     WHERE ur.user_id = v_user.user_id;
    SELECT student_id INTO v_student_id
      FROM academics.student WHERE user_id = v_user.user_id AND tenant_id = v_user.tenant_id LIMIT 1;
    RETURN jsonb_build_object('result_code', 0, 'message', 'Success',
        'data', jsonb_build_object(
            'user_id', v_user.user_id, 'tenant_id', v_user.tenant_id, 'username', v_user.username,
            'email', v_user.email, 'student_id', v_student_id,
            'roles', COALESCE(v_roles,'[]'::jsonb), 'permissions', COALESCE(v_perms,'[]'::jsonb)));
END;
$$;

-- =============================================================================
-- Platform owner: a role separate from SaaSSuperAdmin (which stays a school-side account).
-- The owner portal accepts only PlatformOwner; the school sign-in refuses it.
-- =============================================================================
INSERT INTO core.role (name, description) VALUES ('PlatformOwner', 'Project owner: subscriptions, schools and payments (owner portal only)')
ON CONFLICT (name) DO NOTHING;
INSERT INTO core.permission (code, module, description) VALUES ('platform.owner', 'Platform', 'Owner portal access')
ON CONFLICT (code) DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p WHERE r.name = 'PlatformOwner' AND p.code = 'platform.owner'
ON CONFLICT DO NOTHING;
