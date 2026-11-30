using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.WebServices.Business.Messaging;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Result of sending one batch of guardian messages.</summary>
public class SendSummary
{
    public int Total { get; set; }
    /// <summary>Delivered through the WhatsApp provider.</summary>
    public int Sent { get; set; }
    /// <summary>Waiting for staff to open in WhatsApp (Manual provider).</summary>
    public int Queued { get; set; }
    public int Failed { get; set; }
    /// <summary>No usable guardian phone number, or nothing due.</summary>
    public int Skipped { get; set; }
    /// <summary>Already sent earlier (de-duplicated).</summary>
    public int Duplicate { get; set; }
    /// <summary>Messages waiting for staff to open in WhatsApp (Manual provider), so the UI can offer one-tap links.</summary>
    public List<QueuedMessage> Messages { get; set; } = new();
}

public class QueuedMessage
{
    public long OutboxId { get; set; }
    public string? Name { get; set; }
    public string Phone { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
}

/// <summary>
/// Builds guardian WhatsApp messages (fee reminders, receipts, absence, assignment
/// marks, school activities, announcements), records each in the outbox and, when a
/// provider is configured, delivers them. Automatic events never block or fail the
/// request that triggered them.
/// </summary>
public partial class NotificationBL
{
    private static CommunicationDA Comm() => (CommunicationDA)GetDBObject(DAType.Communication)!;
    private static FeeDA Fee() => (FeeDA)GetDBObject(DAType.Fee)!;

    private static T WithComm<T>(Func<CommunicationDA, T> f) { CommunicationDA? d = null; try { d = Comm(); return f(d); } finally { ReleaseDBObject(d); } }
    private static T WithFee<T>(Func<FeeDA, T> f) { FeeDA? d = null; try { d = Fee(); return f(d); } finally { ReleaseDBObject(d); } }

    // ---- core: queue + deliver one message ------------------------------------------
    private enum Outcome { Sent, Queued, Failed, Skipped, Duplicate }
    private sealed record Delivery(Outcome Outcome, QueuedMessage? Queued = null);

    private static Delivery Deliver(int tenant, long actor, string category, long? studentId, string? recipient, string? rawPhone,
        string body, string? dedupeKey, Func<(byte[] Pdf, string FileName)?>? pdfFactory = null)
    {
        var phone = WhatsAppSender.NormalizePhone(rawPhone);
        body = body.Replace("\r\n", "\n");
        var add = WithComm(d => d.OutboxAdd(tenant, new
        {
            student_id = studentId,
            recipient_name = recipient,
            phone,
            category,
            body,
            dedupe_key = dedupeKey,
            created_by = actor,
            status = phone is null ? "Skipped" : "Pending",
            error = phone is null ? "Guardian phone number is missing or invalid." : null
        }));
        if (add.result_code != 0) return new Delivery(Outcome.Failed);
        if (add.data?["duplicate"]?.Value<bool>() == true) return new Delivery(Outcome.Duplicate);
        if (phone is null) return new Delivery(Outcome.Skipped);
        var outboxId = add.data!["outbox_id"]!.Value<long>();
        if (!WhatsAppSender.IsAutomatic)
            return new Delivery(Outcome.Queued, new QueuedMessage { OutboxId = outboxId, Name = recipient, Phone = phone, Body = body });

        SendResult res = default;
        var attached = false;
        if (pdfFactory is not null)
        {
            try
            {
                var doc = pdfFactory();
                if (doc is { } dd) { res = WhatsAppSender.SendDocumentAsync(phone, dd.Pdf, dd.FileName, body).GetAwaiter().GetResult(); attached = res.Ok; }
            }
            catch { /* fall back to text with the download link */ }
        }
        if (!attached) res = WhatsAppSender.SendAsync(phone, body).GetAwaiter().GetResult();
        WithComm(d => d.OutboxMark(tenant, new
        {
            outbox_id = outboxId,
            status = res.Ok ? "Sent" : "Failed",
            provider = "WhatsAppCloud",
            provider_ref = res.ProviderRef,
            error = res.Error
        }));
        return new Delivery(res.Ok ? Outcome.Sent : Outcome.Failed);
    }

    private static void Tally(SendSummary s, Outcome o) => Tally(s, new Delivery(o));

    private static void Tally(SendSummary s, Delivery d)
    {
        s.Total++;
        switch (d.Outcome)
        {
            case Outcome.Sent: s.Sent++; break;
            case Outcome.Queued: s.Queued++; if (d.Queued is not null && s.Messages.Count < 100) s.Messages.Add(d.Queued); break;
            case Outcome.Failed: s.Failed++; break;
            case Outcome.Skipped: s.Skipped++; break;
            case Outcome.Duplicate: s.Duplicate++; break;
        }
    }

    private static void Background(string name, Action work)
    {
        _ = Task.Run(() =>
        {
            try { work(); }
            catch (Exception ex)
            {
                LogWriter.WriteLog(new LogDTO
                {
                    FunctionName = name, ClassName = nameof(NotificationBL), LogStringLevel = LoggingLevel.Exceptional,
                    ExceptionString = ex.Message, StackTrace = ex.StackTrace, Message = "Background WhatsApp notification failed."
                });
            }
        });
    }

