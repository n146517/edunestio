using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.Business.Messaging;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>School activities/notices and the guardian WhatsApp message log.</summary>
[ApiController]
[Route("api/communication")]
[Authorize]
[ServiceExceptionFilter]
public sealed class CommunicationController : BaseApiController
{
    private readonly CommunicationBL _bl = new();

    [HttpGet("config")]
    [RequirePermission(Permissions.CommunicationView)]
    public ActionResult Config() => Ok(ApiResponse.Ok(new
    {
        automatic = WhatsAppSender.IsAutomatic,
        provider = WhatsAppSender.IsAutomatic ? "WhatsApp Cloud API" : "Manual (open in WhatsApp)"
    }, Cid));

    // ---- Activities -------------------------------------------------------------------
    [HttpGet("activities")]
    [RequirePermission(Permissions.CommunicationView)]
    public ActionResult Activities([FromQuery] string? scope, [FromQuery] string? type, [FromQuery] string? search)
        => Map(_bl.ActivityList(CurrentUser.TenantId, scope, type, search));

    [HttpPost("activities")]
    [RequirePermission(Permissions.CommunicationManage)]
    public ActionResult SaveActivity([FromBody] ActivityVO vo)
        => Map(_bl.ActivitySave(CurrentUser.TenantId, CurrentUser.UserId, vo), vo.ActivityId is null);

    [HttpDelete("activities/{id:long}")]
    [RequirePermission(Permissions.CommunicationManage)]
    public ActionResult DeleteActivity(long id) => Map(_bl.ActivityDelete(CurrentUser.TenantId, id));

    /// <summary>Send an activity to the guardians of its class (or the whole school) on WhatsApp.</summary>
    [HttpPost("activities/notify")]
    [RequirePermission(Permissions.CommunicationManage)]
    public ActionResult NotifyActivity([FromBody] ActivityNotifyVO vo)
    {
        var (result, summary) = _bl.ActivityNotify(CurrentUser.TenantId, CurrentUser.UserId, vo);
        return summary is null ? Map(result) : Ok(ApiResponse.Ok(summary, Cid));
    }

    [HttpPost("announce")]
    [RequirePermission(Permissions.CommunicationManage)]
    public ActionResult Announce([FromBody] AnnouncementVO vo)
    {
        if (string.IsNullOrWhiteSpace(vo.Message) || vo.Message.Trim().Length > 1000)
            return StatusCode(StatusCodes.Status400BadRequest, ApiResponse.Fail(ResultCodes.VALIDATION_ERROR, "Message is required (max 1000 characters).", Cid));
        return Ok(ApiResponse.Ok(_bl.Announce(CurrentUser.TenantId, CurrentUser.UserId, vo), Cid));
    }

    // ---- Message log ------------------------------------------------------------------
    [HttpGet("outbox")]
    [RequirePermission(Permissions.CommunicationView)]
    public ActionResult Outbox([FromQuery] string? category, [FromQuery] string? status, [FromQuery] string? search,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 15)
        => Map(_bl.OutboxList(CurrentUser.TenantId, category, status, search, page, pageSize));

    [HttpPost("outbox/{id:long}/mark")]
    [RequirePermission(Permissions.CommunicationManage, Permissions.FeeCollect)]
    public ActionResult Mark(long id, [FromBody] OutboxMarkVO vo)
        => Map(_bl.OutboxMark(CurrentUser.TenantId, id, vo.Status));

    [HttpPost("outbox/{id:long}/retry")]
    [RequirePermission(Permissions.CommunicationManage)]
    public ActionResult Retry(long id) => Map(_bl.OutboxRetry(CurrentUser.TenantId, id));
}
