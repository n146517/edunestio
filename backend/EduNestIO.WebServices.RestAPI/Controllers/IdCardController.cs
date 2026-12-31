using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace EduNestIO.WebServices.RestAPI.Controllers;
/// <summary>
/// Student and staff ID cards: pick people (one, many, or a whole class / staff position),
/// choose a card format and get a printable PDF. Needs idcard.generate (SchoolAdmin, Principal).
/// </summary>
[ApiController]
[Route("api/id-cards")]
[Authorize]
[RequirePermission(Permissions.IdCardGenerate)]
[ServiceExceptionFilter]
public sealed class IdCardController : BaseApiController
{
    private readonly IdCardBL _bl = new();
    private int T => CurrentUser.TenantId;

    [HttpGet("formats")]
    public ActionResult Formats() => Ok(ApiResponse.Ok(new { items = IdCardBL.FormatList() }, Cid));

    [HttpGet("options")]
    public ActionResult Options() => Map(_bl.Options(T));

    [HttpGet("students")]
    public ActionResult Students([FromQuery] long? classId, [FromQuery] long? sectionId, [FromQuery] string? search) => Map(_bl.Students(T, classId, sectionId, search));

    [HttpGet("staff")]
    public ActionResult Staff([FromQuery] long? positionId, [FromQuery] string? search) => Map(_bl.Staff(T, positionId, search));

    [HttpPut("students/{id:long}/photo")]
    public ActionResult StudentPhoto(long id, [FromBody] IdCardPhotoVO vo) => Map(_bl.SetPhoto(T, "student", id, vo.PhotoUrl));

    [HttpPut("staff/{id:long}/photo")]
    public ActionResult StaffPhoto(long id, [FromBody] IdCardPhotoVO vo) => Map(_bl.SetPhoto(T, "staff", id, vo.PhotoUrl));

    /// <summary>Printable PDF for the chosen people, or for everyone matching the filters when Ids is empty.</summary>
    [HttpPost("print")]
    public ActionResult Print([FromBody] IdCardPrintVO vo)
    {
        var (file, error) = _bl.Print(T, vo);
        return file is null
            ? BadRequest(ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, error ?? "Could not create the ID cards.", Cid))
            : File(file.Bytes, "application/pdf", file.FileName);
    }

    /// <summary>Sample card in a format, so the admin can compare designs before printing.</summary>
    [HttpGet("preview")]
    public ActionResult Preview([FromQuery] string? kind, [FromQuery] string? format, [FromQuery] string? layout)
    {
        var f = _bl.Preview(T, kind, format, layout);
        return File(f.Bytes, "application/pdf", f.FileName);
    }
}
