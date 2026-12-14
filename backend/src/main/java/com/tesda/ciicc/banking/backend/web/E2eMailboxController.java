package com.tesda.ciicc.banking.backend.web;

import com.tesda.ciicc.banking.backend.auth.CapturingOtpDelivery;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * Playwright's inbox. This controller is a bean ONLY under the {@code e2e}
 * profile, and {@code E2eProfileGuard} refuses to start with e2e and prod
 * active together, so the endpoint cannot exist in a real deployment.
 */
@RestController
@Profile("e2e")
public class E2eMailboxController {

    public record MailboxCode(String email, String purpose, String code, Instant expiresAt) {
    }

    private final CapturingOtpDelivery mailbox;

    public E2eMailboxController(CapturingOtpDelivery mailbox) {
        this.mailbox = mailbox;
    }

    @GetMapping("/__e2e/mailbox/{email}/latest")
    public ResponseEntity<MailboxCode> latest(@PathVariable String email) {
        return mailbox.latest(email)
                .map(sent -> ResponseEntity.ok(new MailboxCode(sent.email(), sent.purpose().name(),
                        sent.code(), sent.expiresAt())))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
