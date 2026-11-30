using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for Transport (routes, stops, vehicles, students on transport, monthly fees).</summary>
public class TransportDA : DBBase
{
    public TransportDA(string connectionString = "") : base(connectionString) { }
    private DbResult Run(string fn, int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, fn, t, p);

    public DbResult RouteSave(int t, object p) => Run("transport.fn_route_save", t, p);
    public DbResult RouteList(int t) => Run("transport.fn_route_list", t, new { });
    public DbResult RouteDelete(int t, long id) => Run("transport.fn_route_delete", t, new { route_id = id });
    public DbResult VehicleSave(int t, object p) => Run("transport.fn_vehicle_save", t, p);
    public DbResult VehicleList(int t) => Run("transport.fn_vehicle_list", t, new { });
    public DbResult VehicleDelete(int t, long id) => Run("transport.fn_vehicle_delete", t, new { vehicle_id = id });
    public DbResult StudentAssign(int t, object p) => Run("transport.fn_student_assign", t, p);
    public DbResult StudentChange(int t, object p) => Run("transport.fn_student_change", t, p);
    public DbResult StudentStop(int t, object p) => Run("transport.fn_student_stop", t, p);
    public DbResult StudentList(int t, long? routeId, string? search, string? status) => Run("transport.fn_student_list", t, new { route_id = routeId, search, status });
    public DbResult StudentMine(int t, long studentId) => Run("transport.fn_student_mine", t, new { student_id = studentId });
    public DbResult Candidates(int t, string? search) => Run("transport.fn_student_candidates", t, new { search });
    public DbResult GenerateFees(int t, object p) => Run("transport.fn_generate_fees", t, p);
}