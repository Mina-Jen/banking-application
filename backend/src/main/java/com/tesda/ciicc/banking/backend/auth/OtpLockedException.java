package com.tesda.ciicc.banking.backend.auth;

/**
 * The challenge used all of its attempts or resends. It stays dead until it
 * expires; the caller has to start a new sign-in or reset request.
 */
public class OtpLockedException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final long retryAfterSeconds;

    public OtpLockedException(long retryAfterSeconds, String message) {
        super(message);
        this.retryAfterSeconds = Math.max(1, retryAfterSeconds);
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
