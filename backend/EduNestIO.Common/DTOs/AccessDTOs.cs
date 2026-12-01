namespace EduNestIO.Common.DTOs;

/// <summary>Create or edit a custom role made of individual permissions.</summary>
public class AccessRoleVO
{
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public List<string> Permissions { get; set; } = new();
}

/// <summary>Create or edit a school login. Username and password are used only when creating.</summary>
public class AccessUserVO
{
    public string? Username { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? Password { get; set; }
    public List<int> RoleIds { get; set; } = new();
}