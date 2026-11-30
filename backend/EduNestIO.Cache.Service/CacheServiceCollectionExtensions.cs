using Microsoft.Extensions.DependencyInjection;

namespace EduNestIO.Cache.Service;

public static class CacheServiceCollectionExtensions
{
    /// <summary>
    /// Registers <see cref="ICacheService"/> as a singleton: Redis when
    /// <see cref="EduNestCacheServiceOptions.Connection"/> is set, otherwise a no-op cache.
    /// </summary>
    public static IServiceCollection AddEduNestCacheService(
        this IServiceCollection services,
        Action<EduNestCacheServiceOptions> configure)
    {
        ArgumentNullException.ThrowIfNull(configure);
        var options = new EduNestCacheServiceOptions();
        configure(options);
        services.AddSingleton(options);

        if (string.IsNullOrWhiteSpace(options.Connection))
            services.AddSingleton<ICacheService, NullCacheService>();
        else
            services.AddSingleton<ICacheService, RedisCacheService>();
        return services;
    }
}