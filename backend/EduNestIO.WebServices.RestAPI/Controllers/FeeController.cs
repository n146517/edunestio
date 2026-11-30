using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.Business.Payments;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Newtonsoft.Json.Linq;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// Fees and Finance: fee heads, structures, per-student demands, receipts (race-safe
/// numbering), ledgers, defaulters, collection reports, WhatsApp reminders and online
/// payments. Money is handled as decimal/NUMERIC end to end. Tenant-scoped; student/head
/// ids are re-validated in SQL. Student/guardian endpoints (`mine`, `online`) only ever act
/// on the student linked to the signed-in login, never on an id sent by the client.
/// </summary>
[ApiController]
[Route("api/fees")]
[Authorize]
[ServiceExceptionFilter]
public sealed class FeeController : BaseApiController
{
    private readonly FeeBL _bl = new();

    // ---- Fee heads --------------------------------------------------------------------
    [HttpGet("heads")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Heads() => Map(_bl.FeeHeadList(CurrentUser.TenantId));

    [HttpPost("heads")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult SaveHead([FromBody] FeeHeadVO vo) => Map(_bl.FeeHeadSave(CurrentUser.TenantId, vo), vo.FeeHeadId is null);

    // ---- Fee structures ---------------------------------------------------------------
    [HttpGet("structures")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Structures() => Map(_bl.FeeStructureList(CurrentUser.TenantId));

    [HttpPost("structures")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult SaveStructure([FromBody] FeeStructureVO vo) => Map(_bl.FeeStructureSave(CurrentUser.TenantId, vo), vo.FeeStructureId is null);

    [HttpDelete("structures/{id:long}")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult DeleteStructure(long id) => Map(_bl.FeeStructureDelete(CurrentUser.TenantId, id));

    // ---- Student demands --------------------------------------------------------------
    [HttpPost("assign")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult Assign([FromBody] FeeAssignVO vo) => Map(_bl.FeeAssign(CurrentUser.TenantId, CurrentUser.UserId, vo), created: true);

    [HttpPost("assignments/update")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult UpdateAssignment([FromBody] FeeAssignmentUpdateVO vo) => Map(_bl.AssignmentUpdate(CurrentUser.TenantId, vo));

    [HttpDelete("assignments/{id:long}")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult DeleteAssignment(long id) => Map(_bl.AssignmentDelete(CurrentUser.TenantId, id));

    /// <summary>Create demands for a whole class from the fee structures.</summary>
    [HttpPost("generate")]
    [RequirePermission(Permissions.FeeManage)]
    public ActionResult Generate([FromBody] FeeGenerateVO vo) => Map(_bl.Generate(CurrentUser.TenantId, CurrentUser.UserId, vo));

    [HttpGet("ledger/{studentId:long}")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Ledger(long studentId) => Map(_bl.Ledger(CurrentUser.TenantId, studentId));

    [HttpGet("students")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult StudentSearch([FromQuery] string? search, [FromQuery] long? classId)
        => Map(_bl.StudentSearch(CurrentUser.TenantId, search, classId));

    // ---- Payments ---------------------------------------------------------------------
    [HttpPost("payments")]
    [RequirePermission(Permissions.FeeCollect)]
    public ActionResult Pay([FromBody] PaymentVO vo) => Map(_bl.PaymentRecord(CurrentUser.TenantId, CurrentUser.UserId, vo), created: true);

    [HttpPost("payments/reverse")]
    [RequirePermission(Permissions.FeeReverse)]
    public ActionResult Reverse([FromBody] PaymentReverseVO vo) => Map(_bl.PaymentReverse(CurrentUser.TenantId, CurrentUser.UserId, vo));

    [HttpGet("payments")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Payments([FromQuery] string? search, [FromQuery] string? mode, [FromQuery] string? from, [FromQuery] string? to,
        [FromQuery] string? state, [FromQuery] int page = 1, [FromQuery] int pageSize = 15)
        => Map(_bl.PaymentList(CurrentUser.TenantId, search, mode, from, to, state, page, pageSize));

    [HttpGet("payments/{id:long}")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Receipt(long id) => Map(_bl.PaymentGet(CurrentUser.TenantId, id));

    /// <summary>Receipt as PDF in the school's chosen format.</summary>
    [HttpGet("payments/{id:long}/pdf")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult ReceiptPdf(long id) => Pdf(new DocumentBL().ReceiptPdf(CurrentUser.TenantId, id));

    /// <summary>Send the receipt (PDF or download link) to the guardian on WhatsApp again.</summary>
    [HttpPost("payments/{id:long}/send")]
    [RequirePermission(Permissions.FeeCollect)]
    public ActionResult SendReceipt(long id) => Ok(ApiResponse.Ok(new NotificationBL().SendReceipt(CurrentUser.TenantId, CurrentUser.UserId, id), Cid));

    // ---- Reports ----------------------------------------------------------------------
    [HttpGet("overview")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Overview() => Map(_bl.Overview(CurrentUser.TenantId));

    [HttpGet("defaulters")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Defaulters([FromQuery] long? classId) => Map(_bl.Defaulters(CurrentUser.TenantId, classId));

    [HttpGet("collection")]
    [RequirePermission(Permissions.FeeView)]
    public ActionResult Collection([FromQuery] string? from, [FromQuery] string? to) => Map(_bl.Collection(CurrentUser.TenantId, from, to));

    // ---- WhatsApp reminders -----------------------------------------------------------
    /// <summary>Send "fee due + pay link" to the guardians of the selected students.</summary>
    [HttpPost("reminders")]
    [RequirePermission(Permissions.FeeCollect, Permissions.FeeManage)]
    public ActionResult Reminders([FromBody] FeeReminderVO vo)
    {
        if (vo.StudentIds is not { Count: > 0 })
            return StatusCode(StatusCodes.Status400BadRequest, ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, "Select at least one student.", Cid));
        var summary = _bl.SendReminders(CurrentUser.TenantId, CurrentUser.UserId, vo.StudentIds);
        return Ok(ApiResponse.Ok(summary, Cid));
    }

    // ---- Student / guardian portal ----------------------------------------------------
    [HttpGet("mine")]
    [RequirePermission(Permissions.FeeSelf)]
    public ActionResult Mine()
    {
        if (CurrentUser.StudentId is not { } sid) return NoStudent();
        var ledger = _bl.Ledger(CurrentUser.TenantId, sid);
        if (ledger.result_code != 0 || ledger.data is not JObject data) return Map(ledger);
        var payments = _bl.PaymentByStudent(CurrentUser.TenantId, sid);
        data["payments"] = payments.data?["items"] ?? new JArray();
        var unavailable = PaymentGateway.Unavailable();
        data["online"] = new JObject { ["available"] = unavailable is null, ["message"] = unavailable, ["provider"] = PaymentGateway.ProviderName, ["test_mode"] = !PaymentGateway.IsRazorpay };
        return Map(ledger);
    }

    [HttpGet("mine/receipt/{paymentId:long}")]
    [RequirePermission(Permissions.FeeSelf)]
    public ActionResult MyReceipt(long paymentId)
    {
        if (CurrentUser.StudentId is not { } sid) return NoStudent();
        var r = _bl.PaymentGet(CurrentUser.TenantId, paymentId);
        if (r.result_code == 0 && r.data?["student_id"]?.Value<long>() != sid)
            return StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "Receipt not found", Cid));
        return Map(r);
    }

    [HttpGet("mine/receipt/{paymentId:long}/pdf")]
    [RequirePermission(Permissions.FeeSelf)]
    public ActionResult MyReceiptPdf(long paymentId)
    {
        if (CurrentUser.StudentId is not { } sid) return NoStudent();
        return Pdf(new DocumentBL().ReceiptPdf(CurrentUser.TenantId, paymentId, sid));
    }

    [HttpPost("online/order")]
    [RequirePermission(Permissions.FeeSelf)]
    public ActionResult OnlineOrder([FromBody] OnlineOrderVO vo)
    {
        if (CurrentUser.StudentId is not { } sid) return NoStudent();
        return Map(_bl.OnlineCreateOrder(CurrentUser.TenantId, sid, CurrentUser.UserId, vo.Amount, "Portal"), created: true);
    }

    [HttpPost("online/verify")]
    [RequirePermission(Permissions.FeeSelf)]
    public ActionResult OnlineVerify([FromBody] OnlineVerifyVO vo)
    {
        if (CurrentUser.StudentId is not { } sid) return NoStudent();
        return Map(_bl.OnlineVerify(CurrentUser.TenantId, sid, vo));
    }

    private ActionResult Pdf(PdfFile? f)
    {
        if (f is null) return StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "Receipt not found", Cid));
        return File(f.Bytes, "application/pdf", f.FileName);
    }

    private ActionResult NoStudent() =>
        StatusCode(StatusCodes.Status403Forbidden, ApiResponse.Fail(ResultCodes.FORBIDDEN, "No linked student.", Cid));
}
