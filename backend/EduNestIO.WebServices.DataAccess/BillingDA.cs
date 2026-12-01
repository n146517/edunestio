using EduNestIO.Common.Data;
using EduNestIO.Common.DTOs;
namespace EduNestIO.WebServices.DataAccess;

/// <summary>
/// Data access for SaaS subscription billing (plans, subscriptions, invoices, payments, notifications).
/// Owner calls pass tenantId 0; school calls pass the caller's tenant, which the functions enforce.
/// </summary>
public class BillingDA : DBBase
{
    public BillingDA(string connectionString = "") : base(connectionString) { }
    private DbResult Call(string fn, int t, object? p) => DAHelper.ExecuteTenantJson(DbMaster, "billing." + fn, t, p ?? new { });

    // engine / owner
    public DbResult Refresh() => Call("fn_refresh", 0, null);
    public DbResult AccessCheck(int t) => Call("fn_access_check", t, null);
    public DbResult Dashboard() => Call("fn_dashboard", 0, null);
    public DbResult PlanSave(object p) => Call("fn_plan_save", 0, p);
    public DbResult PlanList(object p) => Call("fn_plan_list", 0, p);
    public DbResult SchoolList(object p) => Call("fn_school_list", 0, p);
    public DbResult SchoolGet(int tenantId) => Call("fn_school_get", 0, new { tenant_id = tenantId });
    public DbResult SchoolCreate(object p) => Call("fn_school_create", 0, p);
    public DbResult SubscriptionSave(object p) => Call("fn_subscription_save", 0, p);
    public DbResult SubscriptionExtend(object p) => Call("fn_subscription_extend", 0, p);
    public DbResult SubscriptionState(object p) => Call("fn_subscription_state", 0, p);
    public DbResult TenantSetAccess(object p) => Call("fn_tenant_set_access", 0, p);
    public DbResult UserSetActive(object p) => Call("fn_user_set_active", 0, p);
    public DbResult UserResetPassword(object p) => Call("fn_user_reset_password", 0, p);
    public DbResult InvoiceGenerate(object p) => Call("fn_invoice_generate", 0, p);
    public DbResult InvoiceCancel(object p) => Call("fn_invoice_cancel", 0, p);
    public DbResult PaymentRecord(object p) => Call("fn_payment_record", 0, p);
    public DbResult MessageList(object p) => Call("fn_message_list", 0, p);
    public DbResult MessageMark(object p) => Call("fn_message_mark", 0, p);

    // shared (tenant 0 = owner/public, otherwise forced to that school)
    public DbResult SchoolSubscription(int t) => Call("fn_school_subscription", t, null);
    public DbResult InvoiceList(int t, object p) => Call("fn_invoice_list", t, p);
    public DbResult InvoiceGet(int t, long id) => Call("fn_invoice_get", t, new { invoice_id = id });
    public DbResult InvoiceByToken(string token) => Call("fn_invoice_by_token", 0, new { token });
    public DbResult PaymentList(int t, object p) => Call("fn_payment_list", t, p);
    public DbResult PaymentGet(int t, long id) => Call("fn_payment_get", t, new { payment_id = id });
    public DbResult PaymentOrderCreate(int t, object p) => Call("fn_payment_order_create", t, p);
    public DbResult PaymentOrderAttach(int t, object p) => Call("fn_payment_order_attach", t, p);
    public DbResult PaymentOrderComplete(int t, object p) => Call("fn_payment_order_complete", t, p);
    public DbResult NotificationList(int t, object p) => Call("fn_notification_list", t, p);
    public DbResult NotificationRead(int t, object p) => Call("fn_notification_read", t, p);
    public DbResult ContactSet(int t, object p) => Call("fn_contact_set", t, p);
}
