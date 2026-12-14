package com.tesda.ciicc.banking.backend.auth;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The IP/address budgets around the auth endpoints that the login limiter does
 * not cover: verification attempts, and the silent forgot-password limits.
 *
 * <p>Each key is a fixed window derived from the injected {@link Clock}, so a
 * test can move time deterministically. The map itself is a Caffeine cache with
 * a hard size cap and {@code expireAfterWrite}, so it is bounded and stale
 * buckets disappear even if the clock is moved backwards.</p>
 */
@Component
public class AuthRateLimiter {

    private static final Duration RETENTION = Duration.ofHours(2);

    private final OtpProperties properties;
    private final Clock clock;
    private final Cache<String, AtomicInteger> counters;

    public AuthRateLimiter(OtpProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        this.counters = Caffeine.newBuilder()
                .maximumSize(100_000)
                .expireAfterWrite(RETENTION)
                .build();
    }

    /**
     * 10 verification attempts per IP per minute by default.
     *
     * @throws RateLimitExceededException with the seconds until the window rolls
     */
    public void checkVerifyAllowed(String ip) {
        long now = clock.instant().getEpochSecond();
        String key = bucket("verify", ip, now, 60);
        int count = increment(key);
        if (count > properties.getVerifyPerIpPerMinute()) {
            long retryAfter = Math.max(1, 60 - (now % 60));
            throw new RateLimitExceededException(retryAfter,
                    "Too many verification attempts. Try again in " + retryAfter + " seconds.");
        }
    }

    /**
     * Counts one forgot-password request against both the address and the IP.
     * The request is still answered 202 when a limit trips; the caller only
     * audits the suppression.
     *
     * @return false when either budget is spent
     */
    public boolean allowForgot(String email, String ip) {
        long now = clock.instant().getEpochSecond();
        int emailCount = increment(bucket("forgot-email", normalize(email), now, 3600));
        int ipCount = increment(bucket("forgot-ip", ip, now, 3600));
        return emailCount <= properties.getForgotPerEmailPerHour()
                && ipCount <= properties.getForgotPerIpPerHour();
    }

    private int increment(String key) {
        return counters.get(key, ignored -> new AtomicInteger()).incrementAndGet();
    }

    private static String bucket(String scope, String key, long epochSeconds, long windowSeconds) {
        long window = epochSeconds / windowSeconds;
        return scope + '|' + (key == null ? "?" : key) + '|' + window;
    }

    private static String normalize(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }
}
