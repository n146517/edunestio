using EduNestIO.Common.DTOs;
using EduNestIO.Common.Logging;
using EduNestIO.WebServices.Business.Payments;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Business logic for the Fees & Finance module (staff, student portal and public pay links).</summary>
public class FeeBL
{
    private static FeeDA Da() => (FeeDA)GetDBObject(DAType.Fee)!;
    private static T With<T>(Func<FeeDA, T> f) { FeeDA? d = null; try { d = Da(); return f(d); } finally { ReleaseDBObject(d); } }
    private readonly NotificationBL _notify = new();

    private static JObject WithActor(object vo, long actorUserId)
    {
        var o = JObject.FromObject(vo);
        o["ActorUserId"] = actorUserId;
        return o;
    }

    public DbResult FeeHeadSave(int t, FeeHeadVO vo) => With(d => d.FeeHeadSave(t, vo));
    public DbResult FeeHeadList(int t) => With(d => d.FeeHeadList(t));

    public DbResult FeeStructureSave(int t, FeeStructureVO vo) => With(d => d.FeeStructureSave(t, vo));
    public DbResult FeeStructureList(int t) => With(d => d.FeeStructureList(t));
    public DbResult FeeStructureDelete(int t, long id) => With(d => d.FeeStructureDelete(t, id));

    public DbResult FeeAssign(int t, long actor, FeeAssignVO vo) => With(d => d.FeeAssign(t, WithActor(vo, actor)));
    public DbResult AssignmentUpdate(int t, FeeAssignmentUpdateVO vo) => With(d => d.AssignmentUpdate(t, vo));
    public DbResult AssignmentDelete(int t, long id) => With(d => d.AssignmentDelete(t, id));
    public DbResult Generate(int t, long actor, FeeGenerateVO vo) => With(d => d.Generate(t, WithActor(vo, actor)));
    public DbResult Ledger(int t, long studentId) => With(d => d.Ledger(t, studentId));

    /// <summary>Records a cash/card/cheque payment and tells the guardian on WhatsApp.</summary>
    public DbResult PaymentRecord(int t, long actor, PaymentVO vo)
    {
        var r = With(d => d.PaymentRecord(t, WithActor(vo, actor)));
        NotifyPayment(t, actor, r);
        return r;
    }
    public DbResult PaymentReverse(int t, long actor, PaymentReverseVO vo) => With(d => d.PaymentReverse(t, WithActor(vo, actor)));
    public DbResult PaymentList(int t, string? search, string? mode, string? from, string? to, string? state, int page, int pageSize)
        => With(d => d.PaymentList(t, new { search, mode, from, to, state, page, page_size = pageSize }));
    public DbResult PaymentByStudent(int t, long studentId) => With(d => d.PaymentByStudent(t, studentId));
    public DbResult PaymentGet(int t, long paymentId) => With(d => d.PaymentGet(t, paymentId));

    public DbResult Defaulters(int t, long? classId) => With(d => d.Defaulters(t, classId));
    public DbResult Collection(int t, string? from, string? to) => With(d => d.Collection(t, from, to));
    public DbResult Overview(int t) => With(d => d.Overview(t));
    public DbResult StudentSearch(int t, string? search, long? classId) => With(d => d.StudentSearch(t, search, classId));

    public SendSummary SendReminders(int t, long actor, IEnumerable<long> studentIds) => _notify.SendFeeReminders(t, actor, studentIds);

