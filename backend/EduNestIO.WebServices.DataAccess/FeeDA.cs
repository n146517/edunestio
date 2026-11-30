using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;

namespace EduNestIO.WebServices.DataAccess;

/// <summary>Data access for the Fees & Finance module.</summary>
public class FeeDA : DBBase
{
    public FeeDA(string connectionString = "") : base(connectionString) { }

    public DbResult FeeHeadSave(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_head_save", t, p);
    public DbResult FeeHeadList(int t) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_head_list", t, new { });

    public DbResult FeeStructureSave(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_structure_save", t, p);
    public DbResult FeeStructureList(int t) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_structure_list", t, new { });

    public DbResult FeeAssign(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_assign", t, p);
    public DbResult Ledger(int t, long studentId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_ledger", t, new { student_id = studentId });

    public DbResult PaymentRecord(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_payment_record", t, p);
    public DbResult PaymentReverse(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_payment_reverse", t, p);

    public DbResult Defaulters(int t, long? classId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_defaulters", t, new { class_id = classId });
    public DbResult Collection(int t, string? from, string? to) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_collection", t, new { from, to });

    public DbResult FeeStructureDelete(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_structure_delete", t, new { FeeStructureId = id });
    public DbResult AssignmentUpdate(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_assignment_update", t, p);
    public DbResult AssignmentDelete(int t, long id) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_assignment_delete", t, new { FeeAssignmentId = id });
    public DbResult Generate(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_generate", t, p);

    public DbResult StudentSearch(int t, string? search, long? classId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_student_search", t, new { search, class_id = classId });
    public DbResult Overview(int t) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_fee_overview", t, new { });
    public DbResult PaymentList(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_payment_list", t, p);
    public DbResult PaymentByStudent(int t, long studentId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_payment_by_student", t, new { student_id = studentId });
    public DbResult PaymentGet(int t, long paymentId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_payment_get", t, new { payment_id = paymentId });

    public DbResult OrderCreate(int t, object p) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_order_create", t, p);
    public DbResult OrderAttach(int t, long orderId, string providerOrderId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_order_attach", t, new { order_id = orderId, provider_order_id = providerOrderId });
    public DbResult OrderGet(int t, long orderId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_order_get", t, new { order_id = orderId });
    public DbResult OrderComplete(int t, long orderId, string? providerPaymentId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_order_complete", t, new { order_id = orderId, provider_payment_id = providerPaymentId });

    public DbResult PayLinkIssue(int t, long studentId) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_paylink_issue", t, new { student_id = studentId });
    public DbResult PayLinkInfo(string token) => DAHelper.ExecuteTenantJson(DbMaster, "finance.fn_paylink_info", 0, new { token });
}
