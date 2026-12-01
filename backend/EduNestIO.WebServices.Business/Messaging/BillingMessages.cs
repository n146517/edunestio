using System.Text;
namespace EduNestIO.WebServices.Business.Messaging;

/// <summary>WhatsApp texts sent to a school's billing contact about its platform subscription.</summary>
public static class BillingMessages
{
    private static string Greeting(string? name) => string.IsNullOrWhiteSpace(name) ? "Dear School Admin," : $"Dear {name},";

    public sealed record Inv(string School, string? Contact, string InvoiceNumber, string Plan, string Cycle, DateTime PeriodStart, DateTime PeriodEnd,
        DateTime DueDate, int Students, decimal Total, decimal Balance, string? Currency, string PayUrl);

    private static void Details(StringBuilder sb, Inv i)
    {
        sb.AppendLine($"Invoice: *{i.InvoiceNumber}*");
        sb.AppendLine($"Plan: {i.Plan} ({i.Cycle})");
        sb.AppendLine($"Period: {i.PeriodStart:dd MMM yyyy} to {i.PeriodEnd:dd MMM yyyy}");
        if (i.Students > 0) sb.AppendLine($"Active students billed: {i.Students}");
        sb.AppendLine($"Amount due: *{MessageTemplates.Money(i.Balance, i.Currency)}*");
        sb.AppendLine($"Due date: {i.DueDate:dd MMM yyyy}");
        sb.AppendLine();
        sb.AppendLine("Pay securely online (UPI / card / net banking) and get your receipt instantly:");
        sb.Append(i.PayUrl);
    }

    public static string InvoiceIssued(Inv i)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(i.Contact));
        sb.AppendLine($"*New subscription invoice* for {i.School}.");
        Details(sb, i);
        return sb.ToString();
    }

    public static string Expiring(Inv i, int daysLeft)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(i.Contact));
        sb.AppendLine($"*Subscription expiring {(daysLeft <= 0 ? "today" : $"in {daysLeft} day(s)")}* for {i.School}.");
        Details(sb, i);
        return sb.ToString();
    }

    public static string Overdue(Inv i, int daysOverdue, DateTime graceEnd, bool expired)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(i.Contact));
        sb.AppendLine(expired
            ? $"*Subscription expired* for {i.School}. Access is restricted until the invoice is paid."
            : $"*Payment overdue by {daysOverdue} day(s)* for {i.School}. Your free grace period ends on {graceEnd:dd MMM yyyy}.");
        Details(sb, i);
        return sb.ToString();
    }

    public static string Receipt(string school, string? contact, string receipt, decimal amount, string method, DateTime paidOn, string invoice,
        decimal balance, string? currency, string receiptUrl)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Greeting(contact));
        sb.AppendLine($"*Subscription payment received* ✅ — {school}");
        sb.AppendLine($"Receipt no: {receipt}");
        sb.AppendLine($"Invoice: {invoice}");
        sb.AppendLine($"Amount paid: *{MessageTemplates.Money(amount, currency)}* ({method})");
        sb.AppendLine($"Date: {paidOn:dd MMM yyyy, hh:mm tt}");
        sb.AppendLine(balance > 0 ? $"Balance remaining: {MessageTemplates.Money(balance, currency)}" : "No dues pending. Thank you!");
        sb.AppendLine();
        sb.AppendLine("Download receipt (PDF):");
        sb.Append(receiptUrl);
        return sb.ToString();
    }
}
