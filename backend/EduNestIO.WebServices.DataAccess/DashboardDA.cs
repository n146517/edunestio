using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for dashboard analytics.</summary>
public class DashboardDA : DBBase
{
    public DashboardDA(string connectionString = "") : base(connectionString) { }

    public DbResult Admin(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_dashboard_admin", t, p);
    public DbResult Teacher(int t, long userId) => DAHelper.ExecuteTenantJson(DbMaster, "core.fn_dashboard_teacher", t, new { user_id = userId });
}
