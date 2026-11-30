namespace EduNestIO.Cache.Service;

public class EduNestCacheServiceOptions
{
    /// <summary>Redis connection string. Empty = caching disabled (NullCacheService).</summary>
    public string? Connection { get; set; }

    /// <summary>Prefix for every key, so several apps/environments can share one Redis.</summary>
    public string InstanceName { get; set; } = "edunestio";

    /// <summary>Redis command timeout in milliseconds. Short on purpose: Redis must never slow the API down.</summary>
    public int CommandTimeoutMs { get; set; } = 300;

    public int ConnectTimeoutMs { get; set; } = 2000;

    /// <summary>Max staleness of a cached session (role/permission/revocation changes made directly in the DB). 0 disables session caching.</summary>
    public int SessionCacheSeconds { get; set; } = 30;
}