using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for Teacher management.</summary>
public class TeacherDA : DBBase
{
    public TeacherDA(string connectionString = "") : base(connectionString) { }

    public DbResult Save(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_save", t, p);
    public DbResult List(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_list", t, p);
    public DbResult Get(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_get", t, new { teacher_id = id });
    public DbResult Status(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_status", t, p);
    public DbResult ResetPassword(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_reset_password", t, p);
    public DbResult Delete(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "academics.fn_teacher_delete", t, new { teacher_id = id });
}
