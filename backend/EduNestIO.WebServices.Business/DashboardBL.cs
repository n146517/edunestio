using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Role-aware dashboard analytics.</summary>
public class DashboardBL
{
    private static T With<T>(Func<DashboardDA, T> f) { DashboardDA? d = null; try { d = (DashboardDA)GetDBObject(DAType.Dashboard)!; return f(d); } finally { ReleaseDBObject(d); } }

    public DbResult Admin(int t, bool fees, bool admissions, bool leave, bool messages)
        => With(d => d.Admin(t, new { include_fees = fees, include_admissions = admissions, include_leave = leave, include_messages = messages }));

    public DbResult Teacher(int t, long userId) => With(d => d.Teacher(t, userId));
}
