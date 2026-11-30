namespace EduNestIO.Cache.Service;

/// <summary>
/// Cache contract used by the Business layer. Implementations never throw: a cache
/// failure is a cache miss, so the database stays the source of truth.
/// </summary>
public interface ICacheService
{
    /// <summary>True when a real backing store (Redis) is in use.</summary>
    bool IsEnabled { get; }

    T? Get<T>(string key) where T : class;

    void Set<T>(string key, T value, TimeSpan ttl) where T : class;

    void Remove(string key);

    /// <summary>Round-trips to the store; used by the status endpoint.</summary>
    bool Ping();
}