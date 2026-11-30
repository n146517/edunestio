using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Transport: routes + stops, vehicles, students on transport and monthly fee billing.</summary>
public class TransportBL
{
    private static T With<T>(Func<TransportDA, T> f) { TransportDA? d = null; try { d = (TransportDA)GetDBObject(DAType.Transport)!; return f(d); } finally { ReleaseDBObject(d); } }
    private static DbResult Bad(string m) => new() { result_code = 3, message = m };

    public DbResult RouteSave(int t, TransportRouteVO vo)
    {
        foreach (var s in vo.Stops) if (s.PickupTime is { Length: > 0 } && !TimeSpan.TryParse(s.PickupTime, out _)) return Bad("Invalid pickup time.");
        return With(d => d.RouteSave(t, vo));
    }
    public DbResult RouteList(int t) => With(d => d.RouteList(t));
    public DbResult RouteDelete(int t, long id) => With(d => d.RouteDelete(t, id));
    public DbResult VehicleSave(int t, VehicleVO vo) => With(d => d.VehicleSave(t, vo));
    public DbResult VehicleList(int t) => With(d => d.VehicleList(t));
    public DbResult VehicleDelete(int t, long id) => With(d => d.VehicleDelete(t, id));
    public DbResult Assign(int t, long actor, TransportAssignVO vo) => With(d => d.StudentAssign(t, new { vo.StudentId, vo.RouteId, vo.StopId, StartDate = vo.StartDate?.ToString("yyyy-MM-dd"), ActorUserId = actor }));
    public DbResult Change(int t, TransportChangeVO vo) => With(d => d.StudentChange(t, vo));
    public DbResult Stop(int t, TransportStopStudentVO vo) => With(d => d.StudentStop(t, new { vo.StId, EndDate = vo.EndDate?.ToString("yyyy-MM-dd"), vo.Reason }));
    public DbResult Students(int t, long? routeId, string? search, string? status) => With(d => d.StudentList(t, routeId, search, status));
    public DbResult Mine(int t, long studentId) => With(d => d.StudentMine(t, studentId));
    public DbResult Candidates(int t, string? search) => With(d => d.Candidates(t, search));
    public DbResult GenerateFees(int t, long actor, TransportGenerateVO vo) => With(d => d.GenerateFees(t, new { vo.Year, vo.Month, DueDate = vo.DueDate?.ToString("yyyy-MM-dd"), ActorUserId = actor }));
}