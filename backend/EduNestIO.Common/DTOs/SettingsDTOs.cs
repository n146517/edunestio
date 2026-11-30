namespace EduNestIO.Common.DTOs;

/// <summary>Writable school settings (admin). Null = leave unchanged; empty string clears a text field.</summary>
public class SettingsVO
{
    /// <summary>'Daily' = one attendance per student per day; 'Subject' = per subject.</summary>
    public string? AttendanceMode { get; set; }
    public string? SchoolAddress { get; set; }
    public string? SchoolPhone { get; set; }
    public string? SchoolEmail { get; set; }
    /// <summary>Line printed at the bottom of every PDF (receipt, salary slip, report card).</summary>
    public string? DocumentFooter { get; set; }
    /// <summary>classic | modern | compact | elegant | minimal</summary>
    public string? ReceiptFormat { get; set; }
    public string? PayslipFormat { get; set; }
    public string? ReportcardFormat { get; set; }
}