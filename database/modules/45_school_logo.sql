-- =============================================================================
-- EduNestIO :: Module 45 - School logo and header branding
-- * core.tenant.logo_url: the school's logo (small PNG/JPEG data URL), set by the
--   school admin in Settings.
-- * core.fn_tenant_branding_get: name, address, phone, email and logo, shown in the
--   portal header to everyone in the school (admin, staff, students, guardians).
-- Kept out of fn_tenant_settings_get so ordinary settings reads stay small. Safe to re-run.
-- =============================================================================
ALTER TABLE core.tenant ADD COLUMN IF NOT EXISTS logo_url text NULL;

CREATE OR REPLACE FUNCTION core.fn_tenant_branding_get(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE v jsonb;
BEGIN
    SELECT jsonb_build_object('tenant_id', t.tenant_id, 'name', t.name, 'address', t.school_address,
             'phone', t.school_phone, 'email', t.school_email, 'logo_url', t.logo_url)
      INTO v FROM core.tenant t WHERE t.tenant_id = p_tenant_id;
    IF v IS NULL THEN RETURN jsonb_build_object('result_code', 4, 'message', 'School not found', 'data', NULL); END IF;
    RETURN jsonb_build_object('result_code', 0, 'message', 'Success', 'data', v);
END; $$;

-- Payload: { logo_url } (data URL, or null/'' to remove). The API validates the image.
CREATE OR REPLACE FUNCTION core.fn_tenant_logo_set(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_logo text := NULLIF(p_payload->>'logo_url', '');
BEGIN
    UPDATE core.tenant SET logo_url = v_logo, updated_at = now() WHERE tenant_id = p_tenant_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code', 4, 'message', 'School not found', 'data', NULL); END IF;
    RETURN jsonb_build_object('result_code', 0, 'message', CASE WHEN v_logo IS NULL THEN 'Logo removed' ELSE 'Logo saved' END, 'data', NULL);
END; $$;
