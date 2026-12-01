using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business.Documents;
using EduNestIO.WebServices.Business.Messaging;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;
namespace EduNestIO.WebServices.Business;

/// <summary>
/// WhatsApp messages about the platform subscription: invoice issued, expiring, overdue, expired and payment receipts.
/// Sent to the school's billing contact (or school phone). Recorded in the message outbox with category "Billing";
/// with the Manual provider they wait for the owner/admin to open them in WhatsApp (wa.me link).
/// </summary>
public partial class NotificationBL
{
    private static T WithBilling<T>(Func<BillingDA, T> f) { BillingDA? d = null; try { d = (BillingDA)GetDBObject(DAType.Billing)!; return f(d); } finally { ReleaseDBObject(d); } }

    private sealed record BillingCtx(JObject Inv, int Tenant, string? Phone, string? Contact);

    internal static string SubPayUrl(string token) => $"{AppConfig.PublicWebUrl}/subscription-pay/{token}";
    internal static string SubReceiptUrl(string token, long paymentId) => $"{AppConfig.PublicApiUrl}/api/public/subscription/{token}/receipt/{paymentId}/pdf";

    /// <summary>Billing "today" (Asia/Kolkata), matching billing.fn_today().</summary>
    private static DateTime BillingToday() => DateTime.UtcNow.AddHours(5.5).Date;

    private static BillingCtx? LoadBilling(long invoiceId, string? phoneOverride = null)
    {
        var r = WithBilling(d => d.InvoiceGet(0, invoiceId));
        if (r.result_code != 0 || r.data is not JObject inv) return null;
        var phone = Nz(phoneOverride ?? "") ?? Nz(S(inv["contact_phone"])) ?? Nz(S(inv["school_phone"]));
        return new BillingCtx(inv, inv["tenant_id"]!.Value<int>(), phone, Nz(S(inv["contact_name"])));
    }

    private static BillingMessages.Inv ToInv(BillingCtx c)
    {
        var i = c.Inv;
        return new BillingMessages.Inv(S(i["school_name"]), c.Contact, S(i["invoice_number"]), S(i["plan_name"]), S(i["billing_cycle"]),
            i["period_start"]!.Value<DateTime>(), i["period_end"]!.Value<DateTime>(), i["due_date"]!.Value<DateTime>(),
            i["student_count"]?.Value<int>() ?? 0, Dec(i["total_amount"]), Dec(i["balance"]), S(i["currency_code"]), SubPayUrl(S(i["pay_token"])));
    }

    private static string BillingBody(BillingCtx c, string kind)
    {
        var inv = ToInv(c);
        var today = BillingToday();
        var graceDays = c.Inv["grace_days"]?.Value<int>() ?? 0;
        var over = (int)(today - inv.DueDate.Date).TotalDays;
        var graceEnd = inv.DueDate.Date.AddDays(graceDays);
        return kind switch
        {
            "InvoiceIssued" => BillingMessages.InvoiceIssued(inv),
            "Expiring" => BillingMessages.Expiring(inv, -over),
            "Expired" => BillingMessages.Overdue(inv, Math.Max(over, 1), graceEnd, true),
            "Overdue" => BillingMessages.Overdue(inv, Math.Max(over, 1), graceEnd, today > graceEnd),
            _ => over > 0 ? BillingMessages.Overdue(inv, over, graceEnd, today > graceEnd) : BillingMessages.Expiring(inv, -over)
        };
    }

    /// <summary>Sends the WhatsApp messages for events produced by the billing engine (runs in the background).</summary>
    public void DispatchBillingEvents(JArray events)
    {
        if (events.Count == 0) return;
        Background(nameof(DispatchBillingEvents), () =>
        {
            foreach (var e in events.OfType<JObject>())
            {
                var ctx = LoadBilling(e["invoice_id"]!.Value<long>());
                if (ctx is null) continue;
                var body = BillingBody(ctx, S(e["kind"])).Replace("\r\n", "\n");
                Deliver(ctx.Tenant, 0, "Billing", null, ctx.Contact, ctx.Phone, body, "billing:" + S(e["key"]));
            }
        });
    }

    /// <summary>Sends the invoice/reminder details now (owner or school admin). Optional phone overrides the billing contact.</summary>
    public SendSummary SendBillingReminder(long invoiceId, string? phoneOverride)
    {
        var summary = new SendSummary();
        var ctx = LoadBilling(invoiceId, phoneOverride);
        if (ctx is null) { Tally(summary, Outcome.Failed); return summary; }
        var status = S(ctx.Inv["status"]);
        if (status is "Paid" or "Cancelled") { Tally(summary, Outcome.Skipped); return summary; }
        var body = BillingBody(ctx, "Reminder").Replace("\r\n", "\n");
        Tally(summary, Deliver(ctx.Tenant, 0, "Billing", null, ctx.Contact, ctx.Phone, body, $"billing-manual:{invoiceId}:{DateTime.UtcNow:yyyyMMddHHmmssfff}"));
        return summary;
    }

    private SendSummary SendBillingReceiptCore(long paymentId, string dedupe)
    {
        var summary = new SendSummary();
        var pr = WithBilling(d => d.PaymentGet(0, paymentId));
        if (pr.result_code != 0 || pr.data is not JObject p) { Tally(summary, Outcome.Failed); return summary; }
        var ctx = LoadBilling(p["invoice_id"]!.Value<long>());
        if (ctx is null) { Tally(summary, Outcome.Failed); return summary; }
        var token = S(ctx.Inv["pay_token"]);
        var body = BillingMessages.Receipt(S(p["school_name"]), ctx.Contact, S(p["receipt_number"]), Dec(p["amount"]), S(p["method"]),
            p["paid_on"]!.Value<DateTime>(), S(p["invoice_number"]), Dec(p["invoice_balance"]), S(p["currency_code"]), SubReceiptUrl(token, paymentId)).Replace("\r\n", "\n");
        Tally(summary, Deliver(ctx.Tenant, 0, "Billing", null, ctx.Contact, ctx.Phone, body, dedupe,
            () => (SubscriptionPdf.Receipt(p), $"Receipt-{S(p["receipt_number"])}.pdf")));
        return summary;
    }

    /// <summary>Automatic receipt after a successful payment (background, de-duplicated).</summary>
    public void NotifyBillingPaymentAsync(long paymentId) => Background(nameof(NotifyBillingPaymentAsync), () => SendBillingReceiptCore(paymentId, $"billing-receipt:{paymentId}"));

    /// <summary>Resends a receipt on WhatsApp on request.</summary>
    public SendSummary SendBillingReceipt(long paymentId) => SendBillingReceiptCore(paymentId, $"billing-receipt-resend:{paymentId}:{DateTime.UtcNow:yyyyMMddHHmmssfff}");
}