    // ---- online payment ---------------------------------------------------------------
    public DbResult OnlineCreateOrder(int t, long studentId, long? actorUserId, decimal? amount, string source)
    {
        var unavailable = PaymentGateway.Unavailable();
        if (unavailable is not null) return new DbResult { result_code = 3, message = unavailable };

        var created = With(d => d.OrderCreate(t, new
        {
            student_id = studentId, amount, provider = PaymentGateway.ProviderName, source, created_by = actorUserId
        }));
        if (created.result_code != 0 || created.data is null) return created;

        var orderId = created.data["order_id"]!.Value<long>();
        var amt = created.data["amount"]!.Value<decimal>();
        var currency = created.data["currency_code"]?.ToString() ?? "";
        GatewayOrder go;
        try { go = PaymentGateway.CreateOrderAsync(orderId, amt, currency).GetAwaiter().GetResult(); }
        catch (Exception ex)
        {
            LogWriter.WriteLog(new LogDTO { FunctionName = nameof(OnlineCreateOrder), ClassName = nameof(FeeBL),
                LogStringLevel = LoggingLevel.Exceptional, ExceptionString = ex.Message, StackTrace = ex.StackTrace });
            return new DbResult { result_code = 1, message = "Could not start the payment. Please try again." };
        }
        With(d => d.OrderAttach(t, orderId, go.ProviderOrderId));

        return new DbResult
        {
            result_code = 0,
            message = "Order created",
            data = new JObject
            {
                ["order_id"] = orderId, ["provider"] = go.Provider, ["provider_order_id"] = go.ProviderOrderId,
                ["key_id"] = go.PublicKey, ["test_mode"] = go.TestMode, ["amount"] = amt, ["currency"] = currency,
                ["student_name"] = created.data["student_name"], ["school_name"] = created.data["school_name"]
            }
        };
    }

    /// <summary>Verifies the gateway callback and books the receipt (once). The order must belong to the student.</summary>
    public DbResult OnlineVerify(int t, long studentId, OnlineVerifyVO vo)
    {
        var o = With(d => d.OrderGet(t, vo.OrderId));
        if (o.result_code != 0 || o.data is null) return o;
        if (o.data["student_id"]!.Value<long>() != studentId)
            return new DbResult { result_code = 4, message = "Order not found" };

        if (o.data["status"]?.ToString() != "Paid")
        {
            var providerOrderId = o.data["provider_order_id"]?.ToString();
            if (!PaymentGateway.Verify(providerOrderId, vo.ProviderPaymentId, vo.Signature))
                return new DbResult { result_code = 3, message = "Payment could not be verified. If money was deducted it will be reconciled by the school." };
        }

        var done = With(d => d.OrderComplete(t, vo.OrderId, vo.ProviderPaymentId));
        if (done.result_code == 0 && done.data?["already"]?.Value<bool>() == false)
            _notify.NotifyPaymentAsync(t, 0, done.data["payment_id"]!.Value<long>());
        return done;
    }

    // ---- public pay link (guardian, no login) -----------------------------------------
    public DbResult PayLinkInfo(string token) => With(d => d.PayLinkInfo(token));

    public DbResult PublicCreateOrder(string token, decimal? amount)
    {
        var info = PayLinkInfo(token);
        if (info.result_code != 0 || info.data is null) return info;
        return OnlineCreateOrder(info.data["tenant_id"]!.Value<int>(), info.data["student_id"]!.Value<long>(), null, amount, "PayLink");
    }

    public DbResult PublicVerify(string token, OnlineVerifyVO vo)
    {
        var info = PayLinkInfo(token);
        if (info.result_code != 0 || info.data is null) return info;
        return OnlineVerify(info.data["tenant_id"]!.Value<int>(), info.data["student_id"]!.Value<long>(), vo);
    }

    /// <summary>Receipt of a payment made through the pay link (must belong to the link's student).</summary>
    public DbResult PublicReceipt(string token, long paymentId)
    {
        var info = PayLinkInfo(token);
        if (info.result_code != 0 || info.data is null) return info;
        var r = PaymentGet(info.data["tenant_id"]!.Value<int>(), paymentId);
        if (r.result_code == 0 && r.data?["student_id"]?.Value<long>() != info.data["student_id"]!.Value<long>())
            return new DbResult { result_code = 4, message = "Receipt not found" };
        return r;
    }

    private void NotifyPayment(int t, long actor, DbResult r)
    {
        if (r.result_code == 0 && r.data?["payment_id"] is { } id)
            _notify.NotifyPaymentAsync(t, actor, id.Value<long>());
    }
}
