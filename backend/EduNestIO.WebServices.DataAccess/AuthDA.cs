using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>
/// Data access for authentication/session. Password verification itself happens in
/// the Business layer (PBKDF2); this DA only reads the stored hash/salt and manages
/// session tokens via stored functions.
/// </summary>
public class AuthDA : DBBase
{
    public AuthDA(string connectionString = "") : base(connectionString) { }

    public DbResult Authenticate(int tenantId, string username) =>
        DAHelper.ExecuteTenantJson(DbMaster, "core.fn_authenticate", tenantId, new { username });

    public DbResult CreateSession(int tenantId, long userId, string token, int minutes) =>
        DAHelper.ExecuteTenantJson(DbMaster, "core.fn_create_session", tenantId,
            new { user_id = userId, token, minutes });

    public DbResult ValidateSession(string token) =>
        DAHelper.ExecuteTenantJson(DbMaster, "core.fn_validate_session", 0, new { token });
    /// <summary>Platform owner opens a school (tenantId &gt; 0) or returns to the owner portal (0) on this session.</summary>
    public DbResult SessionSetTenant(string token, int tenantId, string? correlationId) =>
        DAHelper.ExecuteTenantJson(DbMaster, "core.fn_session_set_tenant", 0, new { token, tenant_id = tenantId, correlation_id = correlationId });
    public DbResult SetPassword(int tenantId, long userId, string hash, string salt) =>
        DAHelper.ExecuteTenantJson(DbMaster, "core.fn_user_set_password", tenantId, new { user_id = userId, password_hash = hash, password_salt = salt });
}
