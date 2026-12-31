-- =============================================================================
-- EduNestIO :: Module 44 - Student and staff ID cards
-- * Permission idcard.generate (SchoolAdmin, Principal).
-- * Staff get a photo (academics.teacher.photo_url). Student photo_url is widened to
--   text so an uploaded photo (small data URL) fits.
-- * Read functions feed the ID card screen and the PDF generator (single or bulk).
-- The PDF itself is built in the API (QuestPDF) in the format the admin picks.
-- Safe to re-run.
-- =============================================================================
INSERT INTO core.permission (code, module, description) VALUES
 ('idcard.generate', 'IdCards', 'Generate and print student and staff ID cards')
ON CONFLICT (code) DO NOTHING;
INSERT INTO core.role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM core.role r CROSS JOIN core.permission p
 WHERE r.name IN ('SchoolAdmin', 'Principal') AND p.code = 'idcard.generate'
ON CONFLICT DO NOTHING;

ALTER TABLE academics.teacher ADD COLUMN IF NOT EXISTS photo_url text NULL;
ALTER TABLE academics.student ALTER COLUMN photo_url TYPE text;

-- -----------------------------------------------------------------------------
-- Filter lists for the ID card screen: classes with sections, staff positions.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION academics.fn_idcard_options(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE v_classes jsonb; v_positions jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('class_id', c.class_id, 'name', c.name,
             'sections', COALESCE((SELECT jsonb_agg(jsonb_build_object('section_id', s.section_id, 'name', s.name) ORDER BY s.name)
                                     FROM academics.class_section s WHERE s.class_id = c.class_id AND s.tenant_id = p_tenant_id), '[]'::jsonb))
             ORDER BY c.ordinal NULLS LAST, c.name), '[]'::jsonb)
      INTO v_classes FROM academics.school_class c WHERE c.tenant_id = p_tenant_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('position_id', sp.position_id, 'name', sp.name) ORDER BY sp.name), '[]'::jsonb)
      INTO v_positions FROM academics.staff_position sp WHERE sp.tenant_id = p_tenant_id AND sp.is_active;
    RETURN jsonb_build_object('result_code', 0, 'message', 'Success',
        'data', jsonb_build_object('classes', v_classes, 'positions', v_positions));
END; $$;

-- -----------------------------------------------------------------------------
-- Students for ID cards.
-- Payload: { class_id?, section_id?, search?, student_ids?[], include_photo?, include_inactive? }
-- include_photo=false (list screen) returns has_photo only, never the image.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION academics.fn_idcard_students(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_class   bigint  := NULLIF(p_payload->>'class_id', '')::bigint;
    v_section bigint  := NULLIF(p_payload->>'section_id', '')::bigint;
    v_search  text    := NULLIF(trim(p_payload->>'search'), '');
    v_photo   boolean := COALESCE((p_payload->>'include_photo')::boolean, false);
    v_all     boolean := COALESCE((p_payload->>'include_inactive')::boolean, false);
    v_ids     bigint[];
    v jsonb;
BEGIN
    IF jsonb_typeof(p_payload->'student_ids') = 'array' THEN
        SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'student_ids') x;
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.class_ord NULLS LAST, x.class_name, x.section_name, x.roll_sort, x.full_name), '[]'::jsonb) INTO v FROM (
        SELECT s.student_id, s.admission_number, s.roll_number,
               trim(concat_ws(' ', s.first_name, s.middle_name, s.last_name)) AS full_name,
               s.gender, s.date_of_birth, s.blood_group, s.guardian_name, s.guardian_relation,
               COALESCE(s.guardian_phone, s.phone) AS phone,
               concat_ws(', ', NULLIF(s.address_line1, ''), NULLIF(s.city, '')) AS address,
               c.name AS class_name, sec.name AS section_name, c.ordinal AS class_ord,
               CASE WHEN s.roll_number ~ '^\d+$' THEN lpad(s.roll_number, 10, '0') ELSE s.roll_number END AS roll_sort,
               s.status, (s.photo_url IS NOT NULL AND s.photo_url <> '') AS has_photo,
               CASE WHEN v_photo THEN s.photo_url END AS photo_url
          FROM academics.student s
          LEFT JOIN academics.school_class c ON c.class_id = s.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = s.section_id
         WHERE s.tenant_id = p_tenant_id
           AND (v_all OR s.status = 'Active')
           AND (v_ids IS NULL OR s.student_id = ANY (v_ids))
           AND (v_class IS NULL OR s.class_id = v_class)
           AND (v_section IS NULL OR s.section_id = v_section)
           AND (v_search IS NULL OR s.admission_number ILIKE '%' || v_search || '%'
                OR concat_ws(' ', s.first_name, s.middle_name, s.last_name) ILIKE '%' || v_search || '%')
         LIMIT 2000) x;
    RETURN jsonb_build_object('result_code', 0, 'message', 'Success', 'data', jsonb_build_object('items', v));
