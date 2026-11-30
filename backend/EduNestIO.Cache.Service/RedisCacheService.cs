using Microsoft.Extensions.Logging;
using Newtonsoft.Json;
using StackExchange.Redis;

namespace EduNestIO.Cache.Service;

/// <summary>
/// Redis-backed cache. Fail-open: connection errors and timeouts are logged and
/// treated as misses. The multiplexer connects lazily on first use and reconnects
/// in the background, so an unavailable Redis never blocks application startup.
/// </summary>
public sealed class RedisCacheService : ICacheService, IDisposable
{
    private readonly Lazy<ConnectionMultiplexer> _mux;
    private readonly string _prefix;
    private readonly ILogger<RedisCacheService> _log;

    public RedisCacheService(EduNestCacheServiceOptions options, ILogger<RedisCacheService> log)
    {
        _log = log;
        _prefix = options.InstanceName.TrimEnd(':') + ":";
        _mux = new Lazy<ConnectionMultiplexer>(() =>
        {
            var o = ConfigurationOptions.Parse(options.Connection!);
            o.AbortOnConnectFail = false;
            o.ConnectTimeout = options.ConnectTimeoutMs;
            o.SyncTimeout = options.CommandTimeoutMs;
            o.AsyncTimeout = options.CommandTimeoutMs;
            o.ClientName = "edunestio-api";
            return ConnectionMultiplexer.Connect(o);
        });
    }

    public bool IsEnabled => true;

    public T? Get<T>(string key) where T : class
    {
        try
        {
            var v = _mux.Value.GetDatabase().StringGet(_prefix + key);
            return v.IsNullOrEmpty ? null : JsonConvert.DeserializeObject<T>(v.ToString());
        }
        catch (Exception ex) { Fail(nameof(Get), ex); return null; }
    }

    public void Set<T>(string key, T value, TimeSpan ttl) where T : class
    {
        try
        {
            _mux.Value.GetDatabase().StringSet(_prefix + key, JsonConvert.SerializeObject(value), ttl, flags: CommandFlags.FireAndForget);
        }
        catch (Exception ex) { Fail(nameof(Set), ex); }
    }

    public void Remove(string key)
    {
        try { _mux.Value.GetDatabase().KeyDelete(_prefix + key, CommandFlags.FireAndForget); }
        catch (Exception ex) { Fail(nameof(Remove), ex); }
    }

    public bool Ping()
    {
        try { _mux.Value.GetDatabase().Ping(); return true; }
        catch (Exception ex) { Fail(nameof(Ping), ex); return false; }
    }

    public void Dispose()
    {
        if (_mux.IsValueCreated) _mux.Value.Dispose();
    }

    private void Fail(string op, Exception ex) =>
        _log.LogWarning("Redis {Operation} failed ({Error}); treating as cache miss.", op, ex.Message);
}