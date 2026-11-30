namespace EduNestIO.Cache.Service;

/// <summary>Used when Redis is not configured. Every read is a miss.</summary>
public sealed class NullCacheService : ICacheService
{
    public bool IsEnabled => false;
    public T? Get<T>(string key) where T : class => null;
    public void Set<T>(string key, T value, TimeSpan ttl) where T : class { }
    public void Remove(string key) { }
    public bool Ping() => false;
}