using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business;
using EduNestIO.WebServices.RestAPI.Filters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace EduNestIO.WebServices.RestAPI.Controllers;

/// <summary>Opens a PDF (receipt, salary slip, report card) from the expiring link sent on WhatsApp. No login.</summary>
[ApiController]
[Route("api/public/doc/{token}")]
[AllowAnonymous]
[EnableRateLimiting("public-pay")]
[ServiceExceptionFilter]
public sealed class PublicDocController : BaseApiController
{
    [HttpGet]
    public ActionResult Get(string token)
    {
        if (token.Length is < 32 or > 80 || !token.All(char.IsAsciiLetterOrDigit))
            return StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "This link is invalid or has expired.", Cid));
        var pdf = new DocumentBL().ByToken(token);
        if (pdf is null) return StatusCode(StatusCodes.Status404NotFound, ApiResponse.Fail(ResultCodes.NOT_FOUND, "This link is invalid or has expired.", Cid));
        Response.Headers["Content-Disposition"] = $"inline; filename=\"{pdf.FileName}\"";
        Response.Headers["Cache-Control"] = "no-store";
        return File(pdf.Bytes, "application/pdf");
    }
}