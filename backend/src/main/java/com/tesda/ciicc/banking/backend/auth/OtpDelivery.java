package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;

import java.time.Instant;

/**
 * The only way an auth email leaves the application. Production uses SMTP;
 * tests and the e2e profile use an in-memory capture so no mail server is
 * needed.
 */
public interface OtpDelivery {

    /**
     * Sends the one-time code. Throws {@link MailDeliveryException} when the
     * message could not be handed to the mail server, so a login can answer 503
     * instead of pretending a code is on its way.
     */
    void sendCode(String email, OtpPurpose purpose, String code, Instant expiresAt);

    /** A plain notification: password changed, or a new admin sign-in. */
    void sendNotice(String email, String subject, String body);
}
