using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>School activities (events/notices) and the guardian WhatsApp message log.</summary>
public class CommunicationBL
{
    private static T With<T>(Func<CommunicationDA, T> f) { CommunicationDA? d = null; try { d = (CommunicationDA)GetDBObject(DAType.Communication)!; return f(d); } finally { ReleaseDBObject(d); } }
    private readonly NotificationBL _notify = new();

    public DbResult ActivitySave(int t, long actor, ActivityVO vo)
    {
        var p = JObject.FromObject(vo);
        p["ActorUserId"] = actor;
        return With(d => d.ActivitySave(t, p));
    }
    public DbResult ActivityList(int t, string? scope, string? type, string? search) => With(d => d.ActivityList(t, new { scope, type, search }));
    public DbResult ActivityDelete(int t, long id) => With(d => d.ActivityDelete(t, id));

    public (DbResult Result, SendSummary? Summary) ActivityNotify(int t, long actor, ActivityNotifyVO vo) => _notify.SendActivity(t, actor, vo);
    public SendSummary Announce(int t, long actor, AnnouncementVO vo) => _notify.SendAnnouncement(t, actor, vo);

    public DbResult OutboxList(int t, string? category, string? status, string? search, int page, int pageSize)
        => _notify.OutboxList(t, category, status, search, page, pageSize);
    public DbResult OutboxMark(int t, long id, string status) => _notify.OutboxMark(t, id, status);
    public DbResult OutboxRetry(int t, long id) => _notify.OutboxRetry(t, id);
}
