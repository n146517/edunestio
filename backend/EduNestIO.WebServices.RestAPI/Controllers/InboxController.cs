using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>In-app notifications (the bell). Always scoped to the signed-in user.</summary>
[ApiController]
[Route("api/inbox")]
[Authorize]
[ServiceExceptionFilter]
public sealed class InboxController : BaseApiController
{
    private readonly StaffBL _bl = new();

    [HttpGet]
    public ActionResult List([FromQuery] bool unreadOnly = false, [FromQuery] int limit = 20)
        => Map(_bl.InboxList(CurrentUser.TenantId, CurrentUser.UserId, unreadOnly, limit));

    [HttpPost("{id:long}/read")]
    public ActionResult Read(long id) => Map(_bl.InboxRead(CurrentUser.TenantId, CurrentUser.UserId, id));

    [HttpPost("read-all")]
    public ActionResult ReadAll() => Map(_bl.InboxRead(CurrentUser.TenantId, CurrentUser.UserId, null));
}