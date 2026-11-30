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
/// Public pay page used by guardians who open the link from WhatsApp. The unguessable
/// token (64 hex chars, expiring) identifies the student; nothing else is trusted from
/// the client. Rate limited per IP.
/// </summary>
[ApiController]
[Route("api/public/pay/{token}")]
[AllowAnonymous]
[EnableRateLimiting("public-pay")]
[ServiceExceptionFilter]
public sealed class PublicPayController : BaseApiController
{
    private readonly FeeBL _bl = new();

    private static bool ValidToken(string token) => token.Length is >= 32 and <= 80 && token.All(char.IsAsciiLetterOrDigit);

    private ActionResult BadLink() =>
        StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "This payment link is invalid or has expired.", Cid));

    [HttpGet]
    public ActionResult Info(string token)
    {
        if (!ValidToken(token)) return BadLink();
        var r = _bl.PayLinkInfo(token);
        if (r.result_code == 0 && r.data is JObject d)
        {
            d.Remove("tenant_id");
            d.Remove("student_id");
            var unavailable = PaymentGateway.Unavailable();
            d["online"] = new JObject { ["available"] = unavailable is null, ["message"] = unavailable, ["provider"] = PaymentGateway.ProviderName, ["test_mode"] = !PaymentGateway.IsRazorpay };
        }
        return Map(r);
    }

    [HttpPost("order")]
    public ActionResult Order(string token, [FromBody] OnlineOrderVO vo)
        => ValidToken(token) ? Map(_bl.PublicCreateOrder(token, vo.Amount), created: true) : BadLink();

    [HttpPost("verify")]
    public ActionResult Verify(string token, [FromBody] OnlineVerifyVO vo)
        => ValidToken(token) ? Map(_bl.PublicVerify(token, vo)) : BadLink();

    [HttpGet("receipt/{paymentId:long}/pdf")]
    public ActionResult ReceiptPdf(string token, long paymentId)
    {
        if (!ValidToken(token)) return BadLink();
        var info = _bl.PayLinkInfo(token);
        if (info.result_code != 0 || info.data is null) return BadLink();
        var pdf = new DocumentBL().ReceiptPdf(info.data["tenant_id"]!.Value<int>(), paymentId, info.data["student_id"]!.Value<long>());
        return pdf is null ? StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "Receipt not found", Cid)) : File(pdf.Bytes, "application/pdf", pdf.FileName);
    }

    [HttpGet("receipt/{paymentId:long}")]
    public ActionResult Receipt(string token, long paymentId)
        => ValidToken(token) ? Map(_bl.PublicReceipt(token, paymentId)) : BadLink();
}
