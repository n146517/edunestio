using EduNestIO.Common.Security;
using EduNestIO.WebServices.RestAPI.Auth;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
namespace EduNestIO.WebServices.RestAPI.Filters;

/// <summary>Allows only the PlatformOwner role (the project owner / developer account).</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequireOwnerAttribute : Attribute, IAuthorizationFilter
{
    public void OnAuthorization(AuthorizationFilterContext context)
    {
        var principal = context.HttpContext.User;
        if (principal?.Identity?.IsAuthenticated != true) { context.Result = new UnauthorizedResult(); return; }
        if (!CurrentUserAccessor.FromPrincipal(principal).Roles.Contains(Roles.PlatformOwner))
            context.Result = new ObjectResult(new { message = "Forbidden: owner portal only" }) { StatusCode = StatusCodes.Status403Forbidden };
    }
}
