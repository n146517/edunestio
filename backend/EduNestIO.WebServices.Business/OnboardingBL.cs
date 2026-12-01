using System.Security.Cryptography;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;
namespace EduNestIO.WebServices.Business;

/// <summary>
/// Staff onboarding: one guided hire (profile, post, salary, login, access), then a joining-documents checklist
/// that stays open until the school marks the onboarding complete.
/// </summary>
public class OnboardingBL
{
    private static T With<T>(Func<OnboardingDA, T> f) { OnboardingDA? d = null; try { d = (OnboardingDA)GetDBObject(DAType.Onboarding)!; return f(d); } finally { ReleaseDBObject(d); } }
    private static DbResult Invalid(string m) => new() { result_code = 3, message = m };

    // No look-alike characters (0/O, 1/l/I) so the password can be read out or typed from a printout.
    private const string Letters = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
    private const string Digits = "23456789";

    /// <summary>A 10-character temporary password with letters and digits (passes the school password rule).</summary>
    public static string NewTemporaryPassword()
    {
        var chars = new List<char>();
        for (var i = 0; i < 7; i++) chars.Add(Letters[RandomNumberGenerator.GetInt32(Letters.Length)]);
        for (var i = 0; i < 3; i++) chars.Add(Digits[RandomNumberGenerator.GetInt32(Digits.Length)]);
        for (var i = chars.Count - 1; i > 0; i--) { var j = RandomNumberGenerator.GetInt32(i + 1); (chars[i], chars[j]) = (chars[j], chars[i]); }
        return new string(chars.ToArray());
    }

    /// <summary>
    /// Hires the staff member. When a login is requested without a password, a temporary one is generated and returned once
    /// as data.temporary_password. Any password set here is temporary: the person must change it at the first sign-in.
    /// </summary>
    public DbResult Onboard(int t, long actor, bool canGrantAccess, OnboardStaffVO vo)
    {
        vo.TeacherId = null;
        vo.ExtraRoleIds ??= new();
        string? generated = null;
        var payload = JObject.FromObject(vo);
        payload.Remove("Password");
        payload["ActorUserId"] = actor;
        payload["ActorCanGrantAccess"] = canGrantAccess;
        if (vo.CreateLogin)
        {
            if (string.IsNullOrWhiteSpace(vo.Username)) return Invalid("Username is required to create a login.");
            var pw = vo.Password;
            if (string.IsNullOrEmpty(pw)) pw = generated = NewTemporaryPassword();
            else { var bad = TeacherBL.CheckPassword(pw); if (bad is not null) return Invalid(bad); }
            var (hash, salt) = PasswordHasher.Hash(pw);
            payload["PasswordHash"] = hash;
            payload["PasswordSalt"] = salt;
            payload["MustChangePassword"] = true;
        }
        // A salary typed in the wizard replaces the post's default salary.
        if (vo.Salary is not null) payload["ApplyDefaultSalary"] = false;
        var r = With(d => d.Onboard(t, payload));
        if (r.result_code == 0 && generated is not null && r.data is JObject data) data["temporary_password"] = generated;
        return r;
    }

    public DbResult List(int t, string? status, string? search) => With(d => d.List(t, status, search));
    public DbResult Get(int t, long teacherId) => With(d => d.Get(t, teacherId));

    public DbResult ItemSet(int t, long actor, long teacherId, long itemId, OnboardingItemVO vo) =>
        With(d => d.ItemSet(t, new { teacher_id = teacherId, item_id = itemId, status = vo.Status, note = vo.Note, actor_user_id = actor }));

    public DbResult ItemAdd(int t, long actor, long teacherId, OnboardingItemAddVO vo) =>
        With(d => d.ItemAdd(t, new { teacher_id = teacherId, label = vo.Label, required = vo.Required, actor_user_id = actor }));

    public DbResult Complete(int t, long actor, long teacherId, bool force) =>
        With(d => d.Complete(t, new { teacher_id = teacherId, force, actor_user_id = actor }));

    public DbResult UsernameAvailable(int t, string username) => With(d => d.UsernameAvailable(t, username));
}