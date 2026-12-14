package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * In-memory mail for the {@code test} and {@code e2e} profiles. It lets a test
 * read the code exactly the way a person would read their inbox, without
 * weakening the application: this bean does not exist in production.
 */
@Component
@Profile({"test", "e2e"})
public class CapturingOtpDelivery implements OtpDelivery {

    public record SentCode(String email, OtpPurpose purpose, String code, Instant sentAt, Instant expiresAt) {
    }

    public record SentNotice(String email, String subject, String body) {
    }

    private final Map<String, List<SentCode>> codes = new ConcurrentHashMap<>();
    private final Map<String, List<SentNotice>> notices = new ConcurrentHashMap<>();
    private final List<SentCode> allCodes = new CopyOnWriteArrayList<>();

    @Override
    public void sendCode(String email, OtpPurpose purpose, String code, Instant expiresAt) {
        String key = key(email);
        SentCode sent = new SentCode(key, purpose, code, Instant.now(), expiresAt);
        codes.computeIfAbsent(key, ignored -> new CopyOnWriteArrayList<>()).add(sent);
        allCodes.add(sent);
    }

    @Override
    public void sendNotice(String email, String subject, String body) {
        String key = key(email);
        notices.computeIfAbsent(key, ignored -> new CopyOnWriteArrayList<>())
                .add(new SentNotice(key, subject, body));
    }

    /** The newest code sent to that address, if any. */
    public Optional<SentCode> latest(String email) {
        List<SentCode> sent = codes.get(key(email));
        if (sent == null || sent.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(sent.get(sent.size() - 1));
    }

    public String latestCode(String email) {
        return latest(email)
                .orElseThrow(() -> new IllegalStateException("No code was sent to " + email))
                .code();
    }

    /**
     * The newest code anywhere. Test helpers use it when the address is not
     * known to them (for example the admin created from ADMIN_EMAIL); the
     * tests run sequentially, so the code just mailed is the last one.
     */
    public Optional<SentCode> latest() {
        return allCodes.isEmpty()
                ? Optional.empty()
                : Optional.of(allCodes.get(allCodes.size() - 1));
    }

    public String latestCode() {
        return latest()
                .orElseThrow(() -> new IllegalStateException("No code was sent yet"))
                .code();
    }

    public List<SentNotice> notices(String email) {
        return List.copyOf(notices.getOrDefault(key(email), List.of()));
    }

    public void clear() {
        codes.clear();
        notices.clear();
        allCodes.clear();
    }

    private static String key(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }
}
