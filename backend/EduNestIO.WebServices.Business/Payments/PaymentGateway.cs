using System.Globalization;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using EduNestIO.Common;
using Newtonsoft.Json.Linq;

namespace EduNestIO.WebServices.Business.Payments;

public sealed record GatewayOrder(string ProviderOrderId, string Provider, string? PublicKey, bool TestMode);

/// <summary>
/// Online payment provider adapter. "Razorpay" talks to the real gateway and verifies
/// the HMAC-SHA256 signature of order|payment. "Mock" is a development-only gateway
/// (no money moves) and is refused when running in Production.
/// </summary>
public static class PaymentGateway
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };

    public static bool IsRazorpay => AppConfig.PaymentsProvider.Equals("Razorpay", StringComparison.OrdinalIgnoreCase);
    public static string ProviderName => IsRazorpay ? "Razorpay" : "Mock";

    /// <summary>Null when online payment can be used; otherwise the reason it cannot.</summary>
    public static string? Unavailable()
    {
        if (IsRazorpay)
            return string.IsNullOrWhiteSpace(AppConfig.RazorpayKeyId) || string.IsNullOrWhiteSpace(AppConfig.RazorpayKeySecret)
                ? "Online payments are not configured. Please contact the school office." : null;
        return AppConfig.IsProduction ? "Online payments are not configured. Please contact the school office." : null;
    }

    public static async Task<GatewayOrder> CreateOrderAsync(long orderId, decimal amount, string currency, string receiptPrefix = "fee")
    {
        if (!IsRazorpay)
            return new GatewayOrder($"mock_order_{orderId}_{Guid.NewGuid():N}"[..40], "Mock", null, true);

        var paise = (long)Math.Round(amount * 100m, MidpointRounding.AwayFromZero);
        var body = new JObject
        {
            ["amount"] = paise,
            ["currency"] = string.IsNullOrWhiteSpace(currency) ? "INR" : currency.ToUpperInvariant(),
            ["receipt"] = $"{receiptPrefix}_{orderId}",
            ["notes"] = new JObject { ["edunest_order_id"] = orderId.ToString(CultureInfo.InvariantCulture) }
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.razorpay.com/v1/orders")
        {
            Content = new StringContent(body.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json")
        };
        var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{AppConfig.RazorpayKeyId}:{AppConfig.RazorpayKeySecret}"));
        req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
        using var res = await Http.SendAsync(req).ConfigureAwait(false);
        var text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException("The payment gateway rejected the request. Please try again.");
        var id = JObject.Parse(text)["id"]?.ToString() ?? throw new InvalidOperationException("Gateway returned no order id.");
        return new GatewayOrder(id, "Razorpay", AppConfig.RazorpayKeyId, AppConfig.RazorpayKeyId.StartsWith("rzp_test", StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Verifies that the payment really belongs to the order we created.</summary>
    public static bool Verify(string? providerOrderId, string? providerPaymentId, string? signature)
    {
        if (string.IsNullOrWhiteSpace(providerOrderId) || string.IsNullOrWhiteSpace(providerPaymentId)) return false;
        if (!IsRazorpay)
            return providerOrderId.StartsWith("mock_order_", StringComparison.Ordinal) && providerPaymentId.StartsWith("mock_pay_", StringComparison.Ordinal);

        if (string.IsNullOrWhiteSpace(signature)) return false;
        using var h = new HMACSHA256(Encoding.UTF8.GetBytes(AppConfig.RazorpayKeySecret));
        var expected = Convert.ToHexString(h.ComputeHash(Encoding.UTF8.GetBytes($"{providerOrderId}|{providerPaymentId}"))).ToLowerInvariant();
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant()));
    }
}
