using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business.Messaging;
using Newtonsoft.Json.Linq;

namespace EduNestIO.WebServices.Business;

/// <summary>WhatsApp: holidays (guardians + staff), receipt resend, salary slips, report cards.</summary>
public partial class NotificationBL
{
    private static string? Nz(string s) => string.IsNullOrWhiteSpace(s) ? null : s;

    // ---- receipt resend (manual) ----------------------------------------------------
    public SendSummary SendReceipt(int tenant, long actor, long paymentId)
    {
        var summary = new SendSummary();
        var p = WithFee(d => d.PaymentGet(tenant, paymentId));
        if (p.result_code != 0 || p.data is null) { Tally(summary, Outcome.Failed); return summary; }
        var sid = p.data["student_id"]!.Value<long>();
        var st = Students(tenant, new { student_ids = new[] { sid } }).FirstOrDefault();
        if (st is null) { Tally(summary, Outcome.Skipped); return summary; }
        var balance = Dec(p.data["balance"]);
        var token = balance > 0 ? IssuePayLink(tenant, sid) : null;
        var docs = new DocumentBL();
        var body = MessageTemplates.PaymentReceipt(S(p.data["school_name"]), S(st["guardian_name"]), S(p.data["student_name"]), S(p.data["receipt_number"]), Dec(p.data["amount"]),
            S(p.data["mode"]), p.data["paid_at"]!.Value<DateTime>(), balance, S(p.data["currency_code"]), token is null ? null : PayUrl(token));
        body += "\nDownload receipt (PDF): " + docs.Link(tenant, "Receipt", paymentId, null);
        Tally(summary, Deliver(tenant, actor, "Payment", sid, Nz(S(st["guardian_name"])), S(st["phone"]), body.Replace("\r\n", "\n"),
            $"receipt-resend:{paymentId}:{DateTime.UtcNow:yyyyMMddHHmmssfff}", () => docs.ReceiptPdf(tenant, paymentId) is { } f ? (f.Bytes, f.FileName) : null));
        return summary;
    }

    // ---- salary slips to staff ------------------------------------------------------
    public void NotifyPayslipsAsync(int tenant, long actor, IEnumerable<long> payslipIds) => Background(nameof(NotifyPayslipsAsync), () =>
    {
        var docs = new DocumentBL();
        foreach (var id in payslipIds.Distinct())
        {
            var slip = new StaffBL().Payslip(tenant, id, null);
            if (slip.result_code != 0 || slip.data is not JObject d || S(d["status"]) != "Paid") continue;
            var staff = WithComm(c => c.NotifyStaff(tenant, new { teacher_ids = new[] { d["teacher_id"]!.Value<long>() } })).data?["items"]?.FirstOrDefault();
            if (staff is null) continue;
            var month = new DateTime(d["year"]!.Value<int>(), d["month"]!.Value<int>(), 1).ToString("MMMM yyyy");
            var body = MessageTemplates.Salary(S(d["school_name"]), S(d["teacher_name"]), month, Dec(d["net"]), S(d["currency_code"]),
                d["paid_on"] is { Type: not JTokenType.Null } po ? po.Value<DateTime>() : null, Nz(S(d["pay_mode"])), docs.Link(tenant, "Payslip", id, null));
            Deliver(tenant, actor, "Salary", null, Nz(S(d["teacher_name"])), S(staff["phone"]), body.Replace("\r\n", "\n"), $"payslip:{id}",
                () => docs.PayslipPdf(tenant, id) is { } f ? (f.Bytes, f.FileName) : null);
        }
    });

