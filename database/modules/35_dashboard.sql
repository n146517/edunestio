-- =============================================================================
-- EduNestIO :: Module — Dashboard & analytics (35_dashboard.sql)
--   core.fn_dashboard_admin   : school-wide KPIs and 7-day / 6-month trends.
--   core.fn_dashboard_teacher : a teacher's day (periods, grading, own class).
-- Fee, admission, leave and messaging sections are only computed when the API
-- says the caller holds the matching permission. Idempotent.
-- Apply after modules 32, 33, 34.
-- =============================================================================

CREATE OR REPLACE FUNCTION core.fn_dashboard_admin(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_fees boolean := COALESCE((p_payload->>'include_fees')::boolean,false);
    v_adm  boolean := COALESCE((p_payload->>'include_admissions')::boolean,false);
    v_leave boolean := COALESCE((p_payload->>'include_leave')::boolean,false);
    v_msg  boolean := COALESCE((p_payload->>'include_messages')::boolean,false);
    v_students jsonb; v_teachers jsonb; v_att_today jsonb; v_att_trend jsonb; v_classes jsonb;
    v_fee_data jsonb := NULL; v_adm_data jsonb := NULL; v_leave_data jsonb := NULL; v_msg_data jsonb := NULL;
    v_activities jsonb; v_exams jsonb;
BEGIN
    SELECT jsonb_build_object('total', count(*) FILTER (WHERE status = 'Active'),
             'new_this_month', count(*) FILTER (WHERE status = 'Active' AND date_trunc('month', COALESCE(admission_date, created_at::date)) = date_trunc('month', current_date)),
             'male', count(*) FILTER (WHERE status = 'Active' AND lower(COALESCE(gender,'')) IN ('male','m')),
             'female', count(*) FILTER (WHERE status = 'Active' AND lower(COALESCE(gender,'')) IN ('female','f')),
             'inactive', count(*) FILTER (WHERE status <> 'Active'))
      INTO v_students FROM academics.student WHERE tenant_id = p_tenant_id;

    SELECT jsonb_build_object('total', count(*), 'active', count(*) FILTER (WHERE status = 'Active'),
             'on_leave', count(*) FILTER (WHERE status = 'OnLeave'))
      INTO v_teachers FROM academics.teacher WHERE tenant_id = p_tenant_id;

    SELECT jsonb_build_object('marked', count(*),
             'present', count(*) FILTER (WHERE status = 'Present'), 'absent', count(*) FILTER (WHERE status = 'Absent'),
             'late', count(*) FILTER (WHERE status = 'Late'), 'leave', count(*) FILTER (WHERE status = 'Leave'),
             'percent', CASE WHEN count(*) = 0 THEN NULL ELSE round(count(*) FILTER (WHERE status IN ('Present','Late'))::numeric / count(*) * 100, 1) END)
      INTO v_att_today FROM academics.attendance WHERE tenant_id = p_tenant_id AND attend_date = current_date;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('date', to_char(d,'Dy'), 'day', d::date,
             'percent', x.pct, 'marked', COALESCE(x.n,0)) ORDER BY d),'[]'::jsonb)
      INTO v_att_trend
      FROM generate_series(current_date - 6, current_date, interval '1 day') d
      LEFT JOIN (SELECT attend_date, count(*) n,
                        round(count(*) FILTER (WHERE status IN ('Present','Late'))::numeric / count(*) * 100, 1) pct
                   FROM academics.attendance WHERE tenant_id = p_tenant_id AND attend_date >= current_date - 6 GROUP BY attend_date) x
             ON x.attend_date = d::date;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_classes FROM (
        SELECT c.name AS class_name, count(s.student_id) AS students
          FROM academics.school_class c LEFT JOIN academics.student s ON s.class_id = c.class_id AND s.status = 'Active'
         WHERE c.tenant_id = p_tenant_id GROUP BY c.class_id, c.name ORDER BY c.class_id LIMIT 12) t;

    IF v_fees THEN
        v_fee_data := finance.fn_fee_overview(p_tenant_id, '{}'::jsonb)->'data';
    END IF;

    IF v_adm THEN
        SELECT jsonb_build_object('open', count(*) FILTER (WHERE stage IN ('New','Contacted','Application')),
                 'followups_due', count(*) FILTER (WHERE stage IN ('New','Contacted','Application') AND next_followup_at IS NOT NULL AND next_followup_at::date <= current_date),
                 'admitted_this_month', count(*) FILTER (WHERE stage = 'Admitted' AND date_trunc('month', COALESCE(updated_at, created_at)) = date_trunc('month', now())))
          INTO v_adm_data FROM academics.enquiry WHERE tenant_id = p_tenant_id;
    END IF;

    IF v_leave THEN
        SELECT jsonb_build_object('pending', count(*) FILTER (WHERE status = 'Pending'),
                 'today', count(*) FILTER (WHERE status = 'Approved' AND current_date BETWEEN from_date AND to_date))
          INTO v_leave_data FROM academics.leave_request WHERE tenant_id = p_tenant_id;
    END IF;

    IF v_msg THEN
        SELECT jsonb_build_object('sent_today', count(*) FILTER (WHERE status = 'Sent' AND sent_at::date = current_date),
                 'pending', count(*) FILTER (WHERE status = 'Pending'), 'failed', count(*) FILTER (WHERE status = 'Failed'))
          INTO v_msg_data FROM core.message_outbox WHERE tenant_id = p_tenant_id;
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_activities FROM (
        SELECT a.activity_id, a.title, a.activity_type, a.start_date, a.end_date, a.start_time::text AS start_time, a.venue, c.name AS class_name
          FROM academics.school_activity a LEFT JOIN academics.school_class c ON c.class_id = a.class_id
         WHERE a.tenant_id = p_tenant_id AND COALESCE(a.end_date, a.start_date) >= current_date
         ORDER BY a.start_date LIMIT 5) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_exams FROM (
        SELECT e.exam_id, e.name, e.exam_type, e.start_date, e.end_date, e.is_published
          FROM academics.exam e WHERE e.tenant_id = p_tenant_id AND COALESCE(e.end_date, e.start_date, e.exam_date) >= current_date
         ORDER BY COALESCE(e.start_date, e.exam_date) LIMIT 4) t;

    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'students',v_students,'teachers',v_teachers,'attendance_today',v_att_today,'attendance_trend',v_att_trend,
        'class_strength',v_classes,'fees',v_fee_data,'admissions',v_adm_data,'leave',v_leave_data,'messages',v_msg_data,
        'activities',v_activities,'exams',v_exams));
