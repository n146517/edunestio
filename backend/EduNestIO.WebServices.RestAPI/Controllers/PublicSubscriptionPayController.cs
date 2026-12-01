using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.Business.Payments;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Newtonsoft.Json.Linq;
namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// Public subscription pay page opened from the WhatsApp message sent to the school admin. The unguessable
/// invoice token (64 hex chars) identifies the invoice; nothing else is trusted from the client. Rate limited per IP.
/// </summary>
[ApiController]
[Route("api/public/subscription/{token}")]
[AllowAnonymous]
[EnableRateLimiting("public-pay")]
[ServiceExceptionFilter]
public sealed class PublicSubscriptionPayController : BaseApiController
{
    private readonly BillingBL _bl = new();
    private static bool ValidToken(string token) => token.Length is >= 32 and <= 80 && token.All(char.IsAsciiLetterOrDigit);
    private ActionResult BadLink() =>
        StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "This payment link is invalid or has expired.", Cid));

    private bool TryInvoice(string token, out JObject invoice)
    {
        invoice = new JObject();
        if (!ValidToken(token)) return false;
        var r = _bl.PayLinkInfo(token);
        if (r.result_code != 0 || r.data is not JObject d) return false;
        invoice = d;
        return true;
    }

    [HttpGet]
    public ActionResult Info(string token)
    {
        if (!TryInvoice(token, out var d)) return BadLink();
        var unavailable = PaymentGateway.Unavailable();
        d.Remove("tenant_id"); d.Remove("subscription_id"); d.Remove("pay_token");
        d["online"] = new JObject { ["available"] = unavailable is null, ["message"] = unavailable, ["provider"] = PaymentGateway.ProviderName, ["test_mode"] = !PaymentGateway.IsRazorpay };
        return Ok(ApiResponse.Ok(d, Cid));
    }

    [HttpPost("order")]
    public ActionResult Order(string token)
    {
        if (!TryInvoice(token, out var d)) return BadLink();
        return Map(_bl.OnlineCreateOrder(d["tenant_id"]!.Value<int>(), d["invoice_id"]!.Value<long>(), null), created: true);
    }

    [HttpPost("verify")]
    public ActionResult Verify(string token, [FromBody] OnlineVerifyVO vo)
    {
        if (!TryInvoice(token, out var d)) return BadLink();
        return Map(_bl.OnlineVerify(d["tenant_id"]!.Value<int>(), d["invoice_id"]!.Value<long>(), vo));
    }

    private static bool OwnsPayment(JObject invoice, long paymentId)
        => (invoice["payments"] as JArray)?.Any(p => p["payment_id"]?.Value<long>() == paymentId) == true;

    [HttpGet("receipt/{paymentId:long}")]
    public ActionResult Receipt(string token, long paymentId)
    {
        if (!TryInvoice(token, out var d) || !OwnsPayment(d, paymentId)) return BadLink();
        return Map(_bl.PaymentGet(d["tenant_id"]!.Value<int>(), paymentId));
    }

    [HttpGet("receipt/{paymentId:long}/pdf")]
    public ActionResult ReceiptPdf(string token, long paymentId)
    {
        if (!TryInvoice(token, out var d) || !OwnsPayment(d, paymentId)) return BadLink();
        var f = _bl.ReceiptPdf(d["tenant_id"]!.Value<int>(), paymentId);
        return f is null ? BadLink() : File(f.Bytes, "application/pdf", f.FileName);
    }

    [HttpGet("invoice/pdf")]
    public ActionResult InvoicePdf(string token)
    {
        if (!TryInvoice(token, out var d)) return BadLink();
        var f = _bl.InvoicePdf(d["tenant_id"]!.Value<int>(), d["invoice_id"]!.Value<long>());
        return f is null ? BadLink() : File(f.Bytes, "application/pdf", f.FileName);
    }
}
