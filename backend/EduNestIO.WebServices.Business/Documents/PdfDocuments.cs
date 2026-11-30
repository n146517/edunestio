using System.Globalization;
using Newtonsoft.Json.Linq;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EduNestIO.WebServices.Business.Documents;

/// <summary>School details printed on every PDF.</summary>
public sealed record SchoolInfo(string Name, string? Address, string? Phone, string? Email, string? Footer, string Currency);

/// <summary>Visual style of a PDF format. The admin picks one per document type in Settings.</summary>
public sealed record PdfTheme(string Key, string Label, string Primary, string Accent, string Soft, string Header, string Table, bool Compact, bool Boxed);

/// <summary>
/// Builds the PDF versions of fee receipts, salary slips and report cards in five selectable formats.
/// Layout is shared; each theme changes colours, header style, table style, page size and borders.
/// </summary>
public static class PdfDocuments
{
    public static readonly IReadOnlyList<PdfTheme> Themes = new List<PdfTheme>
    {
        new("classic", "Classic",  "#111827", "#374151", "#F3F4F6", "centerbox", "grid",    false, true),
        new("modern",  "Modern",   "#14532D", "#16A34A", "#ECFDF3", "band",      "striped", false, false),
        new("compact", "Compact",  "#1F2937", "#6B7280", "#F9FAFB", "left",      "plain",   true,  false),
        new("elegant", "Elegant",  "#1E3A5F", "#B8860B", "#FBF7EE", "centerrule","rules",   false, true),
        new("minimal", "Minimal",  "#000000", "#555555", "#FFFFFF", "left",      "rules",   false, false)
    };

    static PdfDocuments() { QuestPDF.Settings.License = LicenseType.Community; }

    public static PdfTheme ThemeOf(string? key) => Themes.FirstOrDefault(t => t.Key.Equals(key, StringComparison.OrdinalIgnoreCase)) ?? Themes[1];

    // ------------------------------------------------------------------ helpers
    private static string S(JToken? t) => t is null || t.Type == JTokenType.Null ? "" : t.ToString();
    private static decimal D(JToken? t) => t is null || t.Type == JTokenType.Null ? 0m : t.Value<decimal>();
    private static DateTime? Dt(JToken? t) => t is null || t.Type == JTokenType.Null ? null : t.Type == JTokenType.Date ? t.Value<DateTime>() : DateTime.TryParse(t.ToString(), out var d) ? d : null;

    public static string Money(decimal v, string? cur)
    {
        var sym = (cur ?? "").ToUpperInvariant() switch { "INR" => "Rs. ", "USD" => "$", "GBP" => "GBP ", "EUR" => "EUR ", "" => "", var c => c + " " };
        return sym + v.ToString("#,##0.00", CultureInfo.InvariantCulture);
    }

    private static string DateText(DateTime? d, string fmt = "dd MMM yyyy") => d?.ToString(fmt, CultureInfo.InvariantCulture) ?? "-";