    // ---- holidays -------------------------------------------------------------------
    /// <summary>Tells guardians (students/all) and staff (staff/all) about a holiday or its cancellation.</summary>
    public SendSummary BroadcastHoliday(int tenant, long actor, JObject h, bool cancelled)
    {
        var summary = new SendSummary();
        var audience = S(h["applies_to"]);
        var hid = h["holiday_id"]!.Value<long>();
        var start = h["start_date"]!.Value<DateTime>(); var end = h["end_date"]!.Value<DateTime>();
        var reopen = end.AddDays(1); if (reopen.DayOfWeek == DayOfWeek.Sunday) reopen = reopen.AddDays(1);
        var stamp = DateTime.UtcNow.ToString("yyyyMMddHHmmssfff");
        var title = S(h["title"]); var type = S(h["holiday_type"]); var desc = Nz(S(h["description"]));

        if (audience is "All" or "Students")
            foreach (var st in Students(tenant, new { }))
            {
                var sid = st["student_id"]!.Value<long>();
                var body = MessageTemplates.Holiday(S(st["school_name"]), S(st["guardian_name"]), title, type, start, end, desc, reopen, cancelled, "Students");
                Tally(summary, Deliver(tenant, actor, "Holiday", sid, Nz(S(st["guardian_name"])), S(st["phone"]), body.Replace("\r\n", "\n"), $"holiday:{hid}:{stamp}:s{sid}"));
            }
        if (audience is "All" or "Staff")
            foreach (var m in WithComm(c => c.NotifyStaff(tenant, new { })).data?["items"] as JArray ?? new JArray())
            {
                var body = MessageTemplates.Holiday(S(m["school_name"]), S(m["name"]), title, type, start, end, desc, reopen, cancelled, "Staff");
                Tally(summary, Deliver(tenant, actor, "Holiday", null, Nz(S(m["name"])), S(m["phone"]), body.Replace("\r\n", "\n"), $"holiday:{hid}:{stamp}:t{m["teacher_id"]}"));
            }
        if (!cancelled) WithComm(c => c.HolidayMarkNotified(tenant, hid, summary.Total - summary.Skipped));
        return summary;
    }

    // ---- report cards ---------------------------------------------------------------
    /// <summary>Sends published report cards (PDF or download link) to the guardians of a class/section.</summary>
    public (DbResult Result, SendSummary? Summary) SendReportCards(int tenant, long actor, long examId, long classId, SendReportCardsVO vo)
    {
        var list = new ExamBL().ReportCardClassList(tenant, examId, classId, vo.SectionId);
        if (list.result_code != 0 || list.data is null) return (list, null);
        if (list.data["is_published"]?.Value<bool>() != true)
            return (new DbResult { result_code = 3, message = "Publish the exam results first. Guardians only receive published report cards." }, null);
        var ids = (list.data["items"] as JArray ?? new JArray()).Select(i => i["student_id"]!.Value<long>()).ToList();
        if (vo.StudentIds is { Count: > 0 }) ids = ids.Where(vo.StudentIds.Contains).ToList();
        var summary = new SendSummary();
        if (ids.Count == 0) return (list, summary);
        var docs = new DocumentBL();
        var people = Students(tenant, new { student_ids = ids });
        var stamp = DateTime.UtcNow.ToString("yyyyMMddHHmm");
        foreach (var st in people)
        {
            var sid = st["student_id"]!.Value<long>();
            var rc = new ExamBL().ReportCard(tenant, examId, sid, true);
            if (rc.result_code != 0 || rc.data is not JObject d) { Tally(summary, Outcome.Skipped); continue; }
            var body = MessageTemplates.ReportCard(S(st["school_name"]), S(st["guardian_name"]), S(st["student_name"]), S(d["exam"]?["exam_name"]), Dec(d["obtained"]), Dec(d["max_total"]),
                Dec(d["percentage"]), Nz(S(d["grade"])), S(d["result"]), docs.Link(tenant, "ReportCard", examId, sid));
            Tally(summary, Deliver(tenant, actor, "ReportCard", sid, Nz(S(st["guardian_name"])), S(st["phone"]), body.Replace("\r\n", "\n"), $"reportcard:{examId}:{sid}:{stamp}",
                () => docs.ReportCardPdf(tenant, examId, sid, true) is { } f ? (f.Bytes, f.FileName) : null));
        }
        return (list, summary);
    }
}