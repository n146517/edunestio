using EduNestIO.Common.DTOs;
using EduNestIO.WebServices.DataAccess;
using Newtonsoft.Json.Linq;
using static EduNestIO.WebServices.Business.DBManagerDA;

namespace EduNestIO.WebServices.Business;

/// <summary>Holiday calendar. Creating/cancelling can notify everyone (in-app + WhatsApp to guardians and staff).</summary>
public class HolidayBL
{
    private static T With<T>(Func<CommunicationDA, T> f) { CommunicationDA? d = null; try { d = (CommunicationDA)GetDBObject(DAType.Communication)!; return f(d); } finally { ReleaseDBObject(d); } }
    private readonly NotificationBL _notify = new();

    public DbResult List(int t, int? year, string? from, string? to, string? audience, bool upcoming, int? limit)
        => With(d => d.HolidayList(t, new { year, from, to, audience, upcoming, limit }));

    public (DbResult Result, SendSummary? Summary) Save(int t, long actor, HolidayVO vo)
    {
        var p = JObject.FromObject(vo);
        p["StartDate"] = vo.StartDate.ToString("yyyy-MM-dd");
        p["EndDate"] = (vo.EndDate ?? vo.StartDate).ToString("yyyy-MM-dd");
        p["ActorUserId"] = actor;
        var r = With(d => d.HolidaySave(t, p));
        if (r.result_code != 0 || !vo.Notify || r.data?["holiday"] is not JObject h) return (r, null);
        return (r, _notify.BroadcastHoliday(t, actor, h, cancelled: false));
    }

    public (DbResult Result, SendSummary? Summary) Delete(int t, long actor, long id, bool notify)
    {
        var r = With(d => d.HolidayDelete(t, id, notify));
        if (r.result_code != 0 || !notify || r.data?["holiday"] is not JObject h) return (r, null);
        return (r, _notify.BroadcastHoliday(t, actor, h, cancelled: true));
    }
}