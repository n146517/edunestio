using System.Globalization;
using Newtonsoft.Json.Linq;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EduNestIO.WebServices.Business.Documents;

/// <summary>
/// One ID card design. Landscape cards are 85.6 x 54 mm and portrait cards are 54 x 85.6 mm
/// (standard CR80 / ATM-card size).
/// Style: "band" = colour header band, "side" = colour strip on the left, "stack" = portrait with centred photo.
/// </summary>
public sealed record IdCardFormat(string Key, string Label, bool Portrait, string Style, string Primary, string Accent, string Soft, string OnPrimary, string Description);

/// <summary>Data printed on one card.</summary>
public sealed record IdCardData(string Name, string Subtitle, string IdLabel, string IdValue, IReadOnlyList<(string Label, string Value)> Fields, Image? Photo);

/// <summary>Options chosen by the admin when generating cards.</summary>
public sealed record IdCardOptions(bool Student, string? ValidTill, string SignatureLabel, bool Sheet);

/// <summary>Builds printable student and staff ID cards (single or bulk) in several formats.</summary>
public static class IdCardPdf
{
    public static readonly IReadOnlyList<IdCardFormat> Formats = new List<IdCardFormat>
    {
        new("classic",   "Classic",   false, "band",  "#14532D", "#16A34A", "#ECFDF3", "#FFFFFF", "Landscape, green header band, photo on the left"),
        new("elegant",   "Elegant",   false, "band",  "#1E3A5F", "#B8860B", "#FBF7EE", "#FFFFFF", "Landscape, navy and gold, framed"),
        new("corporate", "Corporate", false, "side",  "#7C2D12", "#EA580C", "#FFF7ED", "#FFFFFF", "Landscape, colour strip on the left"),
        new("modern",    "Modern",    true,  "stack", "#1D4ED8", "#3B82F6", "#EFF6FF", "#FFFFFF", "Portrait, blue header, centred photo"),
        new("vibrant",   "Vibrant",   true,  "stack", "#7C3AED", "#EC4899", "#F5F3FF", "#FFFFFF", "Portrait, purple and pink"),
        new("minimal",   "Minimal",   true,  "stack", "#111827", "#6B7280", "#F9FAFB", "#FFFFFF", "Portrait, black and white (cheap to print)")
    };

    private const float Mm = 2.83465f;
    private const float LongMm = 85.6f, ShortMm = 54f;

    static IdCardPdf() { QuestPDF.Settings.License = LicenseType.Community; }

    public static IdCardFormat FormatOf(string? key) =>
        Formats.FirstOrDefault(f => f.Key.Equals(key, StringComparison.OrdinalIgnoreCase)) ?? Formats[0];

    // ------------------------------------------------------------------ data mapping
    private static string S(JToken? t) => t is null || t.Type == JTokenType.Null ? "" : t.ToString().Trim();
    private static string Date(JToken? t)
    {
        if (t is null || t.Type == JTokenType.Null) return "";
        var d = t.Type == JTokenType.Date ? t.Value<DateTime>() : DateTime.TryParse(t.ToString(), CultureInfo.InvariantCulture, DateTimeStyles.None, out var x) ? x : (DateTime?)null;
        return d?.ToString("dd MMM yyyy", CultureInfo.InvariantCulture) ?? "";
    }
    private static string Cut(string s, int max) => s.Length <= max ? s : s[..(max - 1)].TrimEnd() + "…";

    /// <summary>Decodes a data:image/png|jpeg;base64 photo. Remote URLs are never fetched. Unreadable images give null (initials are printed).</summary>
    public static Image? DecodePhoto(string? dataUrl)
    {
        if (string.IsNullOrWhiteSpace(dataUrl)) return null;
        var m = System.Text.RegularExpressions.Regex.Match(dataUrl, @"^data:image/(png|jpe?g);base64,(?<b>[A-Za-z0-9+/=\s]+)$");
        if (!m.Success) return null;
        try { return Image.FromBinaryData(Convert.FromBase64String(m.Groups["b"].Value)); } catch { return null; }
    }

    public static IdCardData FromStudent(JObject s)
    {
        var cls = string.Join(" - ", new[] { S(s["class_name"]), S(s["section_name"]) }.Where(x => x.Length > 0));
        var guardian = S(s["guardian_name"]);
        var fields = new List<(string, string)>
        {
            ("Class", cls), ("Roll No", S(s["roll_number"])), ("DOB", Date(s["date_of_birth"])),
            ("Blood", S(s["blood_group"])), ("Guardian", guardian), ("Phone", S(s["phone"])), ("Address", S(s["address"]))
        };
        return new IdCardData(S(s["full_name"]), cls.Length == 0 ? "Student" : char.IsDigit(cls[0]) ? "Class " + cls : cls, "Adm. No", S(s["admission_number"]),
            fields.Where(f => f.Item2.Length > 0).ToList(), DecodePhoto(S(s["photo_url"])));
    }

