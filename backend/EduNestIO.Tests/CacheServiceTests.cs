using EduNestIO.Cache.Service;
using EduNestIO.Common.Security;
using Microsoft.Extensions.Logging.Abstractions;

namespace EduNestIO.Tests;

public class CacheServiceTests
{
    [Fact]
    public void NullCache_IsAlwaysMiss()
    {
        var c = new NullCacheService();
        c.Set("k", new UserContext { UserId = 1 }, TimeSpan.FromSeconds(5));
        Assert.Null(c.Get<UserContext>("k"));
        Assert.False(c.IsEnabled);
    }

    [Fact]
    public void RedisCache_Unreachable_FailsOpen()
    {
        // Nothing listens on this port: operations must not throw and must behave as misses.
        var opt = new EduNestCacheServiceOptions { Connection = "127.0.0.1:1", ConnectTimeoutMs = 200, CommandTimeoutMs = 200 };
        using var c = new RedisCacheService(opt, NullLogger<RedisCacheService>.Instance);
        c.Set("k", new UserContext { UserId = 1 }, TimeSpan.FromSeconds(5));
        Assert.Null(c.Get<UserContext>("k"));
        c.Remove("k");
        Assert.False(c.Ping());
    }

    [Fact]
    public void AuthBL_ServesSessionFromCache_WithoutTouchingDb()
    {
        // A cache hit must return before any DB access (no connection string is needed).
        var fake = new FakeCache(new UserContext { UserId = 7, TenantId = 3, Username = "u" });
        var ctx = new EduNestIO.WebServices.Business.AuthBL(fake, 30).ValidateToken("some-token");
        Assert.Equal(7, ctx!.UserId);
        Assert.StartsWith("session:", fake.LastKey);
        Assert.DoesNotContain("some-token", fake.LastKey);
    }

    private sealed class FakeCache(UserContext hit) : ICacheService
    {
        public string? LastKey;
        public bool IsEnabled => true;
        public T? Get<T>(string key) where T : class { LastKey = key; return hit as T; }
        public void Set<T>(string key, T value, TimeSpan ttl) where T : class { }
        public void Remove(string key) { }
        public bool Ping() => true;
    }
}
