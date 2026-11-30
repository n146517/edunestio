using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for school activities, the WhatsApp outbox and message-context lookups.</summary>
public class CommunicationDA : DBBase
{
    public CommunicationDA(string connectionString = "") : base(connectionString) { }

    public DbResult ActivitySave(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_activity_save", t, p);
    public DbResult ActivityList(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_activity_list", t, p);
    public DbResult ActivityGet(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_activity_get", t, new { activity_id = id });
    public DbResult ActivityDelete(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_activity_delete", t, new { activity_id = id });
    public DbResult ActivityMarkNotified(int t, long id, int count) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_activity_mark_notified", t, new { activity_id = id, count });

    public DbResult OutboxAdd(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_outbox_add", t, p);
    public DbResult OutboxMark(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_outbox_mark", t, p);
    public DbResult OutboxGet(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_outbox_get", t, new { outbox_id = id });
    public DbResult OutboxList(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_outbox_list", t, p);

    public DbResult NotifyStudents(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_notify_students", t, p);
    public DbResult AssignmentGradeContext(int t, long submissionId) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_assignment_grade_ctx", t, new { submission_id = submissionId });

    public DbResult HolidaySave(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_holiday_save", t, p);
    public DbResult HolidayList(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_holiday_list", t, p);
    public DbResult HolidayDelete(int t, long id, bool notify) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_holiday_delete", t, new { holiday_id = id, notify });
    public DbResult HolidayMarkNotified(int t, long id, int count) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_holiday_mark_notified", t, new { holiday_id = id, count });
    public DbResult NotifyStaff(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_notify_staff", t, p);

    public DbResult DocLinkIssue(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_doclink_issue", t, p);
    public DbResult DocLinkResolve(string token) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_doclink_resolve", 0, new { token });
}