END; $$;

-- Payload: {user_id}
CREATE OR REPLACE FUNCTION core.fn_dashboard_teacher(p_tenant_id integer, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_uid bigint := (p_payload->>'user_id')::bigint; v_t academics.teacher%ROWTYPE;
        v_today jsonb; v_week_periods bigint; v_assign jsonb; v_class jsonb := NULL; v_activities jsonb; v_pending_leave bigint := 0;
BEGIN
    SELECT * INTO v_t FROM academics.teacher WHERE user_id = v_uid AND tenant_id = p_tenant_id;

    SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.period_no),'[]'::jsonb) INTO v_today FROM (
        SELECT ts.period_no, ts.start_time::text AS start_time, ts.end_time::text AS end_time, c.name AS class_name,
               sec.name AS section_name, sub.name AS subject_name, ts.room
          FROM academics.timetable_slot ts
          LEFT JOIN academics.school_class c ON c.class_id = ts.class_id
          LEFT JOIN academics.class_section sec ON sec.section_id = ts.section_id
          LEFT JOIN academics.subject sub ON sub.subject_id = ts.subject_id
         WHERE ts.tenant_id = p_tenant_id AND ts.teacher_id = v_uid AND ts.day_of_week = extract(isodow FROM current_date)::int) x;

    SELECT count(*) INTO v_week_periods FROM academics.timetable_slot WHERE tenant_id = p_tenant_id AND teacher_id = v_uid;

    SELECT jsonb_build_object('total', count(*),
             'due_soon', count(*) FILTER (WHERE due_date BETWEEN current_date AND current_date + 3),
             'to_grade', COALESCE(sum((SELECT count(*) FROM academics.assignment_submission s WHERE s.assignment_id = a.assignment_id AND s.status = 'Submitted')),0))
      INTO v_assign FROM academics.assignment a WHERE a.tenant_id = p_tenant_id AND a.teacher_id = v_uid;

    IF v_t.class_teacher_class_id IS NOT NULL THEN
        SELECT jsonb_build_object('class_name', c.name, 'section_name', sec.name,
                 'students', (SELECT count(*) FROM academics.student s WHERE s.tenant_id = p_tenant_id AND s.status = 'Active'
                                 AND s.class_id = v_t.class_teacher_class_id AND (v_t.class_teacher_section_id IS NULL OR s.section_id = v_t.class_teacher_section_id)),
                 'attendance_marked', EXISTS (SELECT 1 FROM academics.attendance a JOIN academics.student s ON s.student_id = a.student_id
                                               WHERE a.tenant_id = p_tenant_id AND a.attend_date = current_date AND s.class_id = v_t.class_teacher_class_id
                                                 AND (v_t.class_teacher_section_id IS NULL OR s.section_id = v_t.class_teacher_section_id)),
                 'absent_today', (SELECT count(*) FROM academics.attendance a JOIN academics.student s ON s.student_id = a.student_id
                                   WHERE a.tenant_id = p_tenant_id AND a.attend_date = current_date AND a.status = 'Absent' AND s.class_id = v_t.class_teacher_class_id
                                     AND (v_t.class_teacher_section_id IS NULL OR s.section_id = v_t.class_teacher_section_id)))
          INTO v_class
          FROM academics.school_class c LEFT JOIN academics.class_section sec ON sec.section_id = v_t.class_teacher_section_id
         WHERE c.class_id = v_t.class_teacher_class_id;
        SELECT count(*) INTO v_pending_leave FROM academics.leave_request lr JOIN academics.student s ON s.student_id = lr.student_id
         WHERE lr.tenant_id = p_tenant_id AND lr.status = 'Pending' AND s.class_id = v_t.class_teacher_class_id
           AND (v_t.class_teacher_section_id IS NULL OR s.section_id = v_t.class_teacher_section_id);
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(t)),'[]'::jsonb) INTO v_activities FROM (
        SELECT a.activity_id, a.title, a.activity_type, a.start_date, a.end_date, a.start_time::text AS start_time, a.venue
          FROM academics.school_activity a WHERE a.tenant_id = p_tenant_id AND COALESCE(a.end_date, a.start_date) >= current_date
         ORDER BY a.start_date LIMIT 5) t;

    RETURN jsonb_build_object('result_code',0,'message','Success','data',jsonb_build_object(
        'teacher', CASE WHEN v_t.teacher_id IS NULL THEN NULL ELSE jsonb_build_object('teacher_id', v_t.teacher_id, 'employee_code', v_t.employee_code,
                       'name', trim(v_t.first_name||' '||COALESCE(v_t.last_name,'')), 'designation', v_t.designation) END,
        'today_periods', v_today, 'weekly_periods', v_week_periods, 'assignments', v_assign,
        'my_class', v_class, 'pending_leave', v_pending_leave, 'activities', v_activities));
END; $$;
