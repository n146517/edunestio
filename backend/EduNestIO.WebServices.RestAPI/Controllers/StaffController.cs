using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// Teacher portal and staff HR. `me/*` endpoints act on the teacher linked to the signed-in
/// login (never an id from the client). Admin endpoints need teacher.manage / payroll.*.
/// </summary>
[ApiController]
[Route("api/staff")]
[Authorize]
[ServiceExceptionFilter]
public sealed class StaffController : BaseApiController
{
    private readonly StaffBL _bl = new();
    private int T => CurrentUser.TenantId;
    private long U => CurrentUser.UserId;

    // ---------------- teacher self-service ----------------
    [HttpGet("me")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult Me() => Map(_bl.Me(T, U));

    [HttpGet("me/attendance")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MyAttendance([FromQuery] int? year, [FromQuery] int? month) => Map(_bl.AttMyMonth(T, U, year, month));

    [HttpPost("me/attendance")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MarkMyAttendance([FromBody] StaffSelfAttendanceVO vo) => Map(_bl.AttSelfMark(T, U, vo));

    [HttpGet("me/leaves")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MyLeaves() => Map(_bl.LeaveMine(T, U));

    [HttpPost("me/leaves")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult ApplyLeave([FromBody] StaffLeaveApplyVO vo) => Map(_bl.LeaveApply(T, U, vo), created: true);

    [HttpPost("me/leaves/{id:long}/cancel")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult CancelLeave(long id) => Map(_bl.LeaveCancel(T, U, id));

    [HttpGet("me/salary")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MySalary() => Map(_bl.SalaryMine(T, U));

    [HttpGet("me/payslips/{id:long}")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MyPayslip(long id) => Map(_bl.Payslip(T, id, U));

    // ---------------- positions (posts defined by the school) ----------------
    [HttpGet("positions")]
    [RequirePermission(Permissions.TeacherView, Permissions.TeacherManage, Permissions.PayrollView)]
    public ActionResult Positions([FromQuery] bool activeOnly = false) => Map(_bl.PositionList(T, activeOnly));

    [HttpGet("positions/roles")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult PositionRoles() => Map(_bl.PositionRoles(T));

    [HttpPost("positions")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult SavePosition([FromBody] PositionVO vo) => Map(_bl.PositionSave(T, vo), vo.PositionId is null);

    [HttpDelete("positions/{id:long}")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult DeletePosition(long id) => Map(_bl.PositionDelete(T, id));

    [HttpPost("positions/apply-salary")]
    [RequirePermission(Permissions.PayrollManage)]
    public ActionResult ApplyPositionSalary([FromBody] PositionApplySalaryVO vo) => Map(_bl.PositionApplySalary(T, U, vo));

    [HttpGet("me/payslips/{id:long}/pdf")]
    [RequirePermission(Permissions.TeacherSelf)]
    public ActionResult MyPayslipPdf(long id) => PdfOr404(new DocumentBL().PayslipPdf(T, id, U));

    // ---------------- admin: attendance ----------------
    [HttpGet("attendance/sheet")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Sheet([FromQuery] string? date, [FromQuery] long? positionId) => Map(_bl.AttSheet(T, date, positionId));

    [HttpPost("attendance")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult SaveSheet([FromBody] StaffAttendanceAdminVO vo) => Map(_bl.AttAdminSave(T, U, vo));

    [HttpGet("attendance/report")]
    [RequirePermission(Permissions.TeacherManage, Permissions.PayrollView)]
    public ActionResult Report([FromQuery] int? year, [FromQuery] int? month, [FromQuery] long? positionId) => Map(_bl.AttReport(T, year, month, positionId));

    // ---------------- admin: leave ----------------
    [HttpGet("leaves")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Leaves([FromQuery] string? status, [FromQuery] string? search) => Map(_bl.LeaveList(T, status, search));

    [HttpPost("leaves/decide")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Decide([FromBody] StaffLeaveDecisionVO vo) => Map(_bl.LeaveDecide(T, U, vo));

    // ---------------- admin: salary + payroll ----------------
    [HttpGet("salaries")]
    [RequirePermission(Permissions.PayrollView)]
    public ActionResult Salaries([FromQuery] string? search, [FromQuery] long? positionId) => Map(_bl.SalaryList(T, search, positionId));

    [HttpGet("salaries/{teacherId:long}/history")]
    [RequirePermission(Permissions.PayrollView)]
    public ActionResult SalaryHistory(long teacherId) => Map(_bl.SalaryHistory(T, teacherId));

    [HttpPost("salaries")]
    [RequirePermission(Permissions.PayrollManage)]
    public ActionResult SaveSalary([FromBody] SalaryVO vo) => Map(_bl.SalarySave(T, U, vo));

    [HttpGet("payroll")]
    [RequirePermission(Permissions.PayrollView)]
    public ActionResult Payroll([FromQuery] int? year, [FromQuery] int? month, [FromQuery] long? positionId) => Map(_bl.PayrollList(T, year, month, positionId));

    [HttpPost("payroll/generate")]
    [RequirePermission(Permissions.PayrollManage)]
    public ActionResult Generate([FromBody] PayrollGenerateVO vo) => Map(_bl.PayrollGenerate(T, vo));

    [HttpPost("payroll/adjust")]
    [RequirePermission(Permissions.PayrollManage)]
    public ActionResult Adjust([FromBody] PayrollAdjustVO vo) => Map(_bl.PayrollAdjust(T, vo));

    [HttpPost("payroll/pay")]
    [RequirePermission(Permissions.PayrollManage)]
    public ActionResult Pay([FromBody] PayrollPayVO vo) => Map(_bl.PayrollPay(T, U, vo));

    [HttpGet("payroll/payslip/{id:long}/pdf")]
    [RequirePermission(Permissions.PayrollView)]
    public ActionResult PayslipPdf(long id) => PdfOr404(new DocumentBL().PayslipPdf(T, id));

    private ActionResult PdfOr404(PdfFile? f) =>
        f is null ? StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "Payslip not found", Cid)) : File(f.Bytes, "application/pdf", f.FileName);

    [HttpGet("payroll/payslip/{id:long}")]
    [RequirePermission(Permissions.PayrollView)]
    public ActionResult Payslip(long id) => Map(_bl.Payslip(T, id, null));
}