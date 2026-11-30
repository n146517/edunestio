using EduNestIO.Common;
using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.Business.Documents;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

public sealed record PdfFile(byte[] Bytes, string FileName);

/// <summary>Generates the PDF documents (receipt, salary slip, report card) in the school's chosen format.</summary>
public class DocumentBL
{
    private static T WithComm<T>(Func<CommunicationDA, T> f) { CommunicationDA? d = null; try { d = (CommunicationDA)GetDBObject(DAType.Communication)!; return f(d); } finally { ReleaseDBObject(d); } }

    private sealed record Branding(SchoolInfo School, string ReceiptFormat, string PayslipFormat, string ReportcardFormat);

    private static Branding Brand(int tenant)
    {
        var r = new SettingsBL().Get(tenant);
        var d = r.data as JObject ?? new JObject();
        string S(string k) => d[k] is { Type: not JTokenType.Null } t ? t.ToString() : "";
        string? N(string k) => string.IsNullOrWhiteSpace(S(k)) ? null : S(k);
        return new Branding(new SchoolInfo(S("name"), N("school_address"), N("school_phone"), N("school_email"), N("document_footer"), N("currency_code") ?? "INR"),
            N("receipt_format") ?? "modern", N("payslip_format") ?? "modern", N("reportcard_format") ?? "modern");
    }

    private static string Safe(string s) => new string(s.Select(c => char.IsLetterOrDigit(c) || c is '-' or '_' ? c : '_').ToArray());

    /// <summary>Public download URL (expiring token) for a document; used inside WhatsApp messages.</summary>
    public string Link(int tenant, string type, long refId, long? ref2)
    {
        var r = WithComm(d => d.DocLinkIssue(tenant, new { doc_type = type, ref_id = refId, ref2_id = ref2 }));
        return r.result_code == 0 ? $"{AppConfig.PublicApiUrl}/api/public/doc/{r.data?["token"]}" : "";
    }

    public PdfFile? ReceiptPdf(int tenant, long paymentId, long? onlyStudentId = null)
    {
        var p = new FeeBL().PaymentGet(tenant, paymentId);
        if (p.result_code != 0 || p.data is not JObject d) return null;
        if (onlyStudentId is { } sid && d["student_id"]?.Value<long>() != sid) return null;
        var b = Brand(tenant);
        return new PdfFile(PdfDocuments.Receipt(d, b.ReceiptFormat, b.School), $"Receipt-{Safe(d["receipt_number"]?.ToString() ?? paymentId.ToString())}.pdf");
    }

    public PdfFile? PayslipPdf(int tenant, long payslipId, long? ownerUser = null)
    {
        var p = new StaffBL().Payslip(tenant, payslipId, ownerUser);
        if (p.result_code != 0 || p.data is not JObject d) return null;
        var b = Brand(tenant);
        return new PdfFile(PdfDocuments.Payslip(d, b.PayslipFormat, b.School),
            $"Salary-slip-{Safe(d["employee_code"]?.ToString() ?? "staff")}-{d["year"]}-{(d["month"]?.Value<int>() ?? 0):00}.pdf");
    }

    public PdfFile? ReportCardPdf(int tenant, long examId, long studentId, bool requirePublished, long? onlyStudentId = null)
    {
        if (onlyStudentId is { } sid && sid != studentId) return null;
        var r = new ExamBL().ReportCard(tenant, examId, studentId, requirePublished);
        if (r.result_code != 0 || r.data is not JObject d) return null;
        var b = Brand(tenant);
        var st = d["student"] as JObject;
        return new PdfFile(PdfDocuments.ReportCard(d, b.ReportcardFormat, b.School), $"Report-card-{Safe(st?["admission_number"]?.ToString() ?? studentId.ToString())}-{Safe(d["exam"]?["exam_name"]?.ToString() ?? "exam")}.pdf");
    }

    /// <summary>Sample document for the Settings "Preview" button.</summary>
    public PdfFile Preview(int tenant, string type, string? format)
    {
        var b = Brand(tenant);
        return type.ToLowerInvariant() switch
        {
            "payslip" => new PdfFile(PdfDocuments.Payslip(PdfDocuments.SamplePayslip(), format ?? b.PayslipFormat, b.School), "Salary-slip-preview.pdf"),
            "reportcard" => new PdfFile(PdfDocuments.ReportCard(PdfDocuments.SampleReportCard(), format ?? b.ReportcardFormat, b.School), "Report-card-preview.pdf"),
            _ => new PdfFile(PdfDocuments.Receipt(PdfDocuments.SampleReceipt(), format ?? b.ReceiptFormat, b.School), "Receipt-preview.pdf")
        };
    }

    /// <summary>Resolves a public WhatsApp link to its PDF.</summary>
    public PdfFile? ByToken(string token)
    {
        var r = WithComm(d => d.DocLinkResolve(token));
        if (r.result_code != 0 || r.data is not JObject d) return null;
        var tenant = d["tenant_id"]!.Value<int>();
        var id = d["ref_id"]!.Value<long>();
        return d["doc_type"]?.ToString() switch
        {
            "Receipt" => ReceiptPdf(tenant, id),
            "Payslip" => PayslipPdf(tenant, id),
            "ReportCard" => d["ref2_id"] is { Type: not JTokenType.Null } r2 ? ReportCardPdf(tenant, id, r2.Value<long>(), false) : null,
            _ => null
        };
    }
}