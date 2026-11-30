using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>Transport: routes/stops, vehicles, students on transport and monthly transport fees.</summary>
[ApiController]
[Route("api/transport")]
[Authorize]
[ServiceExceptionFilter]
public sealed class TransportController : BaseApiController
{
    private readonly TransportBL _bl = new();
    private int T => CurrentUser.TenantId;

    [HttpGet("routes")] [RequirePermission(Permissions.TransportView)]
    public ActionResult Routes() => Map(_bl.RouteList(T));
    [HttpPost("routes")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult SaveRoute([FromBody] TransportRouteVO vo) => Map(_bl.RouteSave(T, vo), vo.RouteId is null);
    [HttpDelete("routes/{id:long}")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult DeleteRoute(long id) => Map(_bl.RouteDelete(T, id));

    [HttpGet("vehicles")] [RequirePermission(Permissions.TransportView)]
    public ActionResult Vehicles() => Map(_bl.VehicleList(T));
    [HttpPost("vehicles")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult SaveVehicle([FromBody] VehicleVO vo) => Map(_bl.VehicleSave(T, vo), vo.VehicleId is null);
    [HttpDelete("vehicles/{id:long}")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult DeleteVehicle(long id) => Map(_bl.VehicleDelete(T, id));

    [HttpGet("students")] [RequirePermission(Permissions.TransportView)]
    public ActionResult Students([FromQuery] long? routeId, [FromQuery] string? search, [FromQuery] string? status) => Map(_bl.Students(T, routeId, search, status));
    [HttpGet("candidates")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult Candidates([FromQuery] string? search) => Map(_bl.Candidates(T, search));
    [HttpPost("students")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult Assign([FromBody] TransportAssignVO vo) => Map(_bl.Assign(T, CurrentUser.UserId, vo), created: true);
    [HttpPost("students/change")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult Change([FromBody] TransportChangeVO vo) => Map(_bl.Change(T, vo));
    [HttpPost("students/stop")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult Stop([FromBody] TransportStopStudentVO vo) => Map(_bl.Stop(T, vo));

    /// <summary>Bill every student on transport for a month (safe to repeat).</summary>
    [HttpPost("fees/generate")] [RequirePermission(Permissions.TransportManage)]
    public ActionResult Generate([FromBody] TransportGenerateVO vo) => Map(_bl.GenerateFees(T, CurrentUser.UserId, vo));

    /// <summary>The signed-in student's / guardian's own transport.</summary>
    [HttpGet("mine")] [RequirePermission(Permissions.FeeSelf)]
    public ActionResult Mine()
    {
        if (CurrentUser.StudentId is not { } sid)
            return StatusCode(StatusCodes.Status403Forbidden, ApiResponse.Fail(ResultCodes.FORBIDDEN, "No linked student.", Cid));
        return Map(_bl.Mine(T, sid));
    }
}