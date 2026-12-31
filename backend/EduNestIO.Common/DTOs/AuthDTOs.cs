namespace EduNestIO.Common.DTOs;

/// <summary>Login request (VO) sent by the client.</summary>
public class LoginVO
{
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    /// <summary>"owner" when signing in from the owner portal; empty for the school sign-in.</summary>
    public string? Portal { get; set; }
}

/// <summary>Login result returned to the client. Token is an opaque session token.</summary>
public class LoginResultDTO
{
    public string Token { get; set; } = string.Empty;
    public DateTime ExpiresAtUtc { get; set; }
    public long UserId { get; set; }
    public int TenantId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? FullName { get; set; }
    public string? TenantName { get; set; }
    public long? StudentId { get; set; }
    /// <summary>True when the password was set by an admin and must be replaced before using the app.</summary>
    public bool MustChangePassword { get; set; }
    public List<string> Roles { get; set; } = new();
    public List<string> Permissions { get; set; } = new();
}

/// <summary>Platform owner picks a school to open (0 = back to the owner portal).</summary>
public class SwitchSchoolVO
{
    public int TenantId { get; set; }
}
/// <summary>Signed-in user changes their own password.</summary>
public class ChangePasswordVO
{
    public string CurrentPassword { get; set; } = string.Empty;
    public string NewPassword { get; set; } = string.Empty;
}