END; $$;

-- -----------------------------------------------------------------------------
-- Staff for ID cards.
-- Payload: { position_id?, search?, teacher_ids?[], include_photo?, include_inactive? }
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION academics.fn_idcard_staff(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_pos    bigint  := NULLIF(p_payload->>'position_id', '')::bigint;
    v_search text    := NULLIF(trim(p_payload->>'search'), '');
    v_photo  boolean := COALESCE((p_payload->>'include_photo')::boolean, false);
    v_all    boolean := COALESCE((p_payload->>'include_inactive')::boolean, false);
    v_ids    bigint[];
    v jsonb;
BEGIN
    IF jsonb_typeof(p_payload->'teacher_ids') = 'array' THEN
        SELECT array_agg(x::bigint) INTO v_ids FROM jsonb_array_elements_text(p_payload->'teacher_ids') x;
    END IF;
    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.full_name), '[]'::jsonb) INTO v FROM (
        SELECT t.teacher_id, t.employee_code,
               trim(concat_ws(' ', t.first_name, t.last_name)) AS full_name,
               t.gender, t.date_of_birth, t.phone, t.email, t.joining_date, t.emergency_contact, t.address,
               COALESCE(NULLIF(t.designation, ''), sp.name) AS designation, sp.name AS position_name,
               t.status, (t.photo_url IS NOT NULL AND t.photo_url <> '') AS has_photo,
               CASE WHEN v_photo THEN t.photo_url END AS photo_url
          FROM academics.teacher t
          LEFT JOIN academics.staff_position sp ON sp.position_id = t.position_id
         WHERE t.tenant_id = p_tenant_id
           AND (v_all OR t.status IN ('Active', 'OnLeave'))
           AND (v_ids IS NULL OR t.teacher_id = ANY (v_ids))
           AND (v_pos IS NULL OR t.position_id = v_pos)
           AND (v_search IS NULL OR t.employee_code ILIKE '%' || v_search || '%'
                OR concat_ws(' ', t.first_name, t.last_name) ILIKE '%' || v_search || '%')
         LIMIT 2000) x;
    RETURN jsonb_build_object('result_code', 0, 'message', 'Success', 'data', jsonb_build_object('items', v));
END; $$;

-- -----------------------------------------------------------------------------
-- Set or clear the photo used on an ID card.
-- Payload: { kind: 'student'|'staff', id, photo_url (data URL or null) }
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION academics.fn_idcard_set_photo(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_kind  text   := p_payload->>'kind';
    v_id    bigint := (p_payload->>'id')::bigint;
    v_photo text   := NULLIF(p_payload->>'photo_url', '');
BEGIN
    IF v_kind = 'student' THEN
        UPDATE academics.student SET photo_url = v_photo, updated_at = now() WHERE student_id = v_id AND tenant_id = p_tenant_id;
    ELSIF v_kind = 'staff' THEN
        UPDATE academics.teacher SET photo_url = v_photo, updated_at = now() WHERE teacher_id = v_id AND tenant_id = p_tenant_id;
    ELSE
        RETURN jsonb_build_object('result_code', 3, 'message', 'Unknown card type', 'data', NULL);
    END IF;
    IF NOT FOUND THEN RETURN jsonb_build_object('result_code', 4, 'message', 'Not found', 'data', NULL); END IF;
    RETURN jsonb_build_object('result_code', 0, 'message', CASE WHEN v_photo IS NULL THEN 'Photo removed' ELSE 'Photo saved' END, 'data', NULL);
END; $$;