    public static IdCardData FromStaff(JObject t)
    {
        var fields = new List<(string, string)>
        {
            ("Phone", S(t["phone"])), ("Joined", Date(t["joining_date"])), ("DOB", Date(t["date_of_birth"])),
            ("Emergency", S(t["emergency_contact"])), ("Email", S(t["email"])), ("Address", S(t["address"]))
        };
        var role = S(t["designation"]);
        return new IdCardData(S(t["full_name"]), role.Length > 0 ? role : "Staff", "Emp. ID", S(t["employee_code"]),
            fields.Where(f => f.Item2.Length > 0).ToList(), DecodePhoto(S(t["photo_url"])));
    }

    public static IdCardData Sample(bool student) => student
        ? new IdCardData("Aarav Sharma", "Class 5 - A", "Adm. No", "ADM-2026-014",
            new List<(string, string)> { ("Class", "5 - A"), ("Roll No", "14"), ("DOB", "12 Mar 2015"), ("Blood", "B+"), ("Guardian", "Rajesh Sharma"), ("Phone", "+91 98765 43210"), ("Address", "123 Green Park, Lucknow") }, null)
        : new IdCardData("Anita Verma", "Senior Teacher", "Emp. ID", "TCH-0001",
            new List<(string, string)> { ("Phone", "+91 98111 22334"), ("Joined", "01 Apr 2020"), ("DOB", "05 Sep 1988"), ("Emergency", "+91 98222 33445"), ("Address", "45 Civil Lines, Lucknow") }, null);

    // ------------------------------------------------------------------ document
    /// <summary>
    /// Sheet = A4 pages with cards at real size and thin cut borders (10 landscape or 9 portrait per page).
    /// Otherwise one card per page at card size, for PVC ID card printers.
    /// </summary>
    public static byte[] Build(IReadOnlyList<IdCardData> cards, IdCardFormat f, SchoolInfo school, IdCardOptions o) =>
        Compose(cards, f, school, o).GeneratePdf();

    /// <summary>The card document (also used to render PNG previews in checks).</summary>
    public static IDocument Compose(IReadOnlyList<IdCardData> cards, IdCardFormat f, SchoolInfo school, IdCardOptions o)
    {
        float w = (f.Portrait ? ShortMm : LongMm) * Mm, h = (f.Portrait ? LongMm : ShortMm) * Mm;
        var doc = Document.Create(container =>
        {
            if (o.Sheet)
            {
                var perRow = f.Portrait ? 3 : 2;
                float gapX = (f.Portrait ? 6 : 5) * Mm, gapY = (f.Portrait ? 6 : 3) * Mm;
                container.Page(page =>
                {
                    page.Size(PageSizes.A4);
                    page.MarginHorizontal(10 * Mm);
                    page.MarginVertical(5 * Mm);
                    page.DefaultTextStyle(x => x.FontSize(6.5f).FontColor("#111827"));
                    page.Content().Column(col =>
                    {
                        for (var i = 0; i < cards.Count; i += perRow)
                        {
                            var chunk = cards.Skip(i).Take(perRow).ToList();
                            col.Item().PaddingBottom(gapY).AlignCenter().Row(r =>
                            {
                                for (var j = 0; j < chunk.Count; j++)
                                {
                                    if (j > 0) r.ConstantItem(gapX);
                                    var card = chunk[j];
                                    r.ConstantItem(w).Height(h).Border(0.4f).BorderColor("#BDBDBD").Element(c => Card(c, card, f, school, o));
                                }
                            });
                        }
                    });
                });
            }
            else
            {
                foreach (var card in cards)
                    container.Page(page =>
                    {
                        page.Size(new PageSize(w, h));
                        page.Margin(0);
                        page.DefaultTextStyle(x => x.FontSize(6.5f).FontColor("#111827"));
                        page.Content().Width(w).Height(h).Element(c => Card(c, card, f, school, o));
                    });
            }
        });
        return doc;
    }

    // ------------------------------------------------------------------ card
    private static void Card(IContainer c, IdCardData d, IdCardFormat f, SchoolInfo s, IdCardOptions o)
    {
        var title = o.Student ? "STUDENT IDENTITY CARD" : "STAFF IDENTITY CARD";
        switch (f.Style)
        {
            case "stack": Portrait(c, d, f, s, o, title); break;
            case "side": Side(c, d, f, s, o, title); break;
            default: Band(c, d, f, s, o, title); break;
        }
    }

