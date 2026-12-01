using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// School-side subscription: the school admin sees the plan, expiry, invoices, payments, receipts and
/// notifications, and can pay online or have the payment details sent to WhatsApp. Every call is scoped
/// to the caller's own school (tenant comes from the session). Never gated by an expired subscription,
/// so an expired school can always reach this page to pay.
/// </summary>
[ApiController]
[Route("api/billing")]
[Authorize]
[ServiceExceptionFilter]
public sealed class BillingController : BaseApiController
{
    private readonly BillingBL _bl = new();
    private int Tenant => CurrentUser.TenantId;
    private ActionResult? NoSchool() => Tenant > 0 ? null : StatusCode(StatusCodes.Status403Forbidden, ApiResponse.Fail(ResultCodes.FORBIDDEN, "Open the owner portal to manage schools.", Cid));
    private ActionResult NotFoundResult(string message) => StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, message, Cid));

    [HttpGet("summary")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Summary() => NoSchool() ?? Map(_bl.Summary(Tenant));

    [HttpGet("invoices")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Invoices([FromQuery] string? status, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => NoSchool() ?? Map(_bl.InvoiceList(Tenant, null, status, false, null, page, pageSize));

    [HttpGet("invoices/{id:long}")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Invoice(long id) => NoSchool() ?? Map(_bl.InvoiceGet(Tenant, id));

    [HttpGet("invoices/{id:long}/pdf")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult InvoicePdf(long id)
    {
        if (NoSchool() is { } deny) return deny;
        var f = _bl.InvoicePdf(Tenant, id);
        return f is null ? NotFoundResult("Invoice not found") : File(f.Bytes, "application/pdf", f.FileName);
    }

    [HttpGet("payments")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Payments([FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => NoSchool() ?? Map(_bl.PaymentList(Tenant, null, null, null, null, null, page, pageSize));

    [HttpGet("payments/{id:long}")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Payment(long id) => NoSchool() ?? Map(_bl.PaymentGet(Tenant, id));

    [HttpGet("payments/{id:long}/pdf")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult PaymentPdf(long id)
    {
        if (NoSchool() is { } deny) return deny;
        var f = _bl.ReceiptPdf(Tenant, id);
        return f is null ? NotFoundResult("Receipt not found") : File(f.Bytes, "application/pdf", f.FileName);
    }

    /// <summary>Start an online payment of the invoice balance.</summary>
    [HttpPost("invoices/{id:long}/order")]
    [RequirePermission(Permissions.BillingPay)]
    public ActionResult Order(long id) => NoSchool() ?? Map(_bl.OnlineCreateOrder(Tenant, id, CurrentUser.UserId), created: true);

    [HttpPost("invoices/{id:long}/verify")]
    [RequirePermission(Permissions.BillingPay)]
    public ActionResult Verify(long id, [FromBody] OnlineVerifyVO vo) => NoSchool() ?? Map(_bl.OnlineVerify(Tenant, id, vo));

    public sealed class PhoneVO { public string? Phone { get; set; } }

    /// <summary>Send the payment details and pay link to WhatsApp (billing contact, or the number given).</summary>
    [HttpPost("invoices/{id:long}/whatsapp")]
    [RequirePermission(Permissions.BillingPay)]
    public ActionResult WhatsApp(long id, [FromBody] PhoneVO? vo)
    {
        if (NoSchool() is { } deny) return deny;
        var (r, s) = _bl.SendReminder(Tenant, id, vo?.Phone);
        return r.result_code != 0 ? Map(r) : Ok(ApiResponse.Ok(s, Cid));
    }

    [HttpPost("payments/{id:long}/whatsapp")]
    [RequirePermission(Permissions.BillingPay)]
    public ActionResult ReceiptWhatsApp(long id)
    {
        if (NoSchool() is { } deny) return deny;
        var (r, s) = _bl.SendReceipt(Tenant, id);
        return r.result_code != 0 ? Map(r) : Ok(ApiResponse.Ok(s, Cid));
    }

    [HttpPut("contact")]
    [RequirePermission(Permissions.BillingPay)]
    public ActionResult Contact([FromBody] BillingContactVO vo) => NoSchool() ?? Map(_bl.ContactSet(Tenant, vo));

    [HttpGet("notifications")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Notifications([FromQuery] bool unreadOnly = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => NoSchool() ?? Map(_bl.NotificationList(Tenant, unreadOnly, page, pageSize));

    [HttpPost("notifications/{id:long}/read")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult Read(long id) => NoSchool() ?? Map(_bl.NotificationRead(Tenant, id));

    [HttpPost("notifications/read-all")]
    [RequirePermission(Permissions.BillingView)]
    public ActionResult ReadAll() => NoSchool() ?? Map(_bl.NotificationRead(Tenant, null));
}
