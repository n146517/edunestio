using EduNestIO.Common.DTOs;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Business logic for Teacher management.</summary>
public class TeacherBL
{
    private static T With<T>(Func<TeacherDA, T> f) { TeacherDA? d = null; try { d = (TeacherDA)GetDBObject(DAType.Teacher)!; return f(d); } finally { ReleaseDBObject(d); } }

    private static DbResult Invalid(string message) => new() { result_code = 3, message = message };

    /// <summary>At least 8 characters with a letter and a digit.</summary>
    public static string? CheckPassword(string? pw)
    {
        if (string.IsNullOrEmpty(pw) || pw.Length < 8) return "Password must be at least 8 characters.";
        if (!pw.Any(char.IsLetter) || !pw.Any(char.IsDigit)) return "Password must contain letters and numbers.";
        return null;
    }

    public DbResult Save(int t, long actor, TeacherVO vo)
    {
        var payload = JObject.FromObject(vo);
        payload.Remove("Password");
        payload["ActorUserId"] = actor;
        if (vo.CreateLogin)
        {
            var bad = CheckPassword(vo.Password);
            if (bad is not null) return Invalid(bad);
            var (hash, salt) = PasswordHasher.Hash(vo.Password!);
            payload["PasswordHash"] = hash;
            payload["PasswordSalt"] = salt;
        }
        return With(d => d.Save(t, payload));
    }

    public DbResult List(int t, string? search, string? status, long? subjectId, long? positionId, int page, int pageSize)
        => With(d => d.List(t, new { search, status, subject_id = subjectId, position_id = positionId, page, page_size = pageSize }));

    public DbResult Get(int t, long id) => With(d => d.Get(t, id));
    public DbResult Status(int t, TeacherStatusVO vo) => With(d => d.Status(t, vo));
    public DbResult Delete(int t, long id) => With(d => d.Delete(t, id));

    public DbResult ResetPassword(int t, TeacherPasswordVO vo)
    {
        var bad = CheckPassword(vo.Password);
        if (bad is not null) return Invalid(bad);
        var (hash, salt) = PasswordHasher.Hash(vo.Password);
        return With(d => d.ResetPassword(t, new { vo.TeacherId, PasswordHash = hash, PasswordSalt = salt }));
    }
}