    private static string Contact(SchoolInfo s) => Cut(string.Join("  |  ", new[] { s.Address, s.Phone }.Where(x => !string.IsNullOrWhiteSpace(x))), 80);

    private static void Photo(IContainer c, IdCardData d, IdCardFormat f, float wMm, float hMm)
    {
        var box = c.Width(wMm * Mm).Height(hMm * Mm).Border(0.8f).BorderColor(f.Accent).Background(f.Soft);
        if (d.Photo is { } img) { box.Image(img).FitArea(); return; }
        var initials = string.Concat(d.Name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Take(2).Select(p => char.ToUpperInvariant(p[0])));
        box.AlignCenter().AlignMiddle().Text(initials.Length > 0 ? initials : "?").FontSize(16).Bold().FontColor(f.Primary);
    }

    /// <summary>Detail rows. skipClass drops the Class row where the class is already printed under the name.</summary>
    private static void Fields(ColumnDescriptor col, IdCardData d, IdCardFormat f, int max, float labelMm, int maxChars, bool skipClass = false)
    {
        foreach (var (label, value) in d.Fields.Where(x => !(skipClass && x.Label == "Class")).Take(max))
            col.Item().PaddingBottom(1.2f).Row(r =>
            {
                r.ConstantItem(labelMm * Mm).Text(label).FontSize(5.8f).Bold().FontColor(f.Accent);
                r.RelativeItem().Text(Cut(value, maxChars)).FontSize(6.2f);
            });
    }

    private static void Footer(IContainer c, IdCardFormat f, IdCardOptions o, string fg)
    {
        c.Row(r =>
        {
            r.RelativeItem().AlignMiddle().Text(string.IsNullOrWhiteSpace(o.ValidTill) ? "" : "Valid till: " + o.ValidTill).FontSize(5.8f).Bold().FontColor(fg);
            r.ConstantItem(26 * Mm).AlignBottom().Column(sc =>
            {
                sc.Item().LineHorizontal(0.5f).LineColor(fg);
                sc.Item().AlignCenter().Text(Cut(o.SignatureLabel, 22)).FontSize(5.2f).FontColor(fg);
            });
        });
    }

    /// <summary>Landscape with a colour header band (Classic, Elegant).</summary>
    private static void Band(IContainer c, IdCardData d, IdCardFormat f, SchoolInfo s, IdCardOptions o, string title)
    {
        var framed = f.Key == "elegant";
        (framed ? c.Border(1.6f).BorderColor(f.Accent) : c).Background("#FFFFFF").Column(col =>
        {
            col.Item().Height(12.5f * Mm).Background(f.Primary).PaddingHorizontal(3 * Mm).AlignMiddle().ScaleToFit().Column(h =>
            {
                h.Item().AlignCenter().Text(Cut(s.Name, 44)).FontSize(9).Bold().FontColor(f.OnPrimary);
                var contact = Contact(s);
                if (contact.Length > 0) h.Item().AlignCenter().Text(contact).FontSize(5).FontColor(f.OnPrimary);
            });
            col.Item().Height(4 * Mm).Background(framed ? f.Accent : f.Soft).AlignCenter().AlignMiddle()
                .Text(title).FontSize(5.8f).Bold().LetterSpacing(0.08f).FontColor(framed ? "#FFFFFF" : f.Primary);
            col.Item().Height(30.5f * Mm).PaddingHorizontal(3 * Mm).PaddingTop(2 * Mm).Row(r =>
            {
                r.ConstantItem(19 * Mm).Element(p => Photo(p, d, f, 19, 24));
                r.ConstantItem(3 * Mm);
                r.RelativeItem().ScaleToFit().Column(info =>
                {
                    info.Item().Text(Cut(d.Name, 30)).FontSize(8.5f).Bold().FontColor(f.Primary);
                    info.Item().PaddingBottom(1.5f).Text(t =>
                    {
                        t.Span(d.IdLabel + ": ").FontSize(6).FontColor(f.Accent).Bold();
                        t.Span(d.IdValue).FontSize(6.5f).Bold();
                    });
                    Fields(info, d, f, 5, 13, 34);
                });
            });
            col.Item().Height(7 * Mm).PaddingHorizontal(3 * Mm).PaddingBottom(1.5f * Mm).Element(x => Footer(x, f, o, f.Primary));
        });
    }

