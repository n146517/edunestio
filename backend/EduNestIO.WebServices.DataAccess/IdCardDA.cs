using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;
namespace EduNestIO.WebServices.DataAccess;
/// <summary>Data access for student and staff ID cards (module 44).</summary>
public class IdCardDA : DBBase
{
    public IdCardDA(string connectionString = "") : base(connectionString) { }
    private DbResult Run(string fn, int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, fn, t, p);
    public DbResult Options(int t) => Run("academics.fn_idcard_options", t, new { });
    public DbResult Students(int t, object p) => Run("academics.fn_idcard_students", t, p);
    public DbResult Staff(int t, object p) => Run("academics.fn_idcard_staff", t, p);
    public DbResult SetPhoto(int t, string kind, long id, string? photoUrl) => Run("academics.fn_idcard_set_photo", t, new { kind, id, photo_url = photoUrl });
}
