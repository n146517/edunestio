using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>Staff onboarding for the school admin: hire in one flow, then track the joining documents. Needs teacher.manage.</summary>
[ApiController]
[Route("api/staff-onboarding")]
[Authorize]
[RequirePermission(Permissions.TeacherManage)]
[ServiceExceptionFilter]
public sealed class OnboardingController : BaseApiController
{
    private readonly OnboardingBL _bl = new();

    /// <summary>Hire. The response carries the new login; temporary_password is shown only here and never stored in readable form.</summary>
    [HttpPost]
    public ActionResult Onboard([FromBody] OnboardStaffVO vo)
        => Map(_bl.Onboard(CurrentUser.TenantId, CurrentUser.UserId, CurrentUser.HasPermission(Permissions.AccessManage), vo), created: true);

    [HttpGet]
    public ActionResult List([FromQuery] string? status = null, [FromQuery] string? search = null) => Map(_bl.List(CurrentUser.TenantId, status, search));

    [HttpGet("username-available")]
    public ActionResult UsernameAvailable([FromQuery] string username) => Map(_bl.UsernameAvailable(CurrentUser.TenantId, username ?? ""));

    [HttpGet("{teacherId:long}")]
    public ActionResult Get(long teacherId) => Map(_bl.Get(CurrentUser.TenantId, teacherId));

    [HttpPost("{teacherId:long}/items")]
    public ActionResult AddItem(long teacherId, [FromBody] OnboardingItemAddVO vo) => Map(_bl.ItemAdd(CurrentUser.TenantId, CurrentUser.UserId, teacherId, vo));

    [HttpPost("{teacherId:long}/items/{itemId:long}")]
    public ActionResult SetItem(long teacherId, long itemId, [FromBody] OnboardingItemVO vo) => Map(_bl.ItemSet(CurrentUser.TenantId, CurrentUser.UserId, teacherId, itemId, vo));

    [HttpPost("{teacherId:long}/complete")]
    public ActionResult Complete(long teacherId, [FromBody] OnboardingCompleteVO? vo) => Map(_bl.Complete(CurrentUser.TenantId, CurrentUser.UserId, teacherId, vo?.Force ?? false));
}