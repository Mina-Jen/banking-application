package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.concurrent.Executor;

/**
 * Wraps {@link OtpDelivery} with the two delivery styles the flows need:
 * synchronous for sign-in (a 503 must mean the code was not sent) and an
 * asynchronous, bounded executor for forgot-password and notifications (the
 * response time must not reveal whether an address exists).
 */
@Service
public class OtpMailer {

    private static final Logger log = LoggerFactory.getLogger(OtpMailer.class);

    private final OtpDelivery delivery;
    private final Executor executor;

    public OtpMailer(OtpDelivery delivery, @Qualifier("authMailExecutor") Executor executor) {
        this.delivery = delivery;
        this.executor = executor;
    }

    /** Sends now and lets a failure reach the caller, which turns it into a 503. */
    public void sendCodeNow(String email, OtpPurpose purpose, String code, Instant expiresAt) {
        delivery.sendCode(email, purpose, code, expiresAt);
    }

    /** Sends off the request thread; a failure is logged with the address masked. */
    public void sendCodeLater(String email, OtpPurpose purpose, String code, Instant expiresAt) {
        submit(() -> delivery.sendCode(email, purpose, code, expiresAt),
                "code to " + Emails.mask(email));
    }

    public void sendNoticeLater(String email, String subject, String body) {
        submit(() -> delivery.sendNotice(email, subject, body),
                "notice to " + Emails.mask(email));
    }

    private void submit(Runnable task, String what) {
        try {
            executor.execute(() -> {
                try {
                    task.run();
                } catch (RuntimeException failure) {
                    log.warn("Could not send {}: {}", what, failure.getMessage());
                }
            });
        } catch (TaskRejectedException queueFull) {
            // The queue is bounded on purpose; dropping a notification is
            // better than making an unrelated request wait behind it.
            log.warn("Mail queue is full; dropped {}", what);
        }
    }
}