    /// <summary>Landscape with a vertical colour strip on the left (Corporate).</summary>
    private static void Side(IContainer c, IdCardData d, IdCardFormat f, SchoolInfo s, IdCardOptions o, string title)
    {
        c.Background("#FFFFFF").Row(row =>
        {
            row.ConstantItem(9 * Mm).Background(f.Primary).AlignCenter().AlignMiddle().RotateLeft()
                .Text(o.Student ? "STUDENT" : "STAFF").FontSize(9).Bold().LetterSpacing(0.2f).FontColor(f.OnPrimary);
            row.RelativeItem().Column(col =>
            {
                col.Item().Height(11 * Mm).PaddingHorizontal(3 * Mm).AlignMiddle().ScaleToFit().Column(h =>
                {
                    h.Item().Text(Cut(s.Name, 40)).FontSize(9).Bold().FontColor(f.Primary);
                    h.Item().Text(title).FontSize(5.5f).Bold().LetterSpacing(0.06f).FontColor(f.Accent);
                });
                col.Item().Height(0.8f * Mm).Background(f.Accent);
                col.Item().Height(34 * Mm).PaddingHorizontal(3 * Mm).PaddingTop(2 * Mm).Row(r =>
                {
                    r.RelativeItem().ScaleToFit().Column(info =>
                    {
                        info.Item().Text(Cut(d.Name, 28)).FontSize(8.5f).Bold();
                        info.Item().Text(Cut(d.Subtitle, 34)).FontSize(6.2f).FontColor(f.Accent).Bold();
                        info.Item().PaddingVertical(1.2f).Text(t =>
                        {
                            t.Span(d.IdLabel + ": ").FontSize(6).FontColor(f.Accent).Bold();
                            t.Span(d.IdValue).FontSize(6.5f).Bold();
                        });
                        Fields(info, d, f, 4, 13, 30, skipClass: true);
                    });
                    r.ConstantItem(2 * Mm);
                    r.ConstantItem(18 * Mm).Element(p => Photo(p, d, f, 18, 23));
                });
                col.Item().Height(8.2f * Mm).PaddingHorizontal(3 * Mm).PaddingBottom(1.5f * Mm).Element(x => Footer(x, f, o, f.Primary));
            });
        });
    }

    /// <summary>Portrait with header, centred photo and details (Modern, Vibrant, Minimal).</summary>
    private static void Portrait(IContainer c, IdCardData d, IdCardFormat f, SchoolInfo s, IdCardOptions o, string title)
    {
        var minimal = f.Key == "minimal";
        var headBg = minimal ? "#FFFFFF" : f.Primary;
        var headFg = minimal ? f.Primary : f.OnPrimary;
        c.Background("#FFFFFF").Column(col =>
        {
            col.Item().Height(15 * Mm).Background(headBg).PaddingHorizontal(2.5f * Mm).AlignMiddle().ScaleToFit().Column(h =>
            {
                h.Item().AlignCenter().Text(Cut(s.Name, 34)).FontSize(8).Bold().FontColor(headFg);
                var contact = Contact(s);
                if (contact.Length > 0) h.Item().AlignCenter().Text(Cut(contact, 52)).FontSize(4.6f).FontColor(headFg);
            });
            col.Item().Height(minimal ? 0.6f * Mm : 1.4f * Mm).Background(f.Accent);
            col.Item().Height(3.6f * Mm).AlignCenter().AlignMiddle().Text(title).FontSize(5.2f).Bold().LetterSpacing(0.06f).FontColor(f.Accent);
            col.Item().Height(24 * Mm).AlignCenter().Element(p => Photo(p, d, f, 19, 23));
            col.Item().Height(9 * Mm).PaddingHorizontal(2 * Mm).AlignMiddle().ScaleToFit().Column(n =>
            {
                n.Item().AlignCenter().Text(Cut(d.Name, 28)).FontSize(8.5f).Bold().FontColor(f.Primary);
                n.Item().AlignCenter().Text(Cut(d.Subtitle, 32)).FontSize(6).Bold().FontColor(f.Accent);
            });
            col.Item().Height(22 * Mm).PaddingHorizontal(3 * Mm).ScaleToFit().Column(info =>
            {
                info.Item().PaddingBottom(1.2f).Row(r =>
                {
                    r.ConstantItem(13 * Mm).Text(d.IdLabel).FontSize(5.8f).Bold().FontColor(f.Accent);
                    r.RelativeItem().Text(d.IdValue).FontSize(6.4f).Bold();
                });
                Fields(info, d, f, 5, 13, 26, skipClass: true);
            });
            col.Item().Height(10.6f * Mm).Background(minimal ? "#FFFFFF" : f.Soft).PaddingHorizontal(3 * Mm).PaddingVertical(1.5f * Mm)
                .Element(x => Footer(x, f, o, f.Primary));
        });
    }
}
