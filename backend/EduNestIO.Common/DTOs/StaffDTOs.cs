namespace EduNestIO.Common.DTOs;

/// <summary>Teacher marks their own attendance for today.</summary>
public class StaffSelfAttendanceVO
{
    public string Status { get; set; } = "Present"; // Present|Absent|Late|HalfDay
    public string? CheckIn { get; set; }            // HH:mm
    public string? Remark { get; set; }
}

public class StaffAttendanceEntryVO
{
    public long TeacherId { get; set; }
    public string? Status { get; set; }
    public string? CheckIn { get; set; }
    public string? Remark { get; set; }
}

/// <summary>Admin edits the attendance sheet of a date.</summary>
public class StaffAttendanceAdminVO
{
    public DateTime Date { get; set; }
    public List<StaffAttendanceEntryVO> Entries { get; set; } = new();
}

public class StaffLeaveApplyVO
{
    public DateTime FromDate { get; set; }
    public DateTime ToDate { get; set; }
    public string LeaveType { get; set; } = "Casual"; // Casual|Sick|Earned|Unpaid|Other
    public string Reason { get; set; } = string.Empty;
}

public class StaffLeaveDecisionVO
{
    public long LeaveId { get; set; }
    public string Decision { get; set; } = "Approved"; // Approved|Rejected
    public string? Note { get; set; }
}

public class SalaryVO
{
    public long TeacherId { get; set; }
    public DateTime? EffectiveFrom { get; set; }
    public decimal Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Transport { get; set; }
    public decimal OtherAllowance { get; set; }
    public decimal Pf { get; set; }
    public decimal Tax { get; set; }
    public decimal OtherDeduction { get; set; }
    public string? Note { get; set; }
}

public class PayrollGenerateVO
{
    public int Year { get; set; }
    public int Month { get; set; }
    public long? TeacherId { get; set; }
}

public class PayrollAdjustVO
{
    public long PayslipId { get; set; }
    public decimal Bonus { get; set; }
    public decimal Adjustment { get; set; }
    public string? Note { get; set; }
}

public class PayrollPayVO
{
    public List<long> PayslipIds { get; set; } = new();
    public DateTime? PaidOn { get; set; }
    public string? Mode { get; set; }
    public string? Reference { get; set; }
}