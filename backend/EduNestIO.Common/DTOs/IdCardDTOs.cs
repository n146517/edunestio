namespace EduNestIO.Common.DTOs;

/// <summary>
/// Request to print ID cards. Kind = "student" or "staff". Pass Ids to print chosen people,
/// or leave Ids empty to print everyone matching the filters (bulk).
/// </summary>
public class IdCardPrintVO
{
    public string Kind { get; set; } = "student";
    public List<long>? Ids { get; set; }
    public long? ClassId { get; set; }
    public long? SectionId { get; set; }
    public long? PositionId { get; set; }
    public string? Search { get; set; }
    /// <summary>Card design key (see GET api/id-cards/formats).</summary>
    public string? Format { get; set; }
    /// <summary>"sheet" = A4 pages with several cards to cut out; "card" = one card per page for ID card printers.</summary>
    public string? Layout { get; set; }
    /// <summary>Free text printed as "Valid till: ..." (for example "31 Mar 2027" or "Session 2026-27").</summary>
    public string? ValidTill { get; set; }
    /// <summary>Text under the signature line. Defaults to "Principal".</summary>
    public string? SignatureLabel { get; set; }
}

/// <summary>School logo: a data:image/png or data:image/jpeg base64 URL, or null to remove it.</summary>
public class LogoVO
{
    public string? LogoUrl { get; set; }
}

/// <summary>Photo for an ID card: a data:image/jpeg or data:image/png base64 URL, or null to remove it.</summary>
public class IdCardPhotoVO
{
    public string? PhotoUrl { get; set; }
}
