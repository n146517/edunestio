namespace EduNestIO.Common.DTOs;

/// <summary>Opening salary typed in the onboarding wizard (replaces the post's default salary).</summary>
public class OnboardSalaryVO
{
    public decimal Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Transport { get; set; }
    public decimal OtherAllowance { get; set; }
    public decimal Pf { get; set; }
    public decimal Tax { get; set; }
    public decimal OtherDeduction { get; set; }
    public string? Note { get; set; }
}

/// <summary>A joining document already handed over (or waived) while hiring.</summary>
public class OnboardDocumentVO
{
    public string Key { get; set; } = string.Empty;
    /// <summary>Received or Waived. Anything else stays pending.</summary>
    public string Status { get; set; } = "Pending";
}

/// <summary>
/// Hire a new staff member in one step: profile, post, optional login, optional custom salary, extra access
/// and the joining documents already received. Reuses the staff profile fields.
/// </summary>
public class OnboardStaffVO : TeacherVO
{
    /// <summary>Custom salary. When null, the post's default salary is used if ApplyDefaultSalary is set.</summary>
    public OnboardSalaryVO? Salary { get; set; }
    /// <summary>Extra access: ids of this school's custom roles. Needs the access.manage permission.</summary>
    public List<int>? ExtraRoleIds { get; set; }
    public List<OnboardDocumentVO>? Documents { get; set; }
}

public class OnboardingItemVO
{
    public string Status { get; set; } = "Received";
    public string? Note { get; set; }
}

public class OnboardingItemAddVO
{
    public string Label { get; set; } = string.Empty;
    public bool Required { get; set; }
}

public class OnboardingCompleteVO
{
    /// <summary>Finish even though required documents are still pending.</summary>
    public bool Force { get; set; }
}