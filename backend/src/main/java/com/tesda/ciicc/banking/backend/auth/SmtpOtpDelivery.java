package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/**
 * Production delivery through Spring Mail. Point {@code MAIL_HOST} at Mailpit
 * locally, or at a transactional mail provider in a real deployment.
 */
@Component
@Profile("!test & !e2e")
public class SmtpOtpDelivery implements OtpDelivery {

    private static final DateTimeFormatter TIME =
            DateTimeFormatter.ofPattern("HH:mm 'UTC'").withZone(ZoneOffset.UTC);

    private final JavaMailSender mail;
    private final String from;

    public SmtpOtpDelivery(JavaMailSender mail,
                           @Value("${app.auth.mail.from:no-reply@sinag.local}") String from) {
        this.mail = mail;
        this.from = from;
    }

    @Override
    public void sendCode(String email, OtpPurpose purpose, String code, Instant expiresAt) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject(subjectFor(purpose));
        message.setText("Your Sinag code is " + code + ".\n\n"
                + "It expires at " + TIME.format(expiresAt) + ".\n"
                + "If this wasn't you, you can ignore this email.\n\n"
                + "Sinag");
        send(message);
    }

    @Override
    public void sendNotice(String email, String subject, String body) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject(subject);
        message.setText(body + "\n\nSinag");
        send(message);
    }

    private void send(SimpleMailMessage message) {
        try {
            mail.send(message);
        } catch (MailException failure) {
            throw new MailDeliveryException("Could not send the auth email.", failure);
        }
    }

    private static String subjectFor(OtpPurpose purpose) {
        return switch (purpose) {
            case LOGIN -> "Your Sinag sign-in code";
            case EMAIL_VERIFY -> "Verify your email for Sinag";
            case PASSWORD_RESET -> "Reset your Sinag password";
        };
    }

    /** Only used to keep the expiry wording honest in a manual smoke test. */
    static String readableTtl(Instant expiresAt, Instant now) {
        long minutes = Math.max(1, Duration.between(now, expiresAt).toMinutes());
        return minutes + " minutes";
    }
}
