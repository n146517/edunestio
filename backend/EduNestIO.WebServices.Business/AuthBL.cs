using EduNestIO.Common;
using EduNestIO.Cache.Service;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>
/// Authentication business logic. Verifies credentials with PBKDF2 (framework
/// standard), then mints an opaque server-side session token. Returns a single
/// generic failure for unknown-user and wrong-password to prevent account
/// enumeration. Session tokens are validated on every request by the auth handler.
/// </summary>
public class AuthBL
{
    private const int SessionMinutes = 480;

    private readonly ICacheService _cache;
    private readonly TimeSpan _sessionCacheTtl;
    /// <summary>Set when a login is refused for a reason the user may be told (e.g. school disabled).</summary>
    public string? FailureMessage { get; private set; }

    /// <summary>No caching: every validation goes to the database.</summary>
    public AuthBL() : this(new NullCacheService(), 0) { }

    public AuthBL(ICacheService cache, int sessionCacheSeconds)
    {
        _cache = cache;
        _sessionCacheTtl = TimeSpan.FromSeconds(Math.Max(0, sessionCacheSeconds));
    }

    public (ResultCodes code, LoginResultDTO? result) Login(LoginVO vo)
    {
        LogWriter.WriteLog(new LogDTO { FunctionName = nameof(Login), ClassName = GetType().Name, AdditionalInfo = "Start -", Message = vo.Username });
        AuthDA? da = null;
        try
        {
            da = (AuthDA)GetDBObject(DAType.Auth)!;

            var authEnv = da.Authenticate(0, vo.Username);
            if (authEnv.result_code != 0 || authEnv.data is null)
            {
                return (ResultCodes.UNAUTHORIZED, null); // generic
            }

            var u = (JObject)authEnv.data;
            var isActive = u.Value<bool?>("is_active") ?? false;
            var lockedUntil = u.Value<DateTime?>("locked_until");
            if (!isActive || (lockedUntil.HasValue && lockedUntil.Value > DateTime.UtcNow))
            {
                return (ResultCodes.UNAUTHORIZED, null);
            }

            var hash = u.Value<string>("password_hash") ?? "";
            var salt = u.Value<string>("password_salt") ?? "";
            if (!PasswordHasher.Verify(vo.Password, hash, salt))
            {
                return (ResultCodes.UNAUTHORIZED, null);
            }

            // A school disabled by the platform owner cannot sign in. Checked only after the password is proven, so it reveals nothing to guessers.
            var roleNames = (u["roles"] as JArray)?.Select(x => x.ToString()).ToList() ?? new();
            // The owner and the school accounts use separate sign-ins.
            var ownerPortal = string.Equals(vo.Portal, "owner", StringComparison.OrdinalIgnoreCase);
            var isOwner = roleNames.Contains(Roles.PlatformOwner);
            if (ownerPortal != isOwner)
            {
                FailureMessage = isOwner ? "This account signs in at the owner portal (/owner/login), not the school sign-in." : "This portal is for the platform owner only. School users should use the school sign-in.";
                return (ResultCodes.FORBIDDEN, null);
            }
            if (!isOwner && string.Equals(u.Value<string>("tenant_status"), "Suspended", StringComparison.OrdinalIgnoreCase))
            {
                var note = u.Value<string>("access_note");
                FailureMessage = "Access for this school has been disabled." + (string.IsNullOrWhiteSpace(note) ? " Please contact the platform administrator." : " Reason: " + note);
                return (ResultCodes.FORBIDDEN, null);
            }
            var userId = u.Value<long>("user_id");
            var tenantId = u.Value<int?>("tenant_id") ?? 0;
            var token = PasswordHasher.NewSessionToken();

            var sessEnv = da.CreateSession(tenantId, userId, token, SessionMinutes);
            if (sessEnv.result_code != 0)
            {
                return (ResultCodes.DB_ERROR, null);
            }

            var result = new LoginResultDTO
            {
                Token = token,
                ExpiresAtUtc = DateTime.UtcNow.AddMinutes(SessionMinutes),
                UserId = userId,
                TenantId = tenantId,
                Username = u.Value<string>("username") ?? vo.Username,
                Email = u.Value<string>("email"),
                FullName = u.Value<string>("full_name"),
                TenantName = u.Value<string>("tenant_name"),
                StudentId = u.Value<long?>("student_id"),
                MustChangePassword = u.Value<bool?>("must_change_password") ?? false,
                Roles = (u["roles"] as JArray)?.Select(x => x.ToString()).ToList() ?? new(),
                Permissions = (u["permissions"] as JArray)?.Select(x => x.ToString()).ToList() ?? new()
            };
            return (ResultCodes.SUCCESS, result);
        }
        finally
        {
            ReleaseDBObject(da);
            LogWriter.WriteLog(new LogDTO { FunctionName = nameof(Login), ClassName = GetType().Name, AdditionalInfo = "End -" });
        }
    }