    private static void Header(ColumnDescriptor col, PdfTheme t, SchoolInfo s, string title, string? subtitle)
    {
        var contact = string.Join("  |  ", new[] { s.Address, s.Phone, s.Email }.Where(x => !string.IsNullOrWhiteSpace(x)));
        switch (t.Header)
        {
            case "band":
                col.Item().Background(t.Primary).Padding(14).Row(r =>
                {
                    r.RelativeItem().Column(c =>
                    {
                        c.Item().Text(s.Name).FontSize(17).Bold().FontColor("#FFFFFF");
                        if (contact.Length > 0) c.Item().Text(contact).FontSize(8).FontColor("#D1FAE5");
                    });
                    r.ConstantItem(170).AlignRight().Column(c =>
                    {
                        c.Item().AlignRight().Text(title).FontSize(15).Bold().FontColor("#FFFFFF");
                        if (subtitle is not null) c.Item().AlignRight().Text(subtitle).FontSize(9).FontColor("#D1FAE5");
                    });
                });
                break;
            case "centerbox":
            case "centerrule":
                col.Item().Border(t.Header == "centerbox" ? 1.5f : 0).BorderColor(t.Primary).PaddingVertical(10).PaddingHorizontal(8).Column(c =>
                {
                    c.Item().AlignCenter().Text(s.Name).FontSize(t.Header == "centerbox" ? 18 : 17).Bold().FontColor(t.Primary);
                    if (contact.Length > 0) c.Item().AlignCenter().Text(contact).FontSize(8).FontColor(t.Accent);
                    c.Item().PaddingTop(6).AlignCenter().Text(title.ToUpperInvariant()).FontSize(11).Bold().FontColor(t.Header == "centerrule" ? t.Accent : t.Primary);
                    if (subtitle is not null) c.Item().AlignCenter().Text(subtitle).FontSize(9).FontColor(t.Accent);
                });
                if (t.Header == "centerrule") col.Item().LineHorizontal(1.5f).LineColor(t.Accent);
                break;
            default:
                col.Item().Row(r =>
                {
                    r.RelativeItem().Column(c =>
                    {
                        c.Item().Text(s.Name).FontSize(t.Compact ? 13 : 16).Bold().FontColor(t.Primary);
                        if (contact.Length > 0) c.Item().Text(contact).FontSize(7.5f).FontColor(t.Accent);
                    });
                    r.ConstantItem(150).AlignRight().Column(c =>
                    {
                        c.Item().AlignRight().Text(title).FontSize(t.Compact ? 11 : 13).Bold().FontColor(t.Primary);
                        if (subtitle is not null) c.Item().AlignRight().Text(subtitle).FontSize(8).FontColor(t.Accent);
                    });
                });
                col.Item().PaddingTop(4).LineHorizontal(1).LineColor(t.Primary);
                break;
        }
    }

    private static IContainer HeadCell(IContainer c, PdfTheme t) =>
        t.Table switch
        {
            "grid" => c.Border(0.7f).BorderColor(t.Primary).Background(t.Soft).Padding(5),
            "plain" => c.BorderBottom(1).BorderColor(t.Primary).PaddingVertical(3).PaddingHorizontal(3),
            "rules" => c.BorderBottom(1.2f).BorderColor(t.Accent).PaddingVertical(5).PaddingHorizontal(3),
            _ => c.Background(t.Primary).PaddingVertical(5).PaddingHorizontal(6)
        };

    private static IContainer BodyCell(IContainer c, PdfTheme t, int i) =>
        t.Table switch
        {
            "grid" => c.Border(0.5f).BorderColor("#9CA3AF").Padding(5),
            "plain" => c.BorderBottom(0.4f).BorderColor("#D1D5DB").PaddingVertical(3).PaddingHorizontal(3),
            "rules" => c.BorderBottom(0.5f).BorderColor("#D1D5DB").PaddingVertical(5).PaddingHorizontal(3),
            _ => c.Background(i % 2 == 0 ? "#FFFFFF" : t.Soft).PaddingVertical(5).PaddingHorizontal(6)
        };

    private static string HeadColor(PdfTheme t) => t.Table == "striped" ? "#FFFFFF" : t.Primary;

    private static void Info(ColumnDescriptor col, PdfTheme t, IEnumerable<(string Label, string Value)> items, int perRow = 2)
    {
        var list = items.ToList();
        col.Item().PaddingTop(10).Background(t.Soft).Padding(t.Compact ? 6 : 10).Column(c =>
        {
            for (var i = 0; i < list.Count; i += perRow)
            {
                var chunk = list.Skip(i).Take(perRow).ToList();
                c.Item().PaddingBottom(4).Row(r =>
                {
                    foreach (var (label, value) in chunk)
                        r.RelativeItem().Column(cc =>
                        {
                            cc.Item().Text(label.ToUpperInvariant()).FontSize(7).FontColor(t.Accent).Bold();
                            cc.Item().Text(string.IsNullOrWhiteSpace(value) ? "-" : value).FontSize(t.Compact ? 9 : 10.5f);
                        });
                });
            }
        });
    }

