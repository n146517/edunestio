using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.DataAccess;
using static EduNestIO.WebServices.Business.DBManagerDA;
namespace EduNestIO.WebServices.Business;

/// <summary>
/// School access control: the school admin creates logins and roles and chooses what each person can see and do.
/// Every call is scoped to the caller's school. The database enforces that nobody can grant access they do not hold.
/// </summary>
public class AccessBL
{
    private const int MinPassword = 8;
    private static T With<T>(Func<AccessDA, T> f) { AccessDA? d = null; try { d = (AccessDA)GetDBObject(DAType.Access)!; return f(d); } finally { ReleaseDBObject(d); } }
    private static DbResult Fail(int code, string m) => new() { result_code = code, message = m };

    public DbResult Catalog(int t, long actor) => With(d => d.Catalog(t, actor));
    public DbResult RoleList(int t) => With(d => d.RoleList(t));

    public DbResult RoleSave(int t, long actor, long? roleId, AccessRoleVO vo) =>
        With(d => d.RoleSave(t, new { role_id = roleId, name = vo.Name, description = vo.Description, permissions = vo.Permissions, actor_user_id = actor }));

    public DbResult RoleDelete(int t, long actor, int roleId) => With(d => d.RoleDelete(t, new { role_id = roleId, actor_user_id = actor }));

    public DbResult UserList(int t, string? search) => With(d => d.UserList(t, search));

    public DbResult UserSave(int t, long actor, long? userId, AccessUserVO vo)
    {
        string? hash = null, salt = null;
        if (userId is null)
        {
            if (string.IsNullOrEmpty(vo.Password) || vo.Password.Length < MinPassword) return Fail(3, $"Password must be at least {MinPassword} characters.");
            (hash, salt) = PasswordHasher.Hash(vo.Password);
        }
        return With(d => d.UserSave(t, new
        {
            user_id = userId, username = vo.Username, full_name = vo.FullName, email = vo.Email, role_ids = vo.RoleIds,
            password_hash = hash, password_salt = salt, actor_user_id = actor
        }));
    }

    public DbResult UserSetActive(int t, long actor, long userId, bool active) =>
        With(d => d.UserSetActive(t, new { user_id = userId, active, actor_user_id = actor }));

    public DbResult UserResetPassword(int t, long actor, long userId, string? password)
    {
        if (string.IsNullOrEmpty(password) || password.Length < MinPassword) return Fail(3, $"Password must be at least {MinPassword} characters.");
        var (hash, salt) = PasswordHasher.Hash(password);
        return With(d => d.UserResetPassword(t, new { user_id = userId, password_hash = hash, password_salt = salt, actor_user_id = actor }));
    }
}