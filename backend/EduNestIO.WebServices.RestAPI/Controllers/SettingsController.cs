using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.Common;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.Business.Documents;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

[ApiController]
[Route("api/settings")]
[Authorize]
[ServiceExceptionFilter]
public sealed class SettingsController : BaseApiController
{
    private readonly SettingsBL _bl = new();

    /// <summary>Read this school's settings (incl. attendance mode).</summary>
    [HttpGet]
    [RequirePermission(Permissions.SettingsView, Permissions.AttendanceView)]
    public ActionResult Get() => Map(_bl.Get(CurrentUser.TenantId));

    /// <summary>Update this school's settings.</summary>
    [HttpPost]
    [RequirePermission(Permissions.SettingsManage)]
    public ActionResult Save([FromBody] SettingsVO vo) => Map(_bl.Save(CurrentUser.TenantId, vo));

    /// <summary>
    /// School name, address, phone, email and logo for the portal header. Any signed-in user of the
    /// school may read it (admin, staff, students, guardians); it holds nothing private.
    /// </summary>
    [HttpGet("branding")]
    public ActionResult Branding()
    {
        if (CurrentUser.TenantId <= 0) return NotFound(ApiResponse.Fail(ResultCodes.NOT_FOUND, "No school selected.", Cid));
        return Map(_bl.Branding(CurrentUser.TenantId));
    }

    /// <summary>Upload (PNG/JPEG data URL) or remove (null) the school logo.</summary>
    [HttpPut("logo")]
    [RequirePermission(Permissions.SettingsManage)]
    public ActionResult SetLogo([FromBody] LogoVO vo) => Map(_bl.SetLogo(CurrentUser.TenantId, vo.LogoUrl));

    /// <summary>The available PDF formats.</summary>
    [HttpGet("formats")]
    [RequirePermission(Permissions.SettingsView)]
    public ActionResult Formats() => Ok(ApiResponse.Ok(PdfDocuments.Themes.Select(t => new { key = t.Key, label = t.Label }), Cid));

    /// <summary>Sample PDF of a document type in a format, to help the admin choose. type = receipt | payslip | reportcard.</summary>
    [HttpGet("preview")]
    [RequirePermission(Permissions.SettingsManage)]
    public ActionResult Preview([FromQuery] string type = "receipt", [FromQuery] string? format = null)
    {
        var pdf = new DocumentBL().Preview(CurrentUser.TenantId, type, format);
        return File(pdf.Bytes, "application/pdf", pdf.FileName);
    }
}