    internal static JArray Students(int tenant, object payload)
    {
        var r = WithComm(d => d.NotifyStudents(tenant, payload));
        return r.result_code == 0 && r.data?["items"] is JArray a ? a : new JArray();
    }

    internal static string S(JToken? t) => t?.Type == JTokenType.Null ? "" : t?.ToString() ?? "";
    internal static decimal Dec(JToken? t) => t is null || t.Type == JTokenType.Null ? 0m : t.Value<decimal>();
    private static string PayUrl(string token) => $"{EduNestIO.Common.AppConfig.PublicWebUrl}/pay/{token}";

    private static string? IssuePayLink(int tenant, long studentId)
    {
        var r = WithFee(d => d.PayLinkIssue(tenant, studentId));
        return r.result_code == 0 ? r.data?["token"]?.ToString() : null;
    }

    // ---- fee reminders (manual action) ----------------------------------------------
    public SendSummary SendFeeReminders(int tenant, long actor, IEnumerable<long> studentIds)
    {
        var summary = new SendSummary();
        var ids = studentIds.Distinct().Take(500).ToList();
        if (ids.Count == 0) return summary;
        var students = Students(tenant, new { student_ids = ids });

        foreach (var st in students)
        {
            var sid = st["student_id"]!.Value<long>();
            var ledger = WithFee(d => d.Ledger(tenant, sid));
            var items = ledger.data?["items"] as JArray ?? new JArray();
            var due = items.Where(i => Dec(i["balance"]) > 0).ToList();
            if (due.Count == 0) { Tally(summary, Outcome.Skipped); continue; }

            var token = IssuePayLink(tenant, sid);
            if (token is null) { Tally(summary, Outcome.Failed); continue; }
            var lines = due.Select(i => new MessageTemplates.FeeLine(S(i["fee_head_name"]), Dec(i["balance"]),
                i["due_date"] is { Type: not JTokenType.Null } dd ? (DateTime?)dd.Value<DateTime>() : null));
            var body = MessageTemplates.FeeReminder(S(st["school_name"]), S(st["guardian_name"]), S(st["student_name"]),
                S(st["class_name"]), S(st["section_name"]), lines, Dec(ledger.data?["balance"]), S(ledger.data?["currency_code"]), PayUrl(token));
            Tally(summary, Deliver(tenant, actor, "Fee", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body, null));
        }
        return summary;
    }

    // ---- automatic events -----------------------------------------------------------
    public void NotifyPaymentAsync(int tenant, long actor, long paymentId) => Background(nameof(NotifyPaymentAsync), () =>
    {
        var p = WithFee(d => d.PaymentGet(tenant, paymentId));
        if (p.result_code != 0 || p.data is null) return;
        var sid = p.data["student_id"]!.Value<long>();
        var st = Students(tenant, new { student_ids = new[] { sid } }).FirstOrDefault();
        if (st is null) return;
        var balance = Dec(p.data["balance"]);
        var token = balance > 0 ? IssuePayLink(tenant, sid) : null;
        var body = MessageTemplates.PaymentReceipt(S(p.data["school_name"]), S(st["guardian_name"]), S(p.data["student_name"]),
            S(p.data["receipt_number"]), Dec(p.data["amount"]), S(p.data["mode"]), p.data["paid_at"]!.Value<DateTime>(),
            balance, S(p.data["currency_code"]), token is null ? null : PayUrl(token));
        var docs = new DocumentBL();
        body += "\nDownload receipt (PDF): " + docs.Link(tenant, "Receipt", paymentId, null);
        Deliver(tenant, actor, "Payment", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body, $"payment:{paymentId}",
            () => docs.ReceiptPdf(tenant, paymentId) is { } pdf ? (pdf.Bytes, pdf.FileName) : null);
    });

    public void NotifyAbsentAsync(int tenant, long actor, DateTime date, IEnumerable<long> studentIds) => Background(nameof(NotifyAbsentAsync), () =>
    {
        var ids = studentIds.Distinct().ToList();
        if (ids.Count == 0) return;
        foreach (var st in Students(tenant, new { student_ids = ids, attend_date = date.ToString("yyyy-MM-dd") }))
        {
            var sid = st["student_id"]!.Value<long>();
            var body = MessageTemplates.Absent(S(st["school_name"]), S(st["guardian_name"]), S(st["student_name"]), S(st["class_name"]),
                S(st["section_name"]), date, st["month_absent"]?.Value<long?>(), st["month_marked"]?.Value<long?>());
            Deliver(tenant, actor, "Attendance", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body, $"absent:{sid}:{date:yyyyMMdd}");
        }
    });

