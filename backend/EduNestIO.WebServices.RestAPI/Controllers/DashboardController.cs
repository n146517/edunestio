using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Newtonsoft.Json.Linq;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>Role-aware dashboard: teachers get their day, everyone else the school overview.</summary>
[ApiController]
[Route("api/dashboard")]
[Authorize]
[ServiceExceptionFilter]
public sealed class DashboardController : BaseApiController
{
    private readonly DashboardBL _bl = new();

    [HttpGet]
    public ActionResult Get()
    {
        var u = CurrentUser;
        if (u.Roles.Contains(Roles.Student) || u.Roles.Contains(Roles.Guardian))
            return StatusCode(StatusCodes.Status403Forbidden, ApiResponse.Fail(ResultCodes.FORBIDDEN, "Not available for this account.", Cid));

        var isTeaching = u.Roles.Contains(Roles.Teacher) || u.Roles.Contains(Roles.ClassTeacher);
        var isManagement = u.IsPlatformAdmin || u.Roles.Contains(Roles.SchoolAdmin) || u.Roles.Contains(Roles.Principal);

        if (isTeaching && !isManagement)
        {
            var t = _bl.Teacher(u.TenantId, u.UserId);
            return Wrap(t, "teacher", "teacher");
        }

        var a = _bl.Admin(u.TenantId, u.HasPermission(Permissions.FeeView), u.HasPermission(Permissions.AdmissionView),
            u.HasPermission(Permissions.LeaveManage), u.HasPermission(Permissions.CommunicationView));
        return Wrap(a, "admin", isManagement || u.HasPermission(Permissions.TeacherManage) ? "admin" : null, u.HasPermission(Permissions.TeacherSelf) ? "staff" : null);
    }

    private ActionResult Wrap(DbResult r, string kind, params string?[] extraKinds)
    {
        if (r.result_code == 0 && r.data is JObject d)
        {
            d["kind"] = kind;
            foreach (var k in extraKinds.Where(x => x is not null))
            {
                var extra = new StaffBL().DashboardExtras(CurrentUser.TenantId, CurrentUser.UserId, k!);
                if (extra.result_code == 0 && extra.data is JObject e) d.Merge(e);
            }
        }
        return Map(r);
    }
}