    private static byte[] Build(PdfTheme t, SchoolInfo s, Action<ColumnDescriptor> body, string? watermark = null, string? watermarkColor = null)
    {
        var doc = Document.Create(container => container.Page(page =>
        {
            page.Size(t.Compact ? PageSizes.A5 : PageSizes.A4);
            page.Margin(t.Compact ? 22 : 34);
            page.DefaultTextStyle(x => x.FontSize(t.Compact ? 9 : 10).FontColor("#111827"));
            if (t.Boxed) page.Content().Border(1).BorderColor(t.Primary).Padding(12).Column(body);
            else page.Content().Column(body);
            if (watermark is not null)
                page.Foreground().AlignCenter().AlignMiddle().Rotate(-28).Text(watermark).FontSize(90).Bold().FontColor(watermarkColor ?? "#DCFCE7");
            page.Footer().Column(f =>
            {
                f.Item().LineHorizontal(0.5f).LineColor("#9CA3AF");
                f.Item().PaddingTop(3).Row(r =>
                {
                    r.RelativeItem().Text(string.IsNullOrWhiteSpace(s.Footer) ? "This is a computer-generated document." : s.Footer).FontSize(7.5f).FontColor("#6B7280");
                    r.ConstantItem(130).AlignRight().Text("Generated " + DateTime.Now.ToString("dd MMM yyyy", CultureInfo.InvariantCulture)).FontSize(7.5f).FontColor("#6B7280");
                });
            });
        }));
        return doc.GeneratePdf();
    }

