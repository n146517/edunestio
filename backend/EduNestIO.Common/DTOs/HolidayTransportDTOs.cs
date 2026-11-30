namespace EduNestIO.Common.DTOs;

public class HolidayVO
{
    public long? HolidayId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime? EndDate { get; set; }
    public string HolidayType { get; set; } = "School";  // Public|School|Vacation|Emergency
    public string AppliesTo { get; set; } = "All";        // All|Students|Staff
    /// <summary>Tell everyone now: in-app notification + WhatsApp to guardians and staff.</summary>
    public bool Notify { get; set; }
}

public class TransportStopVO
{
    public long? StopId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? PickupTime { get; set; }
    public decimal MonthlyFare { get; set; }
}

public class TransportRouteVO
{
    public long? RouteId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? StartPoint { get; set; }
    public string? EndPoint { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
    public List<TransportStopVO> Stops { get; set; } = new();
}

public class VehicleVO
{
    public long? VehicleId { get; set; }
    public string RegNumber { get; set; } = string.Empty;
    public string VehicleType { get; set; } = "Bus";
    public int Capacity { get; set; }
    public string? DriverName { get; set; }
    public string? DriverPhone { get; set; }
    public string? AttendantName { get; set; }
    public long? RouteId { get; set; }
    public bool IsActive { get; set; } = true;
}

public class TransportAssignVO
{
    public long StudentId { get; set; }
    public long RouteId { get; set; }
    public long StopId { get; set; }
    public DateTime? StartDate { get; set; }
}

public class TransportChangeVO
{
    public long StId { get; set; }
    public long RouteId { get; set; }
    public long StopId { get; set; }
}

public class TransportStopStudentVO
{
    public long StId { get; set; }
    public DateTime? EndDate { get; set; }
    public string? Reason { get; set; }
}

public class TransportGenerateVO
{
    public int Year { get; set; }
    public int Month { get; set; }
    public DateTime? DueDate { get; set; }
}

/// <summary>Send report cards of an exam to guardians on WhatsApp (PDF / link).</summary>
public class SendReportCardsVO
{
    public long? SectionId { get; set; }
    public List<long>? StudentIds { get; set; }
}