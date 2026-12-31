using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Auth;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

[ApiController]
[Route("api/auth")]
[ServiceExceptionFilter]
public sealed class AuthController : ControllerBase
{
    /// <summary>Exchanges username/password for an opaque bearer session token.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    public ActionResult Login([FromBody] LoginVO vo)
    {
        var cid = HttpContext.Items.TryGetValue("CorrelationId", out var c) ? c?.ToString() : null;
        if (string.IsNullOrWhiteSpace(vo.Username) || string.IsNullOrWhiteSpace(vo.Password))
        {
            return BadRequest(ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, "Username and password are required.", cid));
        }

        var bl = new AuthBL();
        var (code, result) = bl.Login(vo);
        if (code == ResultCodes.FORBIDDEN && bl.FailureMessage is not null)
            return StatusCode(StatusCodes.Status403Forbidden, ApiResponse.Fail(ResultCodes.FORBIDDEN, bl.FailureMessage, cid));
        if (code != ResultCodes.SUCCESS || result is null)
        {
            // Generic failure (no enumeration): always 401 with the same message.
            return Unauthorized(ApiResponse.Fail(ResultCodes.UNAUTHORIZED, "Invalid credentials.", cid));
        }

        return Ok(ApiResponse.Ok(result, cid));
    }

    /// <summary>The signed-in user replaces their own password (needs the current one).</summary>
    [HttpPost("change-password")]
    [Authorize]
    public ActionResult ChangePassword([FromBody] ChangePasswordVO vo)
    {
        var cid = HttpContext.Items.TryGetValue("CorrelationId", out var c) ? c?.ToString() : null;
        var ctx = CurrentUserAccessor.FromPrincipal(User);
        var error = new AuthBL().ChangePassword(ctx.TenantId, ctx.UserId, ctx.Username, vo.CurrentPassword ?? "", vo.NewPassword ?? "");
        return error is null
            ? Ok(ApiResponse.Ok(null, cid))
            : BadRequest(ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, error, cid));
    }
    /// <summary>
    /// Platform owner only: open a school's portal (tenantId &gt; 0) or go back to the owner portal (0).
    /// Same token; the session now resolves to that school with SchoolAdmin permissions.
    /// </summary>
    [HttpPost("switch-school")]
    [Authorize]
    [RequireOwner]
    public ActionResult SwitchSchool([FromBody] SwitchSchoolVO vo)
    {
        var cid = HttpContext.Items.TryGetValue("CorrelationId", out var c) ? c?.ToString() : null;
        if (vo.TenantId < 0) return BadRequest(ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, "Invalid school.", cid));
        var raw = Request.Headers.Authorization.ToString();
        var token = raw.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? raw["Bearer ".Length..].Trim() : raw.Trim();
        var (ctx, tenantName, error) = new AuthBL().SwitchSchool(token, vo.TenantId, cid);
        if (ctx is null) return BadRequest(ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, error ?? "Could not open the school.", cid));
        LogWriter.WriteLog(new LogDTO { FunctionName = nameof(SwitchSchool), ClassName = GetType().Name, Message = $"Owner {ctx.UserId} switched to tenant {ctx.TenantId}" });
        return Ok(ApiResponse.Ok(new
        {
            tenantId = ctx.TenantId,
            tenantName,
            roles = ctx.Roles,
            permissions = ctx.Permissions
        }, cid));
    }
    /// <summary>Returns the current authenticated user's context (from the validated token).</summary>
    [HttpGet("me")]
    [Authorize]
    public ActionResult Me()
    {
        var cid = HttpContext.Items.TryGetValue("CorrelationId", out var c) ? c?.ToString() : null;
        var ctx = CurrentUserAccessor.FromPrincipal(User);
        return Ok(ApiResponse.Ok(new
        {
            user_id = ctx.UserId,
            tenant_id = ctx.TenantId,
            username = ctx.Username,
            email = ctx.Email,
            roles = ctx.Roles,
            permissions = ctx.Permissions
        }, cid));
    }
}
