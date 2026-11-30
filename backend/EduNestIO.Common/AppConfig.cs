using Microsoft.Extensions.Configuration;

namespace EduNestIO.Common;

/// <summary>
/// Central configuration holder, equivalent in spirit to the reference project's
/// SystemParamsDTO/AppSettings. Loaded once at startup from config/appsettings.json
/// and environment variables. Holds NO secrets in source; values are supplied at
/// runtime via configuration/environment.
/// </summary>
public static class AppConfig
{
    public static string DefaultConnectionString { get; private set; } = string.Empty;
    public static string Url { get; private set; } = "https://localhost:7001";
    public static int DbPoolSize { get; private set; } = 20;

    /// <summary>Named connection strings (supports multi-DB/tenant routing later).</summary>
    public static IReadOnlyDictionary<string, string> DbConnections { get; private set; }
        = new Dictionary<string, string>();

    public static string LogDirectory { get; private set; } = Path.Combine(AppContext.BaseDirectory, "logs");

    /// <summary>Public base URL of the web app; used to build pay links sent to guardians.</summary>
    public static string PublicWebUrl { get; private set; } = "http://localhost:4200";
    /// <summary>Public base URL of this API; used in WhatsApp links that download PDFs (receipts, salary slips, report cards).</summary>
    public static string PublicApiUrl { get; private set; } = "http://localhost:5022";
    /// <summary>True when ASPNETCORE_ENVIRONMENT is Production (the Mock payment gateway is then refused).</summary>
    public static bool IsProduction { get; set; }

    // WhatsApp delivery. Provider: Manual (default, staff tap a wa.me link) | Cloud (Meta WhatsApp Cloud API).
    public static string WhatsAppProvider { get; private set; } = "Manual";
    public static string WhatsAppPhoneNumberId { get; private set; } = string.Empty;
    public static string WhatsAppAccessToken { get; private set; } = string.Empty;
    public static string WhatsAppApiVersion { get; private set; } = "v21.0";
    public static string WhatsAppDefaultCountryCode { get; private set; } = "91";
    /// <summary>Approved template with ONE body variable. Needed for business-initiated messages outside the 24h window.</summary>
    public static string WhatsAppTemplateName { get; private set; } = string.Empty;
    public static string WhatsAppTemplateLanguage { get; private set; } = "en";

    // Online fee payments. Provider: Mock (development only) | Razorpay.
    public static string PaymentsProvider { get; private set; } = "Mock";
    public static string RazorpayKeyId { get; private set; } = string.Empty;
    public static string RazorpayKeySecret { get; private set; } = string.Empty;

    public static void LoadParameters(IConfiguration configuration)
    {
        DefaultConnectionString =
            configuration.GetConnectionString("Default")
            ?? Environment.GetEnvironmentVariable("EDUNESTIO_DB_CONNECTION")
            ?? throw new InvalidOperationException(
                "No database connection string configured. Set ConnectionStrings:Default or EDUNESTIO_DB_CONNECTION.");

        Url = configuration["App:Url"] ?? Url;
        if (int.TryParse(configuration["App:DbPoolSize"], out var pool)) DbPoolSize = pool;
        LogDirectory = configuration["App:LogDirectory"] ?? LogDirectory;
        PublicWebUrl = (configuration["App:PublicWebUrl"] ?? PublicWebUrl).TrimEnd('/');
        PublicApiUrl = (configuration["App:PublicApiUrl"] ?? PublicApiUrl).TrimEnd('/');

        WhatsAppProvider = configuration["WhatsApp:Provider"] ?? WhatsAppProvider;
        WhatsAppPhoneNumberId = configuration["WhatsApp:PhoneNumberId"] ?? string.Empty;
        WhatsAppAccessToken = configuration["WhatsApp:AccessToken"] ?? Environment.GetEnvironmentVariable("EDUNESTIO_WHATSAPP_TOKEN") ?? string.Empty;
        WhatsAppApiVersion = configuration["WhatsApp:ApiVersion"] ?? WhatsAppApiVersion;
        WhatsAppDefaultCountryCode = configuration["WhatsApp:DefaultCountryCode"] ?? WhatsAppDefaultCountryCode;
        WhatsAppTemplateName = configuration["WhatsApp:TemplateName"] ?? string.Empty;
        WhatsAppTemplateLanguage = configuration["WhatsApp:TemplateLanguage"] ?? WhatsAppTemplateLanguage;

        PaymentsProvider = configuration["Payments:Provider"] ?? PaymentsProvider;
        RazorpayKeyId = configuration["Payments:Razorpay:KeyId"] ?? string.Empty;
        RazorpayKeySecret = configuration["Payments:Razorpay:KeySecret"] ?? Environment.GetEnvironmentVariable("EDUNESTIO_RAZORPAY_SECRET") ?? string.Empty;

        var conns = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Default"] = DefaultConnectionString
        };
        foreach (var child in configuration.GetSection("ConnectionStrings").GetChildren())
        {
            if (!string.IsNullOrWhiteSpace(child.Value))
            {
                conns[child.Key] = child.Value;
            }
        }
        DbConnections = conns;
    }
}

