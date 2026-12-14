package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.support.MutableClock;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AuthRateLimiterTest {

    private static final Instant START = Instant.parse("2026-10-27T08:00:00Z");

    private final OtpProperties properties = new OtpProperties();
    private final MutableClock clock = new MutableClock(START);
    private final AuthRateLimiter limiter = new AuthRateLimiter(properties, clock);

    @Test
    void verificationIsCappedPerIpPerMinuteAndRecoversWithTheWindow() {
        properties.setVerifyPerIpPerMinute(2);
        limiter.checkVerifyAllowed("203.0.113.7");
        limiter.checkVerifyAllowed("203.0.113.7");

        RateLimitExceededException limited = assertThrows(RateLimitExceededException.class,
                () -> limiter.checkVerifyAllowed("203.0.113.7"));
        assertEquals(60, limited.getRetryAfterSeconds());
        // Another address still has its own budget.
        limiter.checkVerifyAllowed("203.0.113.8");

        clock.advance(Duration.ofSeconds(60));
        limiter.checkVerifyAllowed("203.0.113.7");
    }

    @Test
    void aForgotPasswordRequestIsCountedAgainstTheAddress() {
        properties.setForgotPerEmailPerHour(3);
        properties.setForgotPerIpPerHour(100);

        assertTrue(limiter.allowForgot("a@example.test", "203.0.113.7"));
        assertTrue(limiter.allowForgot("A@Example.Test", "203.0.113.8"));
        assertTrue(limiter.allowForgot("a@example.test", "203.0.113.9"));
        // The fourth request for that address is refused, whatever the IP; the
        // address comparison is case-insensitive.
        assertFalse(limiter.allowForgot(" a@example.test ", "203.0.113.10"));
        // A different address is unaffected.
        assertTrue(limiter.allowForgot("b@example.test", "203.0.113.11"));
    }

    @Test
    void aForgotPasswordRequestIsAlsoCountedAgainstTheIp() {
        properties.setForgotPerEmailPerHour(100);
        properties.setForgotPerIpPerHour(2);

        assertTrue(limiter.allowForgot("a@example.test", "203.0.113.7"));
        assertTrue(limiter.allowForgot("b@example.test", "203.0.113.7"));
        assertFalse(limiter.allowForgot("c@example.test", "203.0.113.7"));
        assertTrue(limiter.allowForgot("c@example.test", "203.0.113.8"));

        clock.advance(Duration.ofHours(1));
        assertTrue(limiter.allowForgot("c@example.test", "203.0.113.7"));
    }
}
