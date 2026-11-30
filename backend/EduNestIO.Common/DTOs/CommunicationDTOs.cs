namespace EduNestIO.Common.DTOs;

public class ActivityVO
{
    public long? ActivityId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string ActivityType { get; set; } = "Event";
    public DateTime StartDate { get; set; }
    public DateTime? EndDate { get; set; }
    public string? StartTime { get; set; }
    public string? Venue { get; set; }
    public long? ClassId { get; set; }
}

public class ActivityNotifyVO
{
    public long ActivityId { get; set; }
    /// <summary>Send again even if guardians were already notified.</summary>
    public bool Resend { get; set; }
}

/// <summary>A custom announcement to the guardians of a class (or the whole school).</summary>
public class AnnouncementVO
{
    public long? ClassId { get; set; }
    public long? SectionId { get; set; }
    public string Message { get; set; } = string.Empty;
}

public class OutboxMarkVO
{
    public string Status { get; set; } = "Sent";
}
