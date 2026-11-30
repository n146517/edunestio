using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for teacher self-service, staff attendance/leave, payroll and the in-app inbox.</summary>
public class StaffDA : DBBase
{
    public StaffDA(string connectionString = "") : base(connectionString) { }

    private DbResult Run(string fn, int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, fn, t, p);

    public DbResult Me(int t, long user) => Run("academics.fn_teacher_me", t, new { user_id = user });

    public DbResult AttSelfMark(int t, object p) => Run("academics.fn_tatt_self_mark", t, p);
    public DbResult AttMyMonth(int t, long user, int? year, int? month) => Run("academics.fn_tatt_my_month", t, new { user_id = user, year, month });
    public DbResult AttSheet(int t, string? date, long? positionId) => Run("academics.fn_tatt_sheet", t, new { date, position_id = positionId });
    public DbResult AttAdminSave(int t, object p) => Run("academics.fn_tatt_admin_save", t, p);
    public DbResult AttReport(int t, int? year, int? month, long? positionId) => Run("academics.fn_tatt_report", t, new { year, month, position_id = positionId });

    public DbResult LeaveApply(int t, object p) => Run("academics.fn_tleave_apply", t, p);
    public DbResult LeaveMine(int t, long user) => Run("academics.fn_tleave_mine", t, new { user_id = user });
    public DbResult LeaveCancel(int t, long user, long leaveId) => Run("academics.fn_tleave_cancel", t, new { user_id = user, leave_id = leaveId });
    public DbResult LeaveList(int t, string? status, string? search) => Run("academics.fn_tleave_list", t, new { status, search });
    public DbResult LeaveDecide(int t, object p) => Run("academics.fn_tleave_decide", t, p);

    public DbResult SalarySave(int t, object p) => Run("academics.fn_tsal_save", t, p);
    public DbResult SalaryList(int t, string? search, long? positionId) => Run("academics.fn_tsal_list", t, new { search, position_id = positionId });
    public DbResult SalaryHistory(int t, long teacherId) => Run("academics.fn_tsal_history", t, new { teacher_id = teacherId });
    public DbResult SalaryMine(int t, long user) => Run("academics.fn_tsal_mine", t, new { user_id = user });

    public DbResult PayrollGenerate(int t, object p) => Run("academics.fn_payroll_generate", t, p);
    public DbResult PayrollList(int t, int? year, int? month, long? positionId) => Run("academics.fn_payroll_list", t, new { year, month, position_id = positionId });
    public DbResult PayrollAdjust(int t, object p) => Run("academics.fn_payroll_adjust", t, p);
    public DbResult PayrollPay(int t, object p) => Run("academics.fn_payroll_pay", t, p);
    public DbResult Payslip(int t, long payslipId, long? userId) => Run("academics.fn_payslip_get", t, new { payslip_id = payslipId, user_id = userId });

    public DbResult PositionSave(int t, object p) => Run("academics.fn_position_save", t, p);
    public DbResult PositionList(int t, bool activeOnly) => Run("academics.fn_position_list", t, new { active_only = activeOnly });
    public DbResult PositionDelete(int t, long id) => Run("academics.fn_position_delete", t, new { position_id = id });
    public DbResult PositionRoles(int t) => Run("academics.fn_position_roles", t, new { });
    public DbResult PositionApplySalary(int t, object p) => Run("academics.fn_position_apply_salary", t, p);

    public DbResult InboxList(int t, long user, bool unreadOnly, int limit) => Run("core.fn_inbox_list", t, new { user_id = user, unread_only = unreadOnly, limit });
    public DbResult InboxRead(int t, long user, long? id) => Run("core.fn_inbox_read", t, new { user_id = user, notification_id = id });

    public DbResult DashboardExtras(int t, long user, string kind) => Run("core.fn_dashboard_staff", t, new { user_id = user, kind });
}