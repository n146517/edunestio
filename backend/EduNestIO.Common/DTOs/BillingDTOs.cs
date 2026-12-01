namespace EduNestIO.Common.DTOs;

/// <summary>Create or update a subscription plan (owner).</summary>
public class PlanVO
{
    public int? PlanId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    /// <summary>Monthly | Yearly.</summary>
    public string BillingCycle { get; set; } = "Monthly";
    /// <summary>Fixed price per cycle (0 for pure per-student plans).</summary>
    public decimal BasePrice { get; set; }
    /// <summary>Price per active student per cycle (0 for flat plans).</summary>
    public decimal PerStudentPrice { get; set; }
    public string? CurrencyCode { get; set; }
    public int TrialDays { get; set; }
    public int GraceDays { get; set; } = 7;
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
}

/// <summary>Assign or change a school's subscription. Omitted (null) values keep the current value or the plan default.</summary>
public class SubscriptionVO
{
    public int? PlanId { get; set; }
    public string? BillingCycle { get; set; }
    public decimal? BasePrice { get; set; }
    public decimal? PerStudentPrice { get; set; }
    public decimal? DiscountPercent { get; set; }
    public int? GraceDays { get; set; }
    public bool? AutoRestrict { get; set; }
    public int? TrialDays { get; set; }
    public DateTime? StartDate { get; set; }
    public string? ContactName { get; set; }
    public string? ContactPhone { get; set; }
    public string? ContactEmail { get; set; }
    public string? Notes { get; set; }
}

/// <summary>Onboard a new school with its first admin login and subscription (owner).</summary>
public class SchoolCreateVO : SubscriptionVO
{
    public string Name { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string? SchoolPhone { get; set; }
    public string? SchoolEmail { get; set; }
    public string? SchoolAddress { get; set; }
    public string? CurrencyCode { get; set; }
    public string AdminUsername { get; set; } = string.Empty;
    public string? AdminFullName { get; set; }
    public string? AdminEmail { get; set; }
    public string AdminPassword { get; set; } = string.Empty;
}

public class ExtendVO
{
    public int Days { get; set; }
    public string? Reason { get; set; }
}

public class SubscriptionActionVO
{
    /// <summary>cancel | resume</summary>
    public string Action { get; set; } = string.Empty;
}

public class AccessVO
{
    public bool Enabled { get; set; }
    public string? Reason { get; set; }
}

public class UserActiveVO
{
    public bool Active { get; set; }
}

public class ResetPasswordVO
{
    public string Password { get; set; } = string.Empty;
}

/// <summary>Owner records an offline payment against an invoice.</summary>
public class SubPaymentVO
{
    public long InvoiceId { get; set; }
    /// <summary>Omitted = the full outstanding balance.</summary>
    public decimal? Amount { get; set; }
    /// <summary>Cash | BankTransfer | UPI | Cheque | Other</summary>
    public string Method { get; set; } = "Cash";
    public string? Reference { get; set; }
    public DateTime? PaidOn { get; set; }
    public string? Note { get; set; }
}

public class CancelInvoiceVO
{
    public string? Reason { get; set; }
}

public class BillingContactVO
{
    public string? ContactName { get; set; }
    public string? ContactPhone { get; set; }
    public string? ContactEmail { get; set; }
}

public class MessageMarkVO
{
    public string Status { get; set; } = "Sent";
}
