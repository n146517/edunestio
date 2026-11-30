-- ============================================================================
-- EduNestIO :: Module 39 - Teachers get a read-only timetable
-- Setting up the timetable is for Admin/Principal only. Teachers keep
-- timetable.view (their own schedule) and lose timetable.manage.
-- ============================================================================
DELETE FROM core.role_permission rp
 USING core.role r, core.permission p
 WHERE rp.role_id = r.role_id AND rp.permission_id = p.permission_id
   AND r.name IN ('Teacher','ClassTeacher')
   AND p.code = 'timetable.manage';
