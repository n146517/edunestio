using System.Globalization;
using System.Text;

namespace EduNestIO.WebServices.Business.Messaging;

/// <summary>Plain-text WhatsApp message bodies (WhatsApp *bold* formatting).</summary>
public static class MessageTemplates
{
    public static string Money(decimal amount, string? currency)
    {
        var symbol = (currency ?? "").ToUpperInvariant() switch { "INR" => "₹", "USD" => "$", "GBP" => "£", "EUR" => "€", "" => "", var c => c + " " };
        return symbol + amount.ToString("#,##0.00", CultureInfo.InvariantCulture);
    }

    private static string Greeting(string? guardian) => string.IsNullOrWhiteSpace(guardian) ? "Dear Parent/Guardian," : $"Dear {guardian},";

    private static string ClassLabel(string? cls, string? section) =>
        string.IsNullOrWhiteSpace(cls) ? "" : $" ({cls}{(string.IsNullOrWhiteSpace(section) ? "" : "-" + section)})";

    public sealed record FeeLine(string Head, decimal Balance, DateTime? DueDate);

    public static string FeeReminder(string school, string? guardian, string student, string? cls, string? section,
        IEnumerable<FeeLine> lines, decimal total, string? currency, string payUrl)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*Fee reminder* from {school}.");
        sb.AppendLine($"Student: *{student}*{ClassLabel(cls, section)}");
        sb.AppendLine();
        foreach (var l in lines)
            sb.AppendLine($"• {l.Head}: {Money(l.Balance, currency)}" + (l.DueDate is { } d ? $" (due {d:dd MMM yyyy})" : ""));
        sb.AppendLine();
        sb.AppendLine($"*Total due: {Money(total, currency)}*");
        sb.AppendLine();
        sb.AppendLine("Pay securely online (UPI / card / net banking):");
        sb.Append(payUrl);
        return sb.ToString();
    }

    public static string PaymentReceipt(string school, string? guardian, string student, string receipt, decimal amount,
        string mode, DateTime paidAt, decimal balance, string? currency, string? payUrl)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*Payment received* ✅ — {school}");
        sb.AppendLine($"Student: *{student}*");
        sb.AppendLine($"Receipt no: {receipt}");
        sb.AppendLine($"Amount paid: *{Money(amount, currency)}* ({mode})");
        sb.AppendLine($"Date: {paidAt:dd MMM yyyy, hh:mm tt}");
        sb.Append(balance > 0 ? $"Balance remaining: {Money(balance, currency)}" : "No dues pending. Thank you!");
        if (balance > 0 && !string.IsNullOrEmpty(payUrl)) { sb.AppendLine(); sb.Append($"Pay the balance: {payUrl}"); }
        return sb.ToString();
    }

    public static string Absent(string school, string? guardian, string student, string? cls, string? section, DateTime date,
        long? monthAbsent, long? monthMarked)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*{student}*{ClassLabel(cls, section)} was marked *ABSENT* on {date:dddd, dd MMM yyyy}.");
        if (monthAbsent is > 0 && monthMarked is > 0)
            sb.AppendLine($"Absent days this month: {monthAbsent} of {monthMarked}.");
        sb.AppendLine("If this is unexpected, please contact the school.");
        sb.Append($"— {school}");
        return sb.ToString();
    }

    public static string AssignmentMarks(string school, string? guardian, string student, string title, string? subject,
        decimal? marks, decimal? maxMarks, string? feedback)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*Assignment result* — {school}");
        sb.AppendLine($"Student: *{student}*");
        sb.AppendLine($"Assignment: {title}" + (string.IsNullOrWhiteSpace(subject) ? "" : $" ({subject})"));
        if (marks is not null)
        {
            var m = marks.Value.ToString("0.##", CultureInfo.InvariantCulture);
            var mx = maxMarks?.ToString("0.##", CultureInfo.InvariantCulture);
            sb.Append($"Marks: *{m}{(mx is null ? "" : " / " + mx)}*");
            if (maxMarks is > 0) sb.Append($" ({Math.Round(marks.Value / maxMarks.Value * 100, 1).ToString("0.#", CultureInfo.InvariantCulture)}%)");
            sb.AppendLine();
        }
        else sb.AppendLine("Reviewed by the teacher.");
        if (!string.IsNullOrWhiteSpace(feedback)) sb.Append($"Teacher's remark: {feedback}");
        return sb.ToString().TrimEnd();
    }

    public static string Activity(string school, string? guardian, string title, string type, DateTime start, DateTime? end,
        string? time, string? venue, string? description, string? audience)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*{type}: {title}* — {school}");
        var when = end is { } e && e.Date != start.Date ? $"{start:dd MMM} to {e:dd MMM yyyy}" : $"{start:dddd, dd MMM yyyy}";
        sb.AppendLine($"When: {when}{(string.IsNullOrWhiteSpace(time) ? "" : ", " + time)}");
        if (!string.IsNullOrWhiteSpace(venue)) sb.AppendLine($"Where: {venue}");
        if (!string.IsNullOrWhiteSpace(audience)) sb.AppendLine($"For: {audience}");
        if (!string.IsNullOrWhiteSpace(description)) { sb.AppendLine(); sb.Append(description); }
        return sb.ToString().TrimEnd();
    }

    public static string Announcement(string school, string? guardian, string message)
        => $"{Greeting(guardian)}\n{message.Trim()}\n— {school}";

    public static string Holiday(string school, string? greetName, string title, string type, DateTime start, DateTime end, string? description, DateTime? reopen, bool cancelled, string audience)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(greetName));
        if (cancelled)
        {
            sb.AppendLine($"*Holiday cancelled* — {school}");
            sb.AppendLine($"The holiday \"{title}\" on {start:dddd, dd MMM yyyy} is cancelled. {(audience == "Staff" ? "Normal work" : "Normal classes")} will continue.");
            return sb.ToString().TrimEnd();
        }
        sb.AppendLine(type == "Emergency" ? $"🚨 *EMERGENCY HOLIDAY* — {school}" : $"*Holiday notice* — {school}");
        sb.AppendLine($"*{title}*");
        sb.AppendLine(end.Date == start.Date ? $"Date: {start:dddd, dd MMM yyyy}" : $"From {start:ddd, dd MMM} to {end:ddd, dd MMM yyyy} ({(end.Date - start.Date).Days + 1} days)");
        if (!string.IsNullOrWhiteSpace(description)) sb.AppendLine(description);
        if (reopen is { } r) sb.Append($"{(audience == "Staff" ? "Work" : "School")} resumes on {r:dddd, dd MMM yyyy}.");
        return sb.ToString().TrimEnd();
    }

    public static string Salary(string school, string name, string month, decimal net, string? currency, DateTime? paidOn, string? mode, string url)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Dear {name},");
        sb.AppendLine($"*Salary paid* ✅ — {school}");
        sb.AppendLine($"Month: {month}");
        sb.AppendLine($"Net salary: *{Money(net, currency)}*" + (string.IsNullOrWhiteSpace(mode) ? "" : $" ({mode})"));
        if (paidOn is { } p) sb.AppendLine($"Paid on: {p:dd MMM yyyy}");
        sb.Append($"Salary slip (PDF): {url}");
        return sb.ToString();
    }

    public static string ReportCard(string school, string? guardian, string student, string exam, decimal obtained, decimal max, decimal percentage, string? grade, string result, string url)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(guardian));
        sb.AppendLine($"*Report card* — {school}");
        sb.AppendLine($"Student: *{student}*");
        sb.AppendLine($"Exam: {exam}");
        sb.AppendLine($"Marks: *{obtained.ToString("0.##", CultureInfo.InvariantCulture)} / {max.ToString("0.##", CultureInfo.InvariantCulture)}* ({percentage.ToString("0.#", CultureInfo.InvariantCulture)}%)" + (string.IsNullOrWhiteSpace(grade) ? "" : $" · Grade {grade}"));
        sb.AppendLine($"Result: *{result}*");
        sb.Append($"Full report card (PDF): {url}");
        return sb.ToString();
    }
}