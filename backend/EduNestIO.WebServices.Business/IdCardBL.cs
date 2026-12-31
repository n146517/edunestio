using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business.Documents;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Student and staff ID cards: lists for the screen, photos, and printable PDFs (single or bulk).</summary>
public class IdCardBL
{
    /// <summary>Most cards in one PDF (about 200 A4 pages).</summary>
    public const int MaxCards = 2000;
    /// <summary>Largest accepted photo (data URL length). The screen shrinks photos to about 40 KB first.</summary>
    public const int MaxPhotoChars = 400_000;

    private static T With<T>(Func<IdCardDA, T> f)
    {
        IdCardDA? d = null;
        try { d = (IdCardDA)GetDBObject(DAType.IdCard)!; return f(d); }
        finally { ReleaseDBObject(d); }
    }

    private static bool IsStaff(string? kind) => string.Equals(kind, "staff", StringComparison.OrdinalIgnoreCase);

    public DbResult Options(int tenant) => With(d => d.Options(tenant));

    public DbResult Students(int tenant, long? classId, long? sectionId, string? search) =>
        With(d => d.Students(tenant, new { class_id = classId, section_id = sectionId, search, include_photo = false }));

    public DbResult Staff(int tenant, long? positionId, string? search) =>
        With(d => d.Staff(tenant, new { position_id = positionId, search, include_photo = false }));

    public DbResult SetPhoto(int tenant, string kind, long id, string? photoUrl)
    {
        var photo = string.IsNullOrWhiteSpace(photoUrl) ? null : photoUrl.Trim();
        if (photo is not null)
        {
            if (photo.Length > MaxPhotoChars)
                return new DbResult { result_code = (int)ResultCodes.VALIDATION_ERROR, message = "The photo is too large. Please use a smaller image." };
            if (IdCardPdf.DecodePhoto(photo) is null)
                return new DbResult { result_code = (int)ResultCodes.VALIDATION_ERROR, message = "Please upload a JPG or PNG photo." };
        }
        return With(d => d.SetPhoto(tenant, IsStaff(kind) ? "staff" : "student", id, photo));
    }

    /// <summary>One staff member's photo: data { teacher_id, photo_url }.</summary>
    public DbResult StaffPhoto(int tenant, long teacherId)
    {
        var r = With(d => d.Staff(tenant, new { teacher_ids = new[] { teacherId }, include_photo = true, include_inactive = true }));
        if (r.result_code != 0) return r;
        if ((r.data?["items"] as JArray)?.FirstOrDefault() is not JObject row)
            return new DbResult { result_code = (int)ResultCodes.NOT_FOUND, message = "Staff member not found" };
        return new DbResult { result_code = 0, message = "Success", data = new JObject { ["teacher_id"] = teacherId, ["photo_url"] = row["photo_url"] } };
    }

    public static IEnumerable<object> FormatList() =>
        IdCardPdf.Formats.Select(f => new { key = f.Key, label = f.Label, orientation = f.Portrait ? "portrait" : "landscape", description = f.Description, primary = f.Primary, accent = f.Accent });

    private static SchoolInfo School(int tenant)
    {
        var d = new SettingsBL().Get(tenant).data as JObject ?? new JObject();
        string? N(string k) => d[k] is { Type: not JTokenType.Null } t && !string.IsNullOrWhiteSpace(t.ToString()) ? t.ToString() : null;
        return new SchoolInfo(N("name") ?? "School", N("school_address"), N("school_phone"), N("school_email"), N("document_footer"), N("currency_code") ?? "INR");
    }

    private static IdCardOptions Opts(IdCardPrintVO vo) => new(
        !IsStaff(vo.Kind),
        string.IsNullOrWhiteSpace(vo.ValidTill) ? null : vo.ValidTill.Trim()[..Math.Min(40, vo.ValidTill.Trim().Length)],
        string.IsNullOrWhiteSpace(vo.SignatureLabel) ? "Principal" : vo.SignatureLabel.Trim()[..Math.Min(30, vo.SignatureLabel.Trim().Length)],
        !string.Equals(vo.Layout, "card", StringComparison.OrdinalIgnoreCase));

    /// <summary>Builds the PDF. Returns an error message instead when nobody matches.</summary>
    public (PdfFile? File, string? Error) Print(int tenant, IdCardPrintVO vo)
    {
        var staff = IsStaff(vo.Kind);
        var ids = vo.Ids?.Where(i => i > 0).Distinct().ToList();
        if (ids is { Count: > MaxCards }) return (null, $"Please print at most {MaxCards} cards at a time.");
        var r = staff
            ? With(d => d.Staff(tenant, new { position_id = vo.PositionId, search = vo.Search, teacher_ids = ids is { Count: > 0 } ? ids : null, include_photo = true }))
            : With(d => d.Students(tenant, new { class_id = vo.ClassId, section_id = vo.SectionId, search = vo.Search, student_ids = ids is { Count: > 0 } ? ids : null, include_photo = true }));
        if (r.result_code != 0) return (null, r.message ?? "Could not load the list.");
        var rows = (r.data?["items"] as JArray)?.OfType<JObject>().ToList() ?? new List<JObject>();
        if (rows.Count == 0) return (null, staff ? "No staff found for these filters." : "No students found for these filters.");

        var cards = rows.Select(x => staff ? IdCardPdf.FromStaff(x) : IdCardPdf.FromStudent(x)).ToList();
        var format = IdCardPdf.FormatOf(vo.Format);
        var bytes = IdCardPdf.Build(cards, format, School(tenant), Opts(vo));
        var name = cards.Count == 1
            ? $"ID-card-{Safe(cards[0].IdValue.Length > 0 ? cards[0].IdValue : cards[0].Name)}.pdf"
            : $"{(staff ? "Staff" : "Student")}-ID-cards-{cards.Count}.pdf";
        return (new PdfFile(bytes, name), null);
    }

    /// <summary>One sample card in the chosen format (for the format picker).</summary>
    public PdfFile Preview(int tenant, string? kind, string? format, string? layout)
    {
        var vo = new IdCardPrintVO { Kind = kind ?? "student", Layout = layout ?? "card", ValidTill = "31 Mar 2027" };
        var f = IdCardPdf.FormatOf(format);
        var bytes = IdCardPdf.Build(new[] { IdCardPdf.Sample(!IsStaff(kind)) }, f, School(tenant), Opts(vo));
        return new PdfFile(bytes, $"ID-card-preview-{f.Key}.pdf");
    }

    private static string Safe(string s) => new string(s.Select(c => char.IsLetterOrDigit(c) || c is '-' or '_' ? c : '_').ToArray());
}
