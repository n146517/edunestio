using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using EduNestIO.Common;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace EduNestIO.WebServices.Business.Messaging;

public readonly record struct SendResult(bool Ok, string? ProviderRef, string? Error);

/// <summary>
/// Sends WhatsApp messages through the Meta WhatsApp Cloud API when configured
/// (WhatsApp:Provider = Cloud). With the default provider "Manual" nothing is sent
/// from the server: messages stay Pending in the outbox and staff open them in
/// WhatsApp with one tap (wa.me link) from the Communication screen.
/// </summary>
public static class WhatsAppSender
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };

    public static bool IsAutomatic =>
        AppConfig.WhatsAppProvider.Equals("Cloud", StringComparison.OrdinalIgnoreCase)
        && !string.IsNullOrWhiteSpace(AppConfig.WhatsAppPhoneNumberId)
        && !string.IsNullOrWhiteSpace(AppConfig.WhatsAppAccessToken);

    /// <summary>Returns digits-only international number (no +), or null when it cannot be a valid number.</summary>
    public static string? NormalizePhone(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var digits = Regex.Replace(raw, @"\D", "");
        if (digits.StartsWith("00")) digits = digits[2..];
        var cc = Regex.Replace(AppConfig.WhatsAppDefaultCountryCode ?? "", @"\D", "");
        if (digits.Length == 10 && cc.Length > 0) digits = cc + digits;
        else if (digits.Length == 11 && digits.StartsWith('0') && cc.Length > 0) digits = cc + digits[1..];
        return digits.Length is >= 11 and <= 15 ? digits : null;
    }

    public static async Task<SendResult> SendAsync(string phone, string body)
    {
        try
        {
            var url = $"https://graph.facebook.com/{AppConfig.WhatsAppApiVersion}/{AppConfig.WhatsAppPhoneNumberId}/messages";
            JObject payload;
            if (!string.IsNullOrWhiteSpace(AppConfig.WhatsAppTemplateName))
            {
                // Template parameters may not contain new lines or long runs of spaces.
                var flat = Regex.Replace(body.Replace("\r", "").Replace("\n", " | "), @"\s{4,}", "   ");
                if (flat.Length > 1000) flat = flat[..1000];
                payload = new JObject
                {
                    ["messaging_product"] = "whatsapp",
                    ["to"] = phone,
                    ["type"] = "template",
                    ["template"] = new JObject
                    {
                        ["name"] = AppConfig.WhatsAppTemplateName,
                        ["language"] = new JObject { ["code"] = AppConfig.WhatsAppTemplateLanguage },
                        ["components"] = new JArray(new JObject
                        {
                            ["type"] = "body",
                            ["parameters"] = new JArray(new JObject { ["type"] = "text", ["text"] = flat })
                        })
                    }
                };
            }
            else
            {
                payload = new JObject
                {
                    ["messaging_product"] = "whatsapp",
                    ["to"] = phone,
                    ["type"] = "text",
                    ["text"] = new JObject { ["preview_url"] = true, ["body"] = body }
                };
            }

            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(payload.ToString(Formatting.None), Encoding.UTF8, "application/json")
            };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", AppConfig.WhatsAppAccessToken);
            using var res = await Http.SendAsync(req).ConfigureAwait(false);
            var text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
            if (res.IsSuccessStatusCode)
            {
                var id = JObject.Parse(text)["messages"]?[0]?["id"]?.ToString();
                return new SendResult(true, id, null);
            }
            var err = TryParse(text)?["error"]?["message"]?.ToString() ?? $"HTTP {(int)res.StatusCode}";
            return new SendResult(false, null, err);
        }
        catch (Exception ex)
        {
            return new SendResult(false, null, ex.Message);
        }
    }

    /// <summary>
    /// Sends a PDF as a WhatsApp document (uploads it to the Cloud API first). Free-form documents are only
    /// delivered inside the 24-hour customer window; callers fall back to a text message with a download link.
    /// </summary>
    public static async Task<SendResult> SendDocumentAsync(string phone, byte[] pdf, string fileName, string caption)
    {
        try
        {
            using var form = new MultipartFormDataContent();
            form.Add(new StringContent("whatsapp"), "messaging_product");
            form.Add(new StringContent("application/pdf"), "type");
            var file = new ByteArrayContent(pdf);
            file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
            form.Add(file, "file", fileName);
            using var up = new HttpRequestMessage(HttpMethod.Post, $"https://graph.facebook.com/{AppConfig.WhatsAppApiVersion}/{AppConfig.WhatsAppPhoneNumberId}/media") { Content = form };
            up.Headers.Authorization = new AuthenticationHeaderValue("Bearer", AppConfig.WhatsAppAccessToken);
            using var upRes = await Http.SendAsync(up).ConfigureAwait(false);
            var upText = await upRes.Content.ReadAsStringAsync().ConfigureAwait(false);
            if (!upRes.IsSuccessStatusCode) return new SendResult(false, null, TryParse(upText)?["error"]?["message"]?.ToString() ?? $"Upload failed (HTTP {(int)upRes.StatusCode})");
            var mediaId = TryParse(upText)?["id"]?.ToString();
            if (string.IsNullOrEmpty(mediaId)) return new SendResult(false, null, "Upload returned no media id");

            var payload = new JObject
            {
                ["messaging_product"] = "whatsapp", ["to"] = phone, ["type"] = "document",
                ["document"] = new JObject { ["id"] = mediaId, ["filename"] = fileName, ["caption"] = caption.Length > 1000 ? caption[..1000] : caption }
            };
            using var req = new HttpRequestMessage(HttpMethod.Post, $"https://graph.facebook.com/{AppConfig.WhatsAppApiVersion}/{AppConfig.WhatsAppPhoneNumberId}/messages")
            { Content = new StringContent(payload.ToString(Formatting.None), Encoding.UTF8, "application/json") };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", AppConfig.WhatsAppAccessToken);
            using var res = await Http.SendAsync(req).ConfigureAwait(false);
            var text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
            if (res.IsSuccessStatusCode) return new SendResult(true, TryParse(text)?["messages"]?[0]?["id"]?.ToString(), null);
            return new SendResult(false, null, TryParse(text)?["error"]?["message"]?.ToString() ?? $"HTTP {(int)res.StatusCode}");
        }
        catch (Exception ex) { return new SendResult(false, null, ex.Message); }
    }

    private static JObject? TryParse(string s)
    {
        try { return JObject.Parse(s); } catch { return null; }
    }
}
