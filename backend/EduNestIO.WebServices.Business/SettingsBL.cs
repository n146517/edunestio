using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Business logic for per-tenant school settings.</summary>
public class SettingsBL
{
    private static SettingsDA Da() => (SettingsDA)GetDBObject(DAType.Settings)!;

    public DbResult Get(int tenantId)
    {
        SettingsDA? da = null;
        try { da = Da(); return da.Get(tenantId); }
        finally { ReleaseDBObject(da); }
    }

    public DbResult Save(int tenantId, SettingsVO vo)
    {
        SettingsDA? da = null;
        try
        {
            da = Da();
            var p = new Newtonsoft.Json.Linq.JObject();
            void Put(string key, string? v) { if (v is not null) p[key] = v; }
            Put("attendance_mode", vo.AttendanceMode); Put("school_address", vo.SchoolAddress); Put("school_phone", vo.SchoolPhone);
            Put("school_email", vo.SchoolEmail); Put("document_footer", vo.DocumentFooter); Put("receipt_format", vo.ReceiptFormat);
            Put("payslip_format", vo.PayslipFormat); Put("reportcard_format", vo.ReportcardFormat);
            return da.Set(tenantId, p);
        }
        finally { ReleaseDBObject(da); }
    }
}
