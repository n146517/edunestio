using System.Globalization;
using Newtonsoft.Json.Linq;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EduNestIO.WebServices.Business.Documents;

/// <summary>PDF documents for platform subscription billing (receipt and invoice), issued by the platform owner to a school.</summary>
public static class SubscriptionPdf
{
    private const string Primary = "#15803D";
    private const string Soft = "#F0FDF4";

    static SubscriptionPdf() { QuestPDF.Settings.License = LicenseType.Community; }

    private static string S(JToken? t) => t is null || t.Type == JTokenType.Null ? "" : t.ToString();
    private static decimal D(JToken? t) => t is null || t.Type == JTokenType.Null ? 0m : t.Value<decimal>();
    private static string Date(JToken? t, string fmt = "dd MMM yyyy")
        => t is null || t.Type == JTokenType.Null ? "-" : (t.Type == JTokenType.Date ? t.Value<DateTime>() : DateTime.TryParse(t.ToString(), CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : (DateTime?)null)?.ToString(fmt, CultureInfo.InvariantCulture) ?? "-";
    private static string Money(JToken? t, string? cur) => PdfDocuments.Money(D(t), cur);

    private static void Row(ColumnDescriptor col, string label, string value, bool bold = false)
    {
        col.Item().PaddingVertical(3).BorderBottom(0.5f).BorderColor("#E5E7EB").Row(r =>
        {
            r.ConstantItem(150).Text(label).FontColor("#6B7280");
            var t = r.RelativeItem().Text(value);
            if (bold) t.Bold();
        });
    }

    private static byte[] Build(string title, string number, Action<ColumnDescriptor> body, string? stamp, string stampColor)
    {
        var doc = Document.Create(c => c.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.Margin(34);
            page.DefaultTextStyle(x => x.FontSize(10).FontColor("#111827"));
            page.Content().Column(col =>
            {
                col.Item().Background(Primary).Padding(14).Row(r =>
                {
                    r.RelativeItem().Column(c2 =>
                    {
                        c2.Item().Text("EduNestIO").FontSize(18).Bold().FontColor("#FFFFFF");
                        c2.Item().Text("School Management Platform").FontSize(8).FontColor("#D1FAE5");
                    });
                    r.ConstantItem(190).AlignRight().Column(c2 =>
                    {
                        c2.Item().AlignRight().Text(title).FontSize(15).Bold().FontColor("#FFFFFF");
                        c2.Item().AlignRight().Text(number).FontSize(9).FontColor("#D1FAE5");
                    });
                });
                col.Item().PaddingTop(14).Column(body);
            });
            if (stamp is not null)
                page.Foreground().AlignCenter().AlignMiddle().Rotate(-28).Text(stamp).FontSize(90).Bold().FontColor(stampColor);
            page.Footer().Column(f =>
            {
                f.Item().LineHorizontal(0.5f).LineColor("#9CA3AF");
                f.Item().PaddingTop(3).Text("This is a computer-generated document issued by EduNestIO.").FontSize(7.5f).FontColor("#6B7280");
            });
        }));
        return doc.GeneratePdf();
    }

    /// <summary>Receipt for one subscription payment (shape of billing.fn_payment_get).</summary>
    public static byte[] Receipt(JObject d)
    {
        var cur = S(d["currency_code"]);
        return Build("PAYMENT RECEIPT", S(d["receipt_number"]), col =>
        {
            col.Item().Background(Soft).Padding(12).Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Received from").FontSize(8).FontColor("#6B7280");
                    c.Item().Text(S(d["school_name"])).FontSize(13).Bold();
                    var addr = string.Join("  |  ", new[] { S(d["school_address"]), S(d["school_phone"]) }.Where(x => x.Length > 0));
                    if (addr.Length > 0) c.Item().Text(addr).FontSize(8).FontColor("#6B7280");
                });
                r.ConstantItem(150).AlignRight().Column(c =>
                {
                    c.Item().AlignRight().Text("Amount paid").FontSize(8).FontColor("#6B7280");
                    c.Item().AlignRight().Text(Money(d["amount"], cur)).FontSize(16).Bold().FontColor(Primary);
                });
            });
            col.Item().PaddingTop(12).Column(c =>
            {
                Row(c, "Receipt number", S(d["receipt_number"]), true);
                Row(c, "Payment date", Date(d["paid_on"], "dd MMM yyyy, hh:mm tt"));
                Row(c, "Payment method", S(d["method"]));
                if (S(d["reference"]).Length > 0) Row(c, "Reference", S(d["reference"]));
                Row(c, "Invoice", S(d["invoice_number"]));
                Row(c, "Plan", $"{S(d["plan_name"])} ({S(d["billing_cycle"])})");
                Row(c, "Billing period", $"{Date(d["period_start"])} to {Date(d["period_end"])}");
                Row(c, "Active students billed", S(d["student_count"]));
                Row(c, "Invoice total", Money(d["invoice_total"], cur));
                Row(c, "Total paid on invoice", Money(d["invoice_paid"], cur));
                Row(c, "Balance", Money(d["invoice_balance"], cur), true);
            });
        }, "PAID", "#DCFCE7");
    }

    /// <summary>Invoice (shape of billing.fn_invoice_get).</summary>
    public static byte[] Invoice(JObject d)
    {
        var cur = S(d["currency_code"]);
        var status = S(d["status"]);
        var payments = (d["payments"] as JArray)?.OfType<JObject>().ToList() ?? new List<JObject>();
        return Build("INVOICE", S(d["invoice_number"]), col =>
        {
            col.Item().Background(Soft).Padding(12).Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Billed to").FontSize(8).FontColor("#6B7280");
                    c.Item().Text(S(d["school_name"])).FontSize(13).Bold();
                    var addr = string.Join("  |  ", new[] { S(d["school_address"]), S(d["school_phone"]) }.Where(x => x.Length > 0));
                    if (addr.Length > 0) c.Item().Text(addr).FontSize(8).FontColor("#6B7280");
                });
                r.ConstantItem(150).AlignRight().Column(c =>
                {
                    c.Item().AlignRight().Text("Amount due").FontSize(8).FontColor("#6B7280");
                    c.Item().AlignRight().Text(Money(d["balance"], cur)).FontSize(16).Bold().FontColor(Primary);
                    c.Item().AlignRight().Text("Due " + Date(d["due_date"])).FontSize(8).FontColor("#6B7280");
                });
            });
            col.Item().PaddingTop(12).Column(c =>
            {
                Row(c, "Invoice number", S(d["invoice_number"]), true);
                Row(c, "Issued on", Date(d["issued_at"]));
                Row(c, "Plan", $"{S(d["plan_name"])} ({S(d["billing_cycle"])})");
                Row(c, "Billing period", $"{Date(d["period_start"])} to {Date(d["period_end"])}");
                Row(c, "Due date", Date(d["due_date"]));
                if (D(d["base_amount"]) > 0) Row(c, "Base charge", Money(d["base_amount"], cur));
                if (D(d["student_amount"]) > 0)
                    Row(c, $"{S(d["student_count"])} students x {Money(d["per_student_price"], cur)}", Money(d["student_amount"], cur));
                if (D(d["discount_amount"]) > 0) Row(c, "Discount", "- " + Money(d["discount_amount"], cur));
                Row(c, "Total", Money(d["total_amount"], cur), true);
                Row(c, "Paid", Money(d["amount_paid"], cur));
                Row(c, "Balance", Money(d["balance"], cur), true);
            });
            if (payments.Count > 0)
            {
                col.Item().PaddingTop(12).Text("Payments").Bold();
                foreach (var p in payments)
                    col.Item().PaddingTop(3).Text($"{S(p["receipt_number"])}  |  {Date(p["paid_on"])}  |  {S(p["method"])}  |  {Money(p["amount"], cur)}").FontSize(9);
            }
        }, status == "Paid" ? "PAID" : null, "#DCFCE7");
    }
}
