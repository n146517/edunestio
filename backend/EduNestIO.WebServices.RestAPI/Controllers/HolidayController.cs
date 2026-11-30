using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>
/// School holiday calendar. Everyone signed in can read it (students and guardians see holidays meant for students,
/// staff see holidays meant for staff, admins see all). Only holiday.manage can change it.
/// </summary>
[ApiController]
[Route("api/holidays")]
[Authorize]
[ServiceExceptionFilter]
public sealed class HolidayController : BaseApiController
{
    private readonly HolidayBL _bl = new();

    private string? Audience
    {
        get
        {
            var u = CurrentUser;
            if (u.Roles.Contains(Roles.Student) || u.Roles.Contains(Roles.Guardian)) return "Students";
            return u.HasPermission(Permissions.HolidayManage) ? null : "Staff";
        }
    }

    [HttpGet]
    public ActionResult List([FromQuery] int? year, [FromQuery] string? from, [FromQuery] string? to, [FromQuery] bool upcoming = false, [FromQuery] int? limit = null)
        => Map(_bl.List(CurrentUser.TenantId, year, from, to, Audience, upcoming, limit));

    [HttpPost]
    [RequirePermission(Permissions.HolidayManage)]
    public ActionResult Save([FromBody] HolidayVO vo)
    {
        var (r, summary) = _bl.Save(CurrentUser.TenantId, CurrentUser.UserId, vo);
        if (r.result_code != 0) return Map(r);
        return StatusCode(vo.HolidayId is null ? 201 : 200, ApiResponse.Ok(new { holiday = r.data?["holiday"], appNotified = r.data?["app_notified"], whatsapp = summary }, Cid));
    }

    [HttpDelete("{id:long}")]
    [RequirePermission(Permissions.HolidayManage)]
    public ActionResult Delete(long id, [FromQuery] bool notify = false)
    {
        var (r, summary) = _bl.Delete(CurrentUser.TenantId, CurrentUser.UserId, id, notify);
        if (r.result_code != 0) return Map(r);
        return Ok(ApiResponse.Ok(new { whatsapp = summary }, Cid));
    }
}