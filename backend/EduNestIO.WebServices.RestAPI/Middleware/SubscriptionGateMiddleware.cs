using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.WebServices.Business;
using Newtonsoft.Json;
using Newtonsoft.Json.Serialization;
namespace EduNestIO.WebServices.RestAPI.Middleware;

/// <summary>
/// Restricts a school whose subscription has expired (grace period over, auto-restrict on): every API call except
/// sign-in, billing, public pay links and status returns 402 so the school can only open the Billing page and pay.
/// The platform owner is never restricted. A lookup failure never blocks users.
/// </summary>
public sealed class SubscriptionGateMiddleware
{
    private static readonly string[] Exempt = { "/api/auth", "/api/billing", "/api/inbox", "/api/owner", "/api/public", "/api/status", "/api/settings/branding" };
    private static readonly JsonSerializerSettings Json = new() { ContractResolver = new CamelCasePropertyNamesContractResolver() };
    private readonly RequestDelegate _next;
    public SubscriptionGateMiddleware(RequestDelegate next) => _next = next;

    public async Task InvokeAsync(HttpContext ctx)
    {
        var path = ctx.Request.Path.Value ?? "";
        if (ctx.User.Identity?.IsAuthenticated == true && path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
            && !Exempt.Any(e => path.StartsWith(e, StringComparison.OrdinalIgnoreCase)))
        {
            var tenant = int.TryParse(ctx.User.FindFirst("tenant_id")?.Value, out var t) ? t : 0;
            // The platform owner viewing a school is never restricted.
            if (tenant > 0 && !ctx.User.IsInRole(EduNestIO.Common.Security.Roles.PlatformOwner))
            {
                var restricted = false;
                try { restricted = BillingBL.Gate(tenant).Restricted; }
                catch (Exception ex)
                {
                    LogWriter.WriteLog(new LogDTO { FunctionName = nameof(InvokeAsync), ClassName = nameof(SubscriptionGateMiddleware),
                        LogStringLevel = LoggingLevel.Exceptional, ExceptionString = ex.Message, Message = "Subscription check failed; allowing request." });
                }
                if (restricted)
                {
                    ctx.Response.StatusCode = StatusCodes.Status402PaymentRequired;
                    ctx.Response.ContentType = "application/json";
                    var cid = ctx.Items.TryGetValue("CorrelationId", out var c) ? c?.ToString() : null;
                    await ctx.Response.WriteAsync(JsonConvert.SerializeObject(ApiResponse.Fail(ResultCodes.FORBIDDEN,
                        "Your school's subscription has expired. Please pay the pending invoice on the Billing page to continue.", cid), Json));
                    return;
                }
            }
        }
        await _next(ctx);
    }
}
