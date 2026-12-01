using System.Collections.Concurrent;
using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.Common.Security;
using EduNestIO.WebServices.Business.Documents;
using EduNestIO.WebServices.Business.Payments;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;
namespace EduNestIO.WebServices.Business;

/// <summary>
/// SaaS subscription billing. Owner operations (tenantId 0 at the DB) and school operations (always
/// scoped to the caller's own school by the stored functions). Online payments go through the same
/// gateway adapter as fee payments; every successful payment gets a numbered receipt and a WhatsApp message.
/// </summary>
public class BillingBL
{
    private static T With<T>(Func<BillingDA, T> f) { BillingDA? d = null; try { d = (BillingDA)GetDBObject(DAType.Billing)!; return f(d); } finally { ReleaseDBObject(d); } }
    private readonly NotificationBL _notify = new();

    private static DbResult Fail(int code, string message) => new() { result_code = code, message = message };
    private static void Put(JObject o, string key, object? v) { if (v is not null) o[key] = JToken.FromObject(v); }
    private static string? Date(DateTime? d) => d?.ToString("yyyy-MM-dd");

    // ---- access gate (called on every school request; cached briefly) --------------------------
    private static readonly ConcurrentDictionary<int, (DateTime At, bool Restricted, string Status)> GateCache = new();

    /// <summary>True when the school's subscription is expired and restricts access. Cached for 30 seconds.</summary>
    public static (bool Restricted, string Status) Gate(int tenantId)
    {
        if (tenantId <= 0) return (false, "None");
        if (GateCache.TryGetValue(tenantId, out var c) && DateTime.UtcNow - c.At < TimeSpan.FromSeconds(30)) return (c.Restricted, c.Status);
        var r = With(d => d.AccessCheck(tenantId));
        var restricted = r.result_code == 0 && r.data?["restricted"]?.Value<bool>() == true;
        var status = r.data?["status"]?.ToString() ?? "None";
        GateCache[tenantId] = (DateTime.UtcNow, restricted, status);
        return (restricted, status);
    }
    public static void ClearGate(int tenantId) => GateCache.TryRemove(tenantId, out _);

    // ---- engine ------------------------------------------------------------------------------
    /// <summary>Runs the engine (status, invoices, reminders) for all schools and sends the WhatsApp messages it produced.</summary>
    public DbResult RunRefresh()
    {
        var r = With(d => d.Refresh());
        if (r.result_code != 0 || r.data is not JObject d0) return r;
        var events = d0["events"] as JArray ?? new JArray();
        _notify.DispatchBillingEvents(events);
        GateCache.Clear();
        return new DbResult { result_code = 0, message = "Refreshed", data = new JObject { ["processed"] = d0["processed"], ["messages"] = events.Count } };
    }

    // ---- owner: dashboard, plans -------------------------------------------------------------------
    public DbResult Dashboard() => With(d => d.Dashboard());
    public DbResult PlanList(bool includeInactive) => With(d => d.PlanList(new { include_inactive = includeInactive }));
    public DbResult PlanSave(PlanVO vo) => With(d => d.PlanSave(new
    {
        plan_id = vo.PlanId, code = vo.Code, name = vo.Name, description = vo.Description, billing_cycle = vo.BillingCycle,
        base_price = vo.BasePrice, per_student_price = vo.PerStudentPrice, currency_code = vo.CurrencyCode,
        trial_days = vo.TrialDays, grace_days = vo.GraceDays, is_active = vo.IsActive, sort_order = vo.SortOrder
    }));

    // ---- owner: schools ------------------------------------------------------------------------------
    public DbResult SchoolList(string? search, string? status, int page, int pageSize) => With(d => d.SchoolList(new { search, status, page, page_size = pageSize }));
    public DbResult SchoolGet(int tenantId) => With(d => d.SchoolGet(tenantId));