    public void NotifyAssignmentGradedAsync(int tenant, long actor, long submissionId) => Background(nameof(NotifyAssignmentGradedAsync), () =>
    {
        var g = WithComm(d => d.AssignmentGradeContext(tenant, submissionId));
        if (g.result_code != 0 || g.data is null) return;
        var sid = g.data["student_id"]!.Value<long>();
        var st = Students(tenant, new { student_ids = new[] { sid } }).FirstOrDefault();
        if (st is null) return;
        decimal? marks = g.data["marks"] is { Type: not JTokenType.Null } m ? m.Value<decimal>() : null;
        decimal? max = g.data["max_marks"] is { Type: not JTokenType.Null } x ? x.Value<decimal>() : null;
        var body = MessageTemplates.AssignmentMarks(S(st["school_name"]), S(st["guardian_name"]), S(st["student_name"]),
            S(g.data["title"]), S(g.data["subject_name"]), marks, max, S(g.data["feedback"]));
        Deliver(tenant, actor, "Assignment", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body,
            $"assignment:{submissionId}:{marks?.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture)}");
    });

    // ---- activities & announcements (manual action) ---------------------------------
    public (DbResult Result, SendSummary? Summary) SendActivity(int tenant, long actor, ActivityNotifyVO vo)
    {
        var a = WithComm(d => d.ActivityGet(tenant, vo.ActivityId));
        if (a.result_code != 0 || a.data is null) return (a, null);

        var classId = a.data["class_id"] is { Type: not JTokenType.Null } c ? c.Value<long>() : (long?)null;
        var audience = classId is null ? "All students" : S(a.data["class_name"]);
        var stamp = vo.Resend ? DateTime.UtcNow.ToString("yyyyMMddHHmmss") : "1";
        var summary = new SendSummary();
        foreach (var st in Students(tenant, new { class_id = classId }))
        {
            var sid = st["student_id"]!.Value<long>();
            var body = MessageTemplates.Activity(S(st["school_name"]), S(st["guardian_name"]), S(a.data["title"]), S(a.data["activity_type"]),
                a.data["start_date"]!.Value<DateTime>(), a.data["end_date"] is { Type: not JTokenType.Null } e ? (DateTime?)e.Value<DateTime>() : null,
                FormatTime(S(a.data["start_time"])), S(a.data["venue"]), S(a.data["description"]), audience);
            Tally(summary, Deliver(tenant, actor, "Activity", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body,
                $"activity:{vo.ActivityId}:{sid}:{stamp}"));
        }
        WithComm(d => d.ActivityMarkNotified(tenant, vo.ActivityId, summary.Total - summary.Skipped));
        return (a, summary);
    }

    public SendSummary SendAnnouncement(int tenant, long actor, AnnouncementVO vo)
    {
        var summary = new SendSummary();
        var stamp = DateTime.UtcNow.ToString("yyyyMMddHHmmssfff");
        foreach (var st in Students(tenant, new { class_id = vo.ClassId, section_id = vo.SectionId }))
        {
            var sid = st["student_id"]!.Value<long>();
            var body = MessageTemplates.Announcement(S(st["school_name"]), S(st["guardian_name"]), vo.Message);
            Tally(summary, Deliver(tenant, actor, "General", sid, NullIfEmpty(S(st["guardian_name"])), S(st["phone"]), body, $"announce:{stamp}:{sid}"));
        }
        return summary;
    }

    // ---- outbox management -----------------------------------------------------------
    public DbResult OutboxList(int tenant, string? category, string? status, string? search, int page, int pageSize)
        => WithComm(d => d.OutboxList(tenant, new { category, status, search, page, page_size = pageSize }));

    /// <summary>Staff confirms they sent the message from their own WhatsApp.</summary>
    public DbResult OutboxMark(int tenant, long outboxId, string status)
        => WithComm(d => d.OutboxMark(tenant, new { outbox_id = outboxId, status, provider = "Manual" }));

    /// <summary>Retries a Failed message through the provider.</summary>
    public DbResult OutboxRetry(int tenant, long outboxId)
    {
        var m = WithComm(d => d.OutboxGet(tenant, outboxId));
        if (m.result_code != 0 || m.data is null) return m;
        if (!WhatsAppSender.IsAutomatic)
            return new DbResult { result_code = 3, message = "Automatic WhatsApp sending is not configured. Use \"Open in WhatsApp\" instead." };
        var phone = WhatsAppSender.NormalizePhone(S(m.data["phone"]));
        if (phone is null)
            return new DbResult { result_code = 3, message = "This message has no valid phone number." };
        var res = WhatsAppSender.SendAsync(phone, S(m.data["body"])).GetAwaiter().GetResult();
        return WithComm(d => d.OutboxMark(tenant, new
        {
            outbox_id = outboxId, status = res.Ok ? "Sent" : "Failed", provider = "WhatsAppCloud",
            provider_ref = res.ProviderRef, error = res.Error
        }));
    }

    private static string? NullIfEmpty(string s) => string.IsNullOrWhiteSpace(s) ? null : s;

    private static string? FormatTime(string s)
    {
        if (!TimeSpan.TryParse(s, out var t)) return null;
        return DateTime.Today.Add(t).ToString("hh:mm tt");
    }
}
