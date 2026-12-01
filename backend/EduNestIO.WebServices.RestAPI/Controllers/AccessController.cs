using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>School access control: logins and custom roles. Needs access.manage; always scoped to the caller's school.</summary>
[ApiController]
[Route("api/access")]
[Authorize]
[RequirePermission(Permissions.AccessManage)]
[ServiceExceptionFilter]
public sealed class AccessController : BaseApiController
{
    private readonly AccessBL _bl = new();

    /// <summary>Permissions the caller can hand out, grouped by module.</summary>
    [HttpGet("catalog")]
    public ActionResult Catalog() => Map(_bl.Catalog(CurrentUser.TenantId, CurrentUser.UserId));

    [HttpGet("roles")]
    public ActionResult Roles() => Map(_bl.RoleList(CurrentUser.TenantId));

    [HttpPost("roles")]
    public ActionResult CreateRole([FromBody] AccessRoleVO vo) => Map(_bl.RoleSave(CurrentUser.TenantId, CurrentUser.UserId, null, vo), created: true);

    [HttpPut("roles/{id:int}")]
    public ActionResult UpdateRole(int id, [FromBody] AccessRoleVO vo) => Map(_bl.RoleSave(CurrentUser.TenantId, CurrentUser.UserId, id, vo));

    [HttpDelete("roles/{id:int}")]
    public ActionResult DeleteRole(int id) => Map(_bl.RoleDelete(CurrentUser.TenantId, CurrentUser.UserId, id));

    [HttpGet("users")]
    public ActionResult Users([FromQuery] string? search = null) => Map(_bl.UserList(CurrentUser.TenantId, search));

    [HttpPost("users")]
    public ActionResult CreateUser([FromBody] AccessUserVO vo) => Map(_bl.UserSave(CurrentUser.TenantId, CurrentUser.UserId, null, vo), created: true);

    [HttpPut("users/{id:long}")]
    public ActionResult UpdateUser(long id, [FromBody] AccessUserVO vo) => Map(_bl.UserSave(CurrentUser.TenantId, CurrentUser.UserId, id, vo));

    [HttpPost("users/{id:long}/active")]
    public ActionResult SetActive(long id, [FromBody] UserActiveVO vo) => Map(_bl.UserSetActive(CurrentUser.TenantId, CurrentUser.UserId, id, vo.Active));

    [HttpPost("users/{id:long}/password")]
    public ActionResult ResetPassword(long id, [FromBody] ResetPasswordVO vo) => Map(_bl.UserResetPassword(CurrentUser.TenantId, CurrentUser.UserId, id, vo.Password));
}