    private static JObject SubPayload(SubscriptionVO vo, long actor)
    {
        var p = new JObject { ["actor_user_id"] = actor };
        Put(p, "plan_id", vo.PlanId); Put(p, "billing_cycle", vo.BillingCycle); Put(p, "base_price", vo.BasePrice);
        Put(p, "per_student_price", vo.PerStudentPrice); Put(p, "discount_percent", vo.DiscountPercent); Put(p, "grace_days", vo.GraceDays);
        Put(p, "auto_restrict", vo.AutoRestrict); Put(p, "trial_days", vo.TrialDays); Put(p, "start_date", Date(vo.StartDate));
        Put(p, "contact_name", vo.ContactName); Put(p, "contact_phone", vo.ContactPhone); Put(p, "contact_email", vo.ContactEmail); Put(p, "notes", vo.Notes);
        return p;
    }

    public DbResult SchoolCreate(long actor, SchoolCreateVO vo)
    {
        if (string.IsNullOrWhiteSpace(vo.AdminPassword) || vo.AdminPassword.Length < 8)
            return Fail(3, "Admin password must be at least 8 characters.");
        var (hash, salt) = PasswordHasher.Hash(vo.AdminPassword);
        var p = SubPayload(vo, actor);
        p["name"] = vo.Name; p["code"] = vo.Code; p["admin_username"] = vo.AdminUsername;
        p["password_hash"] = hash; p["password_salt"] = salt;
        Put(p, "school_phone", vo.SchoolPhone); Put(p, "school_email", vo.SchoolEmail); Put(p, "school_address", vo.SchoolAddress);
        Put(p, "currency_code", vo.CurrencyCode); Put(p, "admin_full_name", vo.AdminFullName); Put(p, "admin_email", vo.AdminEmail);
        var r = With(d => d.SchoolCreate(p));
        if (r.result_code == 0) RunRefresh();   // issues the first invoice if one is already due and tells the school on WhatsApp
        return r;
    }

    public DbResult SubscriptionSave(int tenantId, long actor, SubscriptionVO vo)
    {
        var p = SubPayload(vo, actor);
        p["tenant_id"] = tenantId;
        var r = With(d => d.SubscriptionSave(p));
        if (r.result_code == 0) { RunRefresh(); ClearGate(tenantId); }
        return r;
    }

    public DbResult Extend(int tenantId, long actor, ExtendVO vo)
    {
        var r = With(d => d.SubscriptionExtend(new { tenant_id = tenantId, days = vo.Days, reason = vo.Reason, actor_user_id = actor }));
        if (r.result_code == 0) ClearGate(tenantId);
        return r;
    }

    public DbResult SubscriptionState(int tenantId, long actor, string action)
    {
        var r = With(d => d.SubscriptionState(new { tenant_id = tenantId, action, actor_user_id = actor }));
        if (r.result_code == 0) ClearGate(tenantId);
        return r;
    }

    public DbResult SetAccess(int tenantId, long actor, AccessVO vo)
    {
        var r = With(d => d.TenantSetAccess(new { tenant_id = tenantId, enabled = vo.Enabled, reason = vo.Reason, actor_user_id = actor }));
        return r;
    }

    public DbResult UserSetActive(long userId, long actor, bool active) => With(d => d.UserSetActive(new { user_id = userId, active, actor_user_id = actor }));

