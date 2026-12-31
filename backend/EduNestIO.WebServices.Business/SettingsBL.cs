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

    /// <summary>Largest accepted logo (data URL length). The Settings screen shrinks logos to about 400 px first.</summary>
    public const int MaxLogoChars = 700_000;

    /// <summary>School name, address, phone, email and logo shown in the portal header.</summary>
    public DbResult Branding(int tenantId)
    {
        SettingsDA? da = null;
        try { da = Da(); return da.Branding(tenantId); }
        finally { ReleaseDBObject(da); }
    }

    /// <summary>Sets (PNG/JPEG data URL) or removes (null) the school logo.</summary>
    public DbResult SetLogo(int tenantId, string? logoUrl)
    {
        var logo = string.IsNullOrWhiteSpace(logoUrl) ? null : logoUrl.Trim();
        if (logo is not null)
        {
            if (logo.Length > MaxLogoChars)
                return new DbResult { result_code = (int)Common.ResultCodes.VALIDATION_ERROR, message = "The logo is too large. Please use a smaller image." };
            if (Documents.IdCardPdf.DecodePhoto(logo) is null)
                return new DbResult { result_code = (int)Common.ResultCodes.VALIDATION_ERROR, message = "Please upload a PNG or JPG logo." };
        }
        SettingsDA? da = null;
        try { da = Da(); return da.SetLogo(tenantId, logo); }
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