    /// <summary>
    /// Changes the caller's own password after checking the current one. Returns null on success or a message the user may see.
    /// </summary>
    public string? ChangePassword(int tenantId, long userId, string username, string current, string next)
    {
        var bad = TeacherBL.CheckPassword(next);
        if (bad is not null) return bad;
        if (current == next) return "The new password must be different from the current one.";
        AuthDA? da = null;
        try
        {
            da = (AuthDA)GetDBObject(DAType.Auth)!;
            var env = da.Authenticate(0, username);
            if (env.result_code != 0 || env.data is not JObject u || u.Value<long>("user_id") != userId) return "Current password is incorrect.";
            if (!PasswordHasher.Verify(current, u.Value<string>("password_hash") ?? "", u.Value<string>("password_salt") ?? "")) return "Current password is incorrect.";
            var (hash, salt) = PasswordHasher.Hash(next);
            var r = da.SetPassword(tenantId, userId, hash, salt);
            return r.result_code == 0 ? null : (r.message ?? "Could not change the password.");
        }
        finally { ReleaseDBObject(da); }
    }
    /// <summary>
    /// Platform owner opens a school's portal (tenantId &gt; 0) or returns to the owner portal (0).
    /// The choice is stored on the caller's own session and audited in the database. Returns the
    /// refreshed context and the school name, or an error message the user may see.
    /// </summary>
    public (UserContext? Context, string? TenantName, string? Error) SwitchSchool(string token, int tenantId, string? correlationId)
    {
        AuthDA? da = null;
        try
        {
            da = (AuthDA)GetDBObject(DAType.Auth)!;
            var env = da.SessionSetTenant(token, tenantId, correlationId);
            if (env.result_code != 0) return (null, null, env.message ?? "Could not open the school.");
            var tenantName = (env.data as JObject)?.Value<string>("tenant_name");
            InvalidateToken(token);
            var ctx = ValidateTokenFromDb(token);
            return ctx is null ? (null, null, "Session expired. Please sign in again.") : (ctx, tenantName, null);
        }
        finally { ReleaseDBObject(da); }
    }
    /// <summary>Validates a bearer token and returns the caller's security context, or null.</summary>
    public UserContext? ValidateToken(string token)
    {
        // Read-through cache: only successful validations are cached, keyed by a hash of
        // the token (the raw token is never stored in Redis). Staleness is bounded by
        // Redis:SessionCacheSeconds.
        var cacheKey = _sessionCacheTtl > TimeSpan.Zero && _cache.IsEnabled ? SessionCacheKey(token) : null;
        if (cacheKey is not null)
        {
            var hit = _cache.Get<UserContext>(cacheKey);
            if (hit is not null) return hit;
        }
        var ctx = ValidateTokenFromDb(token);
        if (ctx is not null && cacheKey is not null) _cache.Set(cacheKey, ctx, _sessionCacheTtl);
        return ctx;
    }

    /// <summary>Drops a token from the cache (for logout / forced revocation).</summary>
    public void InvalidateToken(string token) => _cache.Remove(SessionCacheKey(token));

    private static string SessionCacheKey(string token) =>
        "session:" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));

    private UserContext? ValidateTokenFromDb(string token)
    {
        AuthDA? da = null;
        try
        {
            da = (AuthDA)GetDBObject(DAType.Auth)!;
            var env = da.ValidateSession(token);
            if (env.result_code != 0 || env.data is null)
            {
                return null;
            }

            var u = (JObject)env.data;
            return new UserContext
            {
                UserId = u.Value<long>("user_id"),
                TenantId = u.Value<int?>("tenant_id") ?? 0,
                Username = u.Value<string>("username") ?? "",
                Email = u.Value<string>("email"),
                StudentId = u.Value<long?>("student_id"),
                Roles = (u["roles"] as JArray)?.Select(x => x.ToString()).ToList() ?? new(),
                Permissions = (u["permissions"] as JArray)?.Select(x => x.ToString()).ToList() ?? new()
            };
        }
        finally
        {
            ReleaseDBObject(da);
        }
    }
}
