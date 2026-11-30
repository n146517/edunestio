using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Teacher self-service, staff attendance and leave, salary and payroll, in-app inbox.</summary>
public class StaffBL
{
    private static T With<T>(Func<StaffDA, T> f) { StaffDA? d = null; try { d = (StaffDA)GetDBObject(DAType.Staff)!; return f(d); } finally { ReleaseDBObject(d); } }
    private static DbResult Bad(string m) => new() { result_code = 3, message = m };

    public DbResult Me(int t, long user) => With(d => d.Me(t, user));

    // attendance
    public DbResult AttSelfMark(int t, long user, StaffSelfAttendanceVO vo)
    {
        if (vo.CheckIn is { Length: > 0 } && !TimeSpan.TryParse(vo.CheckIn, out _)) return Bad("Invalid check-in time.");
        return With(d => d.AttSelfMark(t, new { user_id = user, status = vo.Status, check_in = vo.CheckIn, remark = vo.Remark }));
    }
    public DbResult AttMyMonth(int t, long user, int? y, int? m) => With(d => d.AttMyMonth(t, user, y, m));
    public DbResult AttSheet(int t, string? date, long? pos) => With(d => d.AttSheet(t, date, pos));
    public DbResult AttAdminSave(int t, long actor, StaffAttendanceAdminVO vo)
    {
        var payload = new
        {
            date = vo.Date.ToString("yyyy-MM-dd"), actor,
            entries = vo.Entries.Select(e => new { e.TeacherId, e.Status, e.CheckIn, e.Remark })
        };
        return With(d => d.AttAdminSave(t, payload));
    }
    public DbResult AttReport(int t, int? y, int? m, long? pos) => With(d => d.AttReport(t, y, m, pos));

    // leave
    public DbResult LeaveApply(int t, long user, StaffLeaveApplyVO vo) => With(d => d.LeaveApply(t, new
    {
        user_id = user, from_date = vo.FromDate.ToString("yyyy-MM-dd"), to_date = vo.ToDate.ToString("yyyy-MM-dd"), leave_type = vo.LeaveType, reason = vo.Reason
    }));
    public DbResult LeaveMine(int t, long user) => With(d => d.LeaveMine(t, user));
    public DbResult LeaveCancel(int t, long user, long id) => With(d => d.LeaveCancel(t, user, id));
    public DbResult LeaveList(int t, string? status, string? search) => With(d => d.LeaveList(t, status, search));
    public DbResult LeaveDecide(int t, long actor, StaffLeaveDecisionVO vo) => With(d => d.LeaveDecide(t, new { leave_id = vo.LeaveId, decision = vo.Decision, note = vo.Note, actor }));

    // salary + payroll
    public DbResult SalarySave(int t, long actor, SalaryVO vo)
    {
        var p = JObject.FromObject(vo);
        p["ActorUserId"] = actor;
        return With(d => d.SalarySave(t, p));
    }
    public DbResult SalaryList(int t, string? search, long? pos) => With(d => d.SalaryList(t, search, pos));
    public DbResult SalaryHistory(int t, long teacherId) => With(d => d.SalaryHistory(t, teacherId));
    public DbResult SalaryMine(int t, long user) => With(d => d.SalaryMine(t, user));

    public DbResult PayrollGenerate(int t, PayrollGenerateVO vo) => With(d => d.PayrollGenerate(t, new { year = vo.Year, month = vo.Month, teacher_id = vo.TeacherId }));
    public DbResult PayrollList(int t, int? y, int? m, long? pos) => With(d => d.PayrollList(t, y, m, pos));
    public DbResult PayrollAdjust(int t, PayrollAdjustVO vo) => With(d => d.PayrollAdjust(t, vo));
    public DbResult PayrollPay(int t, long actor, PayrollPayVO vo)
    {
        var r = With(d => d.PayrollPay(t, new { vo.PayslipIds, PaidOn = vo.PaidOn?.ToString("yyyy-MM-dd"), vo.Mode, vo.Reference }));
        if (r.result_code == 0) new NotificationBL().NotifyPayslipsAsync(t, actor, vo.PayslipIds);
        return r;
    }
    public DbResult Payslip(int t, long id, long? ownerUser) => With(d => d.Payslip(t, id, ownerUser));

    // positions
    public DbResult PositionList(int t, bool activeOnly) => With(d => d.PositionList(t, activeOnly));
    public DbResult PositionRoles(int t) => With(d => d.PositionRoles(t));
    public DbResult PositionDelete(int t, long id) => With(d => d.PositionDelete(t, id));
    public DbResult PositionSave(int t, PositionVO vo)
    {
        if (vo.ShiftStart is { Length: > 0 } && !TimeSpan.TryParse(vo.ShiftStart, out _)) return Bad("Invalid shift start time.");
        return With(d => d.PositionSave(t, vo));
    }
    public DbResult PositionApplySalary(int t, long actor, PositionApplySalaryVO vo)
        => With(d => d.PositionApplySalary(t, new { vo.PositionId, EffectiveFrom = vo.EffectiveFrom?.ToString("yyyy-MM-dd"), ActorUserId = actor }));

    // inbox
    public DbResult InboxList(int t, long user, bool unreadOnly, int limit) => With(d => d.InboxList(t, user, unreadOnly, limit));
    public DbResult InboxRead(int t, long user, long? id) => With(d => d.InboxRead(t, user, id));

    public DbResult DashboardExtras(int t, long user, string kind) => With(d => d.DashboardExtras(t, user, kind));
}