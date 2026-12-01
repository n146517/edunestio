using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// Platform-owner portal API: subscription plans, schools (onboarding, enable/disable logins),
/// subscriptions, invoices, payments, notifications and WhatsApp billing messages.
/// Only the PlatformOwner role (project owner / developer) can call it; school users get 403.
/// </summary>
[ApiController]
[Route("api/owner")]
[Authorize]
[RequireOwner]
[ServiceExceptionFilter]
public sealed class OwnerController : BaseApiController
{
    private readonly BillingBL _bl = new();
    private long Actor => CurrentUser.UserId;

    // ---- dashboard / engine ---------------------------------------------------------------
    [HttpGet("dashboard")]
    public ActionResult Dashboard() => Map(_bl.Dashboard());

    /// <summary>Runs the billing engine now (status, invoices, reminders).</summary>
    [HttpPost("refresh")]
    public ActionResult Refresh() => Map(_bl.RunRefresh());

    // ---- plans ----------------------------------------------------------------------------------
    [HttpGet("plans")]
    public ActionResult Plans([FromQuery] bool includeInactive = true) => Map(_bl.PlanList(includeInactive));

    [HttpPost("plans")]
    public ActionResult PlanCreate([FromBody] PlanVO vo) { vo.PlanId = null; return Map(_bl.PlanSave(vo), created: true); }

    [HttpPut("plans/{id:int}")]
    public ActionResult PlanUpdate(int id, [FromBody] PlanVO vo) { vo.PlanId = id; return Map(_bl.PlanSave(vo)); }

    // ---- schools --------------------------------------------------------------------------------------
    [HttpGet("schools")]
    public ActionResult Schools([FromQuery] string? search, [FromQuery] string? status, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Map(_bl.SchoolList(search, status, page, pageSize));

    [HttpGet("schools/{tenantId:int}")]
    public ActionResult School(int tenantId) => Map(_bl.SchoolGet(tenantId));

    /// <summary>Onboard a school: tenant + first admin login + subscription.</summary>
    [HttpPost("schools")]
    public ActionResult SchoolCreate([FromBody] SchoolCreateVO vo) => Map(_bl.SchoolCreate(Actor, vo), created: true);

    /// <summary>Assign or change the plan / custom prices / grace days / contact of a school.</summary>
    [HttpPut("schools/{tenantId:int}/subscription")]
    public ActionResult SubscriptionSave(int tenantId, [FromBody] SubscriptionVO vo) => Map(_bl.SubscriptionSave(tenantId, Actor, vo));

    /// <summary>Add free days (extends coverage and moves any open invoice).</summary>
    [HttpPost("schools/{tenantId:int}/extend")]
    public ActionResult Extend(int tenantId, [FromBody] ExtendVO vo) => Map(_bl.Extend(tenantId, Actor, vo));

    [HttpPost("schools/{tenantId:int}/subscription/state")]
    public ActionResult State(int tenantId, [FromBody] SubscriptionActionVO vo) => Map(_bl.SubscriptionState(tenantId, Actor, vo.Action));

    /// <summary>Enable or disable every login of the school.</summary>
    [HttpPost("schools/{tenantId:int}/access")]
    public ActionResult Access(int tenantId, [FromBody] AccessVO vo) => Map(_bl.SetAccess(tenantId, Actor, vo));

    [HttpPost("schools/{tenantId:int}/invoices/generate")]
    public ActionResult GenerateInvoice(int tenantId) => Map(_bl.InvoiceGenerate(tenantId, Actor), created: true);

    [HttpPost("users/{userId:long}/active")]
    public ActionResult UserActive(long userId, [FromBody] UserActiveVO vo) => Map(_bl.UserSetActive(userId, Actor, vo.Active));

    [HttpPost("users/{userId:long}/password")]
    public ActionResult UserPassword(long userId, [FromBody] ResetPasswordVO vo) => Map(_bl.UserResetPassword(userId, Actor, vo.Password));

    // ---- invoices -----------------------------------------------------------------------------------------
    [HttpGet("invoices")]
    public ActionResult Invoices([FromQuery] int? tenantId, [FromQuery] string? status, [FromQuery] bool overdueOnly = false, [FromQuery] string? search = null,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Map(_bl.InvoiceList(0, tenantId, status, overdueOnly, search, page, pageSize));

    [HttpGet("invoices/{id:long}")]
    public ActionResult Invoice(long id) => Map(_bl.InvoiceGet(0, id));

    [HttpGet("invoices/{id:long}/pdf")]
    public ActionResult InvoicePdf(long id)
    {
        var f = _bl.InvoicePdf(0, id);
        return f is null ? NotFoundResult("Invoice not found") : File(f.Bytes, "application/pdf", f.FileName);
    }

    [HttpPost("invoices/{id:long}/cancel")]
    public ActionResult CancelInvoice(long id, [FromBody] CancelInvoiceVO vo) => Map(_bl.InvoiceCancel(id, Actor, vo.Reason));

    /// <summary>Send the payment details and pay link to the school on WhatsApp.</summary>
    [HttpPost("invoices/{id:long}/remind")]
    public ActionResult Remind(long id)
    {
        var (r, s) = _bl.SendReminder(0, id, null);
        return r.result_code != 0 ? Map(r) : Ok(ApiResponse.Ok(s, Cid));
    }

    // ---- payments ----------------------------------------------------------------------------------------------
    [HttpGet("payments")]
    public ActionResult Payments([FromQuery] int? tenantId, [FromQuery] string? method, [FromQuery] string? search, [FromQuery] string? from, [FromQuery] string? to,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Map(_bl.PaymentList(0, tenantId, method, search, from, to, page, pageSize));

    [HttpGet("payments/{id:long}")]
    public ActionResult Payment(long id) => Map(_bl.PaymentGet(0, id));

    [HttpGet("payments/{id:long}/pdf")]
    public ActionResult PaymentPdf(long id)
    {
        var f = _bl.ReceiptPdf(0, id);
        return f is null ? NotFoundResult("Receipt not found") : File(f.Bytes, "application/pdf", f.FileName);
    }

    /// <summary>Record a payment received offline (cash, bank transfer, UPI, cheque).</summary>
    [HttpPost("payments")]
    public ActionResult RecordPayment([FromBody] SubPaymentVO vo) => Map(_bl.PaymentRecord(Actor, vo), created: true);

    [HttpPost("payments/{id:long}/whatsapp")]
    public ActionResult ReceiptWhatsApp(long id)
    {
        var (r, s) = _bl.SendReceipt(0, id);
        return r.result_code != 0 ? Map(r) : Ok(ApiResponse.Ok(s, Cid));
    }

    // ---- notifications ---------------------------------------------------------------------------------------------
    [HttpGet("notifications")]
    public ActionResult Notifications([FromQuery] bool unreadOnly = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Map(_bl.NotificationList(0, unreadOnly, page, pageSize));

    [HttpPost("notifications/{id:long}/read")]
    public ActionResult Read(long id) => Map(_bl.NotificationRead(0, id));

    [HttpPost("notifications/read-all")]
    public ActionResult ReadAll() => Map(_bl.NotificationRead(0, null));

    // ---- WhatsApp message log -------------------------------------------------------------------------------------------
    [HttpGet("messages")]
    public ActionResult Messages([FromQuery] string? status, [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Map(_bl.MessageList(status, search, page, pageSize));

    [HttpPost("messages/{id:long}/mark")]
    public ActionResult Mark(long id, [FromBody] MessageMarkVO vo) => Map(_bl.MessageMark(id, vo.Status));

    private ActionResult NotFoundResult(string message) => StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, message, Cid));
}
