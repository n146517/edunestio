using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;
namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for the school's access control: custom roles and logins.</summary>
public class AccessDA : DBBase
{
    public AccessDA(string connectionString = "") : base(connectionString) { }
    private DbResult Run(string fn, int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "core." + fn, t, p);

    public DbResult Catalog(int t, long actor) => Run("fn_access_catalog", t, new { actor_user_id = actor });
    public DbResult RoleList(int t) => Run("fn_access_role_list", t, new { });
    public DbResult RoleSave(int t, object p) => Run("fn_access_role_save", t, p);
    public DbResult RoleDelete(int t, object p) => Run("fn_access_role_delete", t, p);
    public DbResult UserList(int t, string? search) => Run("fn_access_user_list", t, new { search });
    public DbResult UserSave(int t, object p) => Run("fn_access_user_save", t, p);
    public DbResult UserSetActive(int t, object p) => Run("fn_access_user_set_active", t, p);
    public DbResult UserResetPassword(int t, object p) => Run("fn_access_user_reset_password", t, p);
}