    public DbResult UserResetPassword(long userId, long actor, string password)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length < 8) return Fail(3, "Password must be at least 8 characters.");
        var (hash, salt) = PasswordHasher.Hash(password);
        return With(d => d.UserResetPassword(new { user_id = userId, password_hash = hash, password_salt = salt, actor_user_id = actor }));
    }

    // ---- invoices & payments -------------------------------------------------------------------------
    /// <summary>tenantScope 0 = owner (optionally filtered by tenantFilter); otherwise forced to that school.</summary>
    public DbResult InvoiceList(int tenantScope, int? tenantFilter, string? status, bool overdueOnly, string? search, int page, int pageSize)
        => With(d => d.InvoiceList(tenantScope, new { tenant_id = tenantFilter, status, overdue_only = overdueOnly, search, page, page_size = pageSize }));
    public DbResult InvoiceGet(int tenantScope, long id) => With(d => d.InvoiceGet(tenantScope, id));
    public DbResult InvoiceGenerate(int tenantId, long actor)
    {
        var r = With(d => d.InvoiceGenerate(new { tenant_id = tenantId, actor_user_id = actor }));
        if (r.result_code == 0 && r.data?["invoice_id"] is { Type: not JTokenType.Null } id)
            _notify.DispatchBillingEvents(new JArray(new JObject { ["invoice_id"] = id, ["kind"] = "InvoiceIssued", ["key"] = "inv:" + id }));
        ClearGate(tenantId);
        return r;
    }
    public DbResult InvoiceCancel(long invoiceId, long actor, string? reason) => With(d => d.InvoiceCancel(new { invoice_id = invoiceId, reason, actor_user_id = actor }));

    public DbResult PaymentList(int tenantScope, int? tenantFilter, string? method, string? search, string? from, string? to, int page, int pageSize)
        => With(d => d.PaymentList(tenantScope, new { tenant_id = tenantFilter, method, search, from, to, page, page_size = pageSize }));
    public DbResult PaymentGet(int tenantScope, long id) => With(d => d.PaymentGet(tenantScope, id));

    public DbResult PaymentRecord(long actor, SubPaymentVO vo)
    {
        var p = new JObject { ["invoice_id"] = vo.InvoiceId, ["method"] = vo.Method, ["actor_user_id"] = actor };
        Put(p, "amount", vo.Amount); Put(p, "reference", vo.Reference); Put(p, "note", vo.Note);
        if (vo.PaidOn is { } po) p["paid_on"] = po.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ");
        var r = With(d => d.PaymentRecord(p));
        AfterPayment(r);
        return r;
    }

    private void AfterPayment(DbResult r)
    {
        if (r.result_code != 0 || r.data is not JObject d) return;
        if (d["already"]?.Value<bool>() == true) return;
        if (d["tenant_id"]?.Value<int>() is { } t) ClearGate(t);
        if (d["payment_id"]?.Value<long>() is { } pid) _notify.NotifyBillingPaymentAsync(pid);
    }

    // ---- online payment ---------------------------------------------------------------------------------
    /// <summary>Starts an online payment for the invoice's full balance. tenantScope 0 is used only by the public pay link.</summary>
    public DbResult OnlineCreateOrder(int tenantScope, long invoiceId, long? actor)
    {
        var unavailable = PaymentGateway.Unavailable();
        if (unavailable is not null) return Fail(3, unavailable);
        var created = With(d => d.PaymentOrderCreate(tenantScope, new { invoice_id = invoiceId, actor_user_id = actor }));
        if (created.result_code != 0 || created.data is null) return created;
        var orderId = created.data["order_id"]!.Value<long>();
        var amount = created.data["amount"]!.Value<decimal>();
        var currency = created.data["currency"]?.ToString() ?? "INR";
        GatewayOrder go;
        try { go = PaymentGateway.CreateOrderAsync(orderId, amount, currency, "sub").GetAwaiter().GetResult(); }
        catch (Exception ex)
        {
            LogWriter.WriteLog(new LogDTO { FunctionName = nameof(OnlineCreateOrder), ClassName = nameof(BillingBL),
                LogStringLevel = LoggingLevel.Exceptional, ExceptionString = ex.Message, StackTrace = ex.StackTrace });
            return Fail(1, "Could not start the payment. Please try again.");
        }
        With(d => d.PaymentOrderAttach(tenantScope, new { order_id = orderId, provider = go.Provider, provider_order_id = go.ProviderOrderId }));
        return new DbResult
        {
            result_code = 0, message = "Order created",
            data = new JObject
            {
                ["order_id"] = orderId, ["provider"] = go.Provider, ["provider_order_id"] = go.ProviderOrderId, ["key_id"] = go.PublicKey,
                ["test_mode"] = go.TestMode, ["amount"] = amount, ["currency"] = currency,
                ["student_name"] = created.data["invoice_number"], ["school_name"] = created.data["school_name"],
                ["description"] = "Subscription " + created.data["invoice_number"]
            }
        };
    }

    /// <summary>Verifies the gateway callback and books the receipt (once).</summary>
    public DbResult OnlineVerify(int tenantScope, long invoiceId, OnlineVerifyVO vo)
    {
        if (!PaymentGateway.Verify(vo.ProviderOrderId, vo.ProviderPaymentId, vo.Signature))
            return Fail(3, "Payment could not be verified. If money was deducted it will be reconciled by the platform owner.");
        var r = With(d => d.PaymentOrderComplete(tenantScope, new { order_id = vo.OrderId, invoice_id = invoiceId, provider_order_id = vo.ProviderOrderId, provider_payment_id = vo.ProviderPaymentId }));
        AfterPayment(r);
        return r;
    }

    // ---- school: summary, notifications, contact ------------------------------------------------------
    public DbResult Summary(int tenant) => With(d => d.SchoolSubscription(tenant));
    public DbResult NotificationList(int tenantScope, bool unreadOnly, int page, int pageSize) => With(d => d.NotificationList(tenantScope, new { unread_only = unreadOnly, page, page_size = pageSize }));
    public DbResult NotificationRead(int tenantScope, long? id) => With(d => d.NotificationRead(tenantScope, new { notification_id = id }));
    public DbResult ContactSet(int tenant, BillingContactVO vo)
    {
        var p = new JObject();
        Put(p, "contact_name", vo.ContactName); Put(p, "contact_phone", vo.ContactPhone); Put(p, "contact_email", vo.ContactEmail);
        return With(d => d.ContactSet(tenant, p));
    }

    // ---- WhatsApp ----------------------------------------------------------------------------------------------
    /// <summary>Sends invoice/payment details. tenantScope 0 = owner; otherwise the invoice must belong to that school.</summary>
    public (DbResult Result, SendSummary? Summary) SendReminder(int tenantScope, long invoiceId, string? phone)
    {
        var inv = With(d => d.InvoiceGet(tenantScope, invoiceId));
        if (inv.result_code != 0) return (inv, null);
        var s = _notify.SendBillingReminder(invoiceId, tenantScope == 0 ? null : phone);
        return (new DbResult { result_code = 0, message = "OK" }, s);
    }

    public (DbResult Result, SendSummary? Summary) SendReceipt(int tenantScope, long paymentId)
    {
        var p = With(d => d.PaymentGet(tenantScope, paymentId));
        if (p.result_code != 0) return (p, null);
        return (new DbResult { result_code = 0, message = "OK" }, _notify.SendBillingReceipt(paymentId));
    }

    public DbResult MessageList(string? status, string? search, int page, int pageSize) => With(d => d.MessageList(new { status, search, page, page_size = pageSize }));
    public DbResult MessageMark(long outboxId, string status) => With(d => d.MessageMark(new { outbox_id = outboxId, status }));

    // ---- PDFs -----------------------------------------------------------------------------------------------------
    public PdfFile? ReceiptPdf(int tenantScope, long paymentId)
    {
        var p = With(d => d.PaymentGet(tenantScope, paymentId));
        if (p.result_code != 0 || p.data is not JObject d0) return null;
        return new PdfFile(SubscriptionPdf.Receipt(d0), $"Receipt-{d0["receipt_number"]}.pdf");
    }

    public PdfFile? InvoicePdf(int tenantScope, long invoiceId)
    {
        var r = With(d => d.InvoiceGet(tenantScope, invoiceId));
        if (r.result_code != 0 || r.data is not JObject d0) return null;
        d0.Remove("pay_token");
        return new PdfFile(SubscriptionPdf.Invoice(d0), $"Invoice-{d0["invoice_number"]}.pdf");
    }

    // ---- public pay link -------------------------------------------------------------------------------------------
    public DbResult PayLinkInfo(string token) => With(d => d.InvoiceByToken(token));
}
