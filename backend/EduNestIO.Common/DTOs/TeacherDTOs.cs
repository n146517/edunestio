namespace EduNestIO.Common.DTOs;

public class TeacherSubjectVO
{
    public long SubjectId { get; set; }
    public long? ClassId { get; set; }
}

public class TeacherVO
{
    public long? TeacherId { get; set; }
    /// <summary>The staff post (Teacher, Accountant, Guard, ...). Decides access, leave quota and work week.</summary>
    public long? PositionId { get; set; }
    /// <summary>On create: also give the staff member the post's default salary.</summary>
    public bool ApplyDefaultSalary { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string? LastName { get; set; }
    public string? Gender { get; set; }
    public DateTime? DateOfBirth { get; set; }
    public string Phone { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? Qualification { get; set; }
    public string? Specialization { get; set; }
    public decimal? ExperienceYears { get; set; }
    public string? Designation { get; set; }
    public DateTime? JoiningDate { get; set; }
    public string? Address { get; set; }
    public string? EmergencyContact { get; set; }
    public long? ClassTeacherClassId { get; set; }
    public long? ClassTeacherSectionId { get; set; }
    public List<TeacherSubjectVO>? Subjects { get; set; }
    /// <summary>Create a login for this teacher (requires Username + Password).</summary>
    public bool CreateLogin { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
}

public class TeacherStatusVO
{
    public long TeacherId { get; set; }
    public string Status { get; set; } = "Active";
    public string? Reason { get; set; }
}

public class TeacherPasswordVO
{
    public long TeacherId { get; set; }
    public string Password { get; set; } = string.Empty;
}

/// <summary>A post defined by the school (e.g. Accountant, HR, Guard) with its access and policies.</summary>
public class PositionVO
{
    public long? PositionId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = "Support";   // Teaching|Administrative|Support
    public bool IsTeaching { get; set; }
    public string RoleName { get; set; } = "Staff";     // access level (system role)
    public string? Description { get; set; }
    public int WorkDaysPerWeek { get; set; } = 6;       // 5 or 6
    public string? ShiftStart { get; set; }             // HH:mm
    public int GraceMinutes { get; set; } = 15;
    public bool SelfAttendance { get; set; } = true;
    public int? CasualLeave { get; set; }               // null = unlimited
    public int? SickLeave { get; set; }
    public int? EarnedLeave { get; set; }
    public decimal? Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Transport { get; set; }
    public decimal OtherAllowance { get; set; }
    public decimal Pf { get; set; }
    public decimal Tax { get; set; }
    public decimal OtherDeduction { get; set; }
    public bool IsActive { get; set; } = true;
}

public class PositionApplySalaryVO
{
    public long PositionId { get; set; }
    public DateTime? EffectiveFrom { get; set; }
}