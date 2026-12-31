using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>Teacher management: profiles, subjects, class-teacher assignment, login and status.</summary>
[ApiController]
[Route("api/teachers")]
[Authorize]
[ServiceExceptionFilter]
public sealed class TeacherController : BaseApiController
{
    private readonly TeacherBL _bl = new();

    [HttpGet]
    [RequirePermission(Permissions.TeacherView)]
    public ActionResult List([FromQuery] string? search, [FromQuery] string? status, [FromQuery] long? subjectId, [FromQuery] long? positionId,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 12)
        => Map(_bl.List(CurrentUser.TenantId, search, status, subjectId, positionId, page, pageSize));

    [HttpGet("{id:long}")]
    [RequirePermission(Permissions.TeacherView)]
    public ActionResult Get(long id) => Map(_bl.Get(CurrentUser.TenantId, id));

    [HttpPost]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Save([FromBody] TeacherVO vo) => Map(_bl.Save(CurrentUser.TenantId, CurrentUser.UserId, vo), vo.TeacherId is null);

    [HttpPost("status")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Status([FromBody] TeacherStatusVO vo) => Map(_bl.Status(CurrentUser.TenantId, vo));

    [HttpPost("reset-password")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult ResetPassword([FromBody] TeacherPasswordVO vo) => Map(_bl.ResetPassword(CurrentUser.TenantId, vo));

    [HttpDelete("{id:long}")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult Delete(long id) => Map(_bl.Delete(CurrentUser.TenantId, id));

    /// <summary>The staff member's photo (data URL or null). Also printed on the staff ID card.</summary>
    [HttpGet("{id:long}/photo")]
    [RequirePermission(Permissions.TeacherView)]
    public ActionResult Photo(long id) => Map(new IdCardBL().StaffPhoto(CurrentUser.TenantId, id));

    /// <summary>Sets (JPG/PNG data URL) or removes (null) the staff member's photo.</summary>
    [HttpPut("{id:long}/photo")]
    [RequirePermission(Permissions.TeacherManage)]
    public ActionResult SetPhoto(long id, [FromBody] IdCardPhotoVO vo) => Map(new IdCardBL().SetPhoto(CurrentUser.TenantId, "staff", id, vo.PhotoUrl));
}