    // ------------------------------------------------------------------ receipt
    public static byte[] Receipt(JObject d, string? format, SchoolInfo school)
    {
        var t = ThemeOf(format);
        var cur = S(d["currency_code"]).Length > 0 ? S(d["currency_code"]) : school.Currency;
        var reversed = d["reversed"]?.Value<bool>() == true;
        var lines = (d["lines"] as JArray)?.OfType<JObject>().ToList() ?? new List<JObject>();
        var amount = D(d["amount"]);
        return Build(t, school, col =>
        {
            Header(col, t, school, "FEE RECEIPT", "No. " + S(d["receipt_number"]));
            Info(col, t, new[]
            {
                ("Receipt date", DateText(Dt(d["paid_at"]), "dd MMM yyyy, hh:mm tt")), ("Payment mode", S(d["mode"]) + (S(d["reference"]).Length > 0 ? " (" + S(d["reference"]) + ")" : "")),
                ("Student", S(d["student_name"])), ("Admission no.", S(d["admission_number"])),
                ("Class", S(d["class_name"]) + (S(d["section_name"]).Length > 0 ? " - " + S(d["section_name"]) : "")), ("Guardian", S(d["guardian_name"]))
            });
            col.Item().PaddingTop(12).Table(tb =>
            {
                tb.ColumnsDefinition(c => { c.ConstantColumn(34); c.RelativeColumn(); c.ConstantColumn(110); });
                tb.Header(h =>
                {
                    h.Cell().Element(c => HeadCell(c, t)).Text("#").Bold().FontColor(HeadColor(t));
                    h.Cell().Element(c => HeadCell(c, t)).Text("Fee particulars").Bold().FontColor(HeadColor(t));
                    h.Cell().Element(c => HeadCell(c, t)).AlignRight().Text("Amount").Bold().FontColor(HeadColor(t));
                });
                if (lines.Count == 0) lines.Add(new JObject { ["fee_head_name"] = "Fee payment", ["amount"] = amount });
                var i = 0;
                foreach (var l in lines)
                {
                    var idx = i++;
                    tb.Cell().Element(c => BodyCell(c, t, idx)).Text((idx + 1).ToString());
                    tb.Cell().Element(c => BodyCell(c, t, idx)).Text(S(l["fee_head_name"]) + (S(l["note"]).Length > 0 ? " (" + S(l["note"]) + ")" : ""));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).AlignRight().Text(Money(D(l["amount"]), cur));
                }
            });
            col.Item().PaddingTop(10).AlignRight().Width(240).Background(t.Soft).Border(t.Boxed ? 0.8f : 0).BorderColor(t.Primary).Padding(10).Row(r =>
            {
                r.RelativeItem().Text("Amount paid").Bold().FontSize(11);
                r.ConstantItem(110).AlignRight().Text(Money(amount, cur)).Bold().FontSize(12).FontColor(t.Primary);
            });
            col.Item().PaddingTop(6).AlignRight().Text("Balance due: " + Money(D(d["balance"]), cur)).FontColor(t.Accent);
            if (reversed) col.Item().PaddingTop(8).Text("This receipt was reversed. Reason: " + (S(d["reversed_reason"]).Length > 0 ? S(d["reversed_reason"]) : "not recorded")).FontColor("#B91C1C").Bold();
            col.Item().PaddingTop(34).Row(r =>
            {
                r.RelativeItem().Column(c => { c.Item().LineHorizontal(0.6f).LineColor("#6B7280"); c.Item().PaddingTop(2).Text("Received by").FontSize(8).FontColor("#6B7280"); });
                r.ConstantItem(60);
                r.RelativeItem().Column(c => { c.Item().LineHorizontal(0.6f).LineColor("#6B7280"); c.Item().PaddingTop(2).AlignRight().Text("Authorised signatory").FontSize(8).FontColor("#6B7280"); });
            });
        }, reversed ? "REVERSED" : "PAID", reversed ? "#FEE2E2" : "#DCFCE7");
    }

    // ------------------------------------------------------------------ salary slip
    public static byte[] Payslip(JObject d, string? format, SchoolInfo school)
    {
        var t = ThemeOf(format);
        var cur = S(d["currency_code"]).Length > 0 ? S(d["currency_code"]) : school.Currency;
        var month = new DateTime(d["year"]?.Value<int>() ?? 2000, d["month"]?.Value<int>() ?? 1, 1);
        var paid = S(d["status"]) == "Paid";
        var earn = new List<(string, decimal)> { ("Basic", D(d["basic"])), ("House rent", D(d["hra"])), ("Transport", D(d["transport"])), ("Other allowance", D(d["other_allowance"])) };
        if (D(d["bonus"]) > 0) earn.Add(("Bonus", D(d["bonus"])));
        var ded = new List<(string, decimal)> { ("Provident fund", D(d["pf"])), ("Tax", D(d["tax"])), ("Other", D(d["other_deduction"])), ("Absence / unpaid days (" + S(d["unpaid_days"]) + ")", D(d["absence_deduction"])) };
        if (D(d["adjustment"]) > 0) ded.Add(("Adjustment", D(d["adjustment"])));
        var earnTotal = earn.Sum(x => x.Item2); var dedTotal = ded.Sum(x => x.Item2);
        return Build(t, school, col =>
        {
            Header(col, t, school, "SALARY SLIP", month.ToString("MMMM yyyy", CultureInfo.InvariantCulture));
            Info(col, t, new[]
            {
                ("Employee", S(d["teacher_name"])), ("Employee code", S(d["employee_code"])),
                ("Position", S(d["designation"])), ("Paid on", paid ? DateText(Dt(d["paid_on"])) + (S(d["pay_mode"]).Length > 0 ? " (" + S(d["pay_mode"]) + ")" : "") : "Not paid yet"),
                ("Working days", S(d["working_days"])), ("Present days", S(d["present_days"])),
                ("Paid leave days", S(d["paid_leave_days"])), ("Unpaid days", S(d["unpaid_days"]))
            }, 2);
            col.Item().PaddingTop(12).Row(r =>
            {
                void Side(RowDescriptor row, string title, List<(string, decimal)> items, decimal total)
                {
                    row.RelativeItem().Column(c =>
                    {
                        c.Item().Element(x => HeadCell(x, t)).Text(title).Bold().FontColor(HeadColor(t));
                        var i = 0;
                        foreach (var (name, amt) in items)
                        {
                            var idx = i++;
                            c.Item().Element(x => BodyCell(x, t, idx)).Row(rr => { rr.RelativeItem().Text(name); rr.ConstantItem(80).AlignRight().Text(Money(amt, cur)); });
                        }
                        c.Item().Element(x => BodyCell(x, t, 0)).Row(rr => { rr.RelativeItem().Text("Total").Bold(); rr.ConstantItem(80).AlignRight().Text(Money(total, cur)).Bold(); });
                    });
                }
                Side(r, "EARNINGS", earn, earnTotal);
                r.ConstantItem(14);
                Side(r, "DEDUCTIONS", ded, dedTotal);
            });
            col.Item().PaddingTop(12).Background(t.Soft).Border(t.Boxed ? 0.8f : 0).BorderColor(t.Primary).Padding(12).Row(r =>
            {
                r.RelativeItem().Text("NET SALARY").Bold().FontSize(12);
                r.ConstantItem(160).AlignRight().Text(Money(D(d["net"]), cur)).Bold().FontSize(15).FontColor(t.Primary);
            });
            if (S(d["note"]).Length > 0) col.Item().PaddingTop(6).Text("Note: " + S(d["note"])).FontColor(t.Accent);
            col.Item().PaddingTop(30).Row(r =>
            {
                r.RelativeItem().Column(c => { c.Item().LineHorizontal(0.6f).LineColor("#6B7280"); c.Item().PaddingTop(2).Text("Employee signature").FontSize(8).FontColor("#6B7280"); });
                r.ConstantItem(60);
                r.RelativeItem().Column(c => { c.Item().LineHorizontal(0.6f).LineColor("#6B7280"); c.Item().PaddingTop(2).AlignRight().Text("Authorised signatory").FontSize(8).FontColor("#6B7280"); });
            });
        }, paid ? "PAID" : "DRAFT", paid ? "#DCFCE7" : "#FEF3C7");
    }

    // ------------------------------------------------------------------ report card
    public static byte[] ReportCard(JObject d, string? format, SchoolInfo school)
    {
        var t = ThemeOf(format);
        var st = d["student"] as JObject ?? new JObject();
        var ex = d["exam"] as JObject ?? new JObject();
        var subjects = (d["subjects"] as JArray)?.OfType<JObject>().ToList() ?? new List<JObject>();
        var result = S(d["result"]);
        var pass = result.Equals("Pass", StringComparison.OrdinalIgnoreCase);
        return Build(t, school, col =>
        {
            Header(col, t, school, "REPORT CARD", S(ex["exam_name"]) + (S(ex["academic_year_name"]).Length > 0 ? " · " + S(ex["academic_year_name"]) : ""));
            Info(col, t, new[]
            {
                ("Student", (S(st["first_name"]) + " " + S(st["last_name"])).Trim()), ("Admission no.", S(st["admission_number"])),
                ("Class", S(st["class_name"]) + (S(st["section_name"]).Length > 0 ? " - " + S(st["section_name"]) : "")), ("Roll no.", S(st["roll_number"]))
            });
            col.Item().PaddingTop(12).Table(tb =>
            {
                tb.ColumnsDefinition(c => { c.RelativeColumn(3); c.ConstantColumn(60); c.ConstantColumn(50); c.ConstantColumn(50); c.ConstantColumn(66); c.ConstantColumn(54); });
                tb.Header(h =>
                {
                    foreach (var (txt, right) in new[] { ("Subject", false), ("Type", false), ("Max", true), ("Pass", true), ("Obtained", true), ("Result", false) })
                    {
                        var cell = h.Cell().Element(c => HeadCell(c, t));
                        (right ? cell.AlignRight() : cell).Text(txt).Bold().FontColor(HeadColor(t));
                    }
                });
                var i = 0;
                foreach (var s in subjects)
                {
                    var idx = i++; var absent = s["is_absent"]?.Value<bool>() == true; var passed = s["passed"]?.Value<bool>() == true;
                    tb.Cell().Element(c => BodyCell(c, t, idx)).Text(S(s["subject_name"]));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).Text(S(s["subject_type"]));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).AlignRight().Text(S(s["max_marks"]));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).AlignRight().Text(S(s["pass_marks"]));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).AlignRight().Text(absent ? "AB" : S(s["marks"]));
                    tb.Cell().Element(c => BodyCell(c, t, idx)).Text(absent ? "Absent" : passed ? "Pass" : "Fail").FontColor(absent || !passed ? "#B91C1C" : "#047857").Bold();
                }
                if (subjects.Count == 0)
                {
                    tb.Cell().ColumnSpan(6).Element(c => BodyCell(c, t, 0)).Text("No subject marks are available yet.");
                }
            });
            col.Item().PaddingTop(12).Row(r =>
            {
                void Box(string label, string value, string? color = null) => r.RelativeItem().Background(t.Soft).Border(t.Boxed ? 0.6f : 0).BorderColor(t.Primary).Padding(8).Column(c =>
                {
                    c.Item().Text(label.ToUpperInvariant()).FontSize(7).Bold().FontColor(t.Accent);
                    c.Item().Text(value).FontSize(14).Bold().FontColor(color ?? t.Primary);
                });
                Box("Total marks", S(d["obtained"]) + " / " + S(d["max_total"]));
                r.ConstantItem(8);
                Box("Percentage", D(d["percentage"]).ToString("0.##", CultureInfo.InvariantCulture) + "%");
                r.ConstantItem(8);
                Box("Grade", S(d["grade"]));
                r.ConstantItem(8);
                Box("Result", result, pass ? "#047857" : "#B91C1C");
            });
            col.Item().PaddingTop(36).Row(r =>
            {
                foreach (var label in new[] { "Class teacher", "Parent / guardian", "Principal" })
                {
                    r.RelativeItem().Column(c => { c.Item().LineHorizontal(0.6f).LineColor("#6B7280"); c.Item().PaddingTop(2).AlignCenter().Text(label).FontSize(8).FontColor("#6B7280"); });
                    if (label != "Principal") r.ConstantItem(24);
                }
            });
        }, d["is_published"]?.Value<bool>() == false ? "DRAFT" : null, "#FEF3C7");
    }

    // ------------------------------------------------------------------ preview samples
    public static JObject SampleReceipt() => new()
    {
        ["receipt_number"] = "RCPT-00123", ["paid_at"] = DateTime.Now, ["mode"] = "UPI", ["reference"] = "UTR 4382910", ["student_name"] = "Aarav Sharma",
        ["admission_number"] = "ADM-0042", ["class_name"] = "Grade 5", ["section_name"] = "A", ["guardian_name"] = "Mr. Rakesh Sharma", ["amount"] = 7500, ["balance"] = 2500, ["reversed"] = false,
        ["lines"] = new JArray(new JObject { ["fee_head_name"] = "Tuition fee", ["note"] = "Term 2", ["amount"] = 6000 }, new JObject { ["fee_head_name"] = "Transport fee", ["note"] = "Nov 2026", ["amount"] = 1500 })
    };

    public static JObject SamplePayslip() => new()
    {
        ["year"] = DateTime.Now.Year, ["month"] = DateTime.Now.Month, ["teacher_name"] = "Anita Verma", ["employee_code"] = "TCH-0001", ["designation"] = "Senior Teacher", ["status"] = "Paid",
        ["paid_on"] = DateTime.Now, ["pay_mode"] = "Bank transfer", ["working_days"] = 26, ["present_days"] = 24, ["paid_leave_days"] = 1, ["unpaid_days"] = 1, ["basic"] = 30000, ["hra"] = 6000,
        ["transport"] = 2000, ["other_allowance"] = 2000, ["pf"] = 3600, ["tax"] = 1400, ["other_deduction"] = 0, ["absence_deduction"] = 1538.46, ["bonus"] = 500, ["adjustment"] = 0, ["net"] = 33961.54
    };

    public static JObject SampleReportCard() => new()
    {
        ["is_published"] = true, ["obtained"] = 412, ["max_total"] = 500, ["percentage"] = 82.4, ["grade"] = "A", ["result"] = "Pass",
        ["student"] = new JObject { ["first_name"] = "Aarav", ["last_name"] = "Sharma", ["admission_number"] = "ADM-0042", ["class_name"] = "Grade 5", ["section_name"] = "A", ["roll_number"] = "12" },
        ["exam"] = new JObject { ["exam_name"] = "Half Yearly Exam", ["academic_year_name"] = "2026-27" },
        ["subjects"] = new JArray(
            Sub("English", 100, 33, 78), Sub("Mathematics", 100, 33, 91), Sub("Science", 100, 33, 84), Sub("Social Studies", 100, 33, 76), Sub("Hindi", 100, 33, 83))
    };

    private static JObject Sub(string n, int max, int pass, int got) => new() { ["subject_name"] = n, ["subject_type"] = "Theory", ["max_marks"] = max, ["pass_marks"] = pass, ["marks"] = got, ["is_absent"] = false, ["passed"] = got >= pass };
}
