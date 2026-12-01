using EduNestIO.Common.Logging;
using EduNestIO.WebServices.Business;
namespace EduNestIO.WebServices.RestAPI.Services;

/// <summary>
/// Runs the billing engine periodically: updates subscription status (Active/Grace/Expired), issues invoices ahead of
/// expiry, creates owner/school notifications and sends the WhatsApp reminders. Safe to run repeatedly: every
/// notification is de-duplicated in the database. Disable with Billing:SchedulerEnabled=false.
/// </summary>
public sealed class BillingScheduler : BackgroundService
{
    private readonly TimeSpan _interval;
    public BillingScheduler(IConfiguration config)
        => _interval = TimeSpan.FromMinutes(Math.Max(1, config.GetValue("Billing:RefreshMinutes", 30)));

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(TimeSpan.FromSeconds(20), stoppingToken); } catch (OperationCanceledException) { return; }
        while (!stoppingToken.IsCancellationRequested)
        {
            try { new BillingBL().RunRefresh(); }
            catch (Exception ex)
            {
                LogWriter.WriteLog(new LogDTO { FunctionName = nameof(ExecuteAsync), ClassName = nameof(BillingScheduler),
                    LogStringLevel = LoggingLevel.Exceptional, ExceptionString = ex.Message, StackTrace = ex.StackTrace, Message = "Billing refresh failed." });
            }
            try { await Task.Delay(_interval, stoppingToken); } catch (OperationCanceledException) { return; }
        }
    }
}
