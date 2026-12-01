using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;
namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for staff onboarding (hire, joining checklist, username check).</summary>
public class OnboardingDA : DBBase
{
    public OnboardingDA(string connectionString = "") : base(connectionString) { }
    private DbResult Run(string fn, int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, fn, t, p);

    public DbResult Onboard(int t, object p) => Run("academics.fn_staff_onboard", t, p);
    public DbResult List(int t, string? status, string? search) => Run("academics.fn_staff_onboarding_list", t, new { status, search });
    public DbResult Get(int t, long teacherId) => Run("academics.fn_staff_onboarding_get", t, new { teacher_id = teacherId });
    public DbResult ItemSet(int t, object p) => Run("academics.fn_staff_onboarding_item_set", t, p);
    public DbResult ItemAdd(int t, object p) => Run("academics.fn_staff_onboarding_item_add", t, p);
    public DbResult Complete(int t, object p) => Run("academics.fn_staff_onboarding_complete", t, p);
    public DbResult UsernameAvailable(int t, string username) => Run("core.fn_username_available", t, new { username });
}