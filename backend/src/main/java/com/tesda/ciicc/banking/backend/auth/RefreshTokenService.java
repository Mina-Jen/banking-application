package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.RefreshToken;
import com.tesda.ciicc.banking.backend.repository.RefreshTokenRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * Issues, rotates and revokes the opaque refresh tokens. Rotation is the
 * default: every refresh invalidates the token just used and returns a new one.
 * If a revoked token is presented again, the whole family is revoked, because
 * that pattern means the token was stolen (or the client replayed it).
 */
@Service
public class RefreshTokenService {

    public record Issued(String rawToken, Instant expiresAt) {
    }

    public enum RotationStatus {
        ROTATED,
        INVALID,
        REUSED
    }

    public record Rotation(RotationStatus status, int userId, Issued issued) {
        static Rotation invalid() {
            return new Rotation(RotationStatus.INVALID, 0, null);
        }
    }

    private final RefreshTokenRepository tokens;
    private final OtpHasher hasher;
    private final Clock clock;
    private final Duration ttl;

    public RefreshTokenService(RefreshTokenRepository tokens, OtpHasher hasher, Clock clock,
                               @Value("${app.auth.refresh-token-days:7}") long ttlDays) {
        this.tokens = tokens;
        this.hasher = hasher;
        this.clock = clock;
        this.ttl = Duration.ofDays(ttlDays);
    }

    /** A brand-new family, created by a successful password + OTP sign-in. */
    @Transactional
    public Issued issue(int userId) {
        return issue(userId, UUID.randomUUID().toString(), clock.instant());
    }

    private Issued issue(int userId, String familyId, Instant now) {
        String raw = hasher.newRefreshToken();
        Instant expiresAt = now.plus(ttl);
        tokens.save(new RefreshToken(userId, hasher.sha256Hex(raw), familyId, now, expiresAt));
        return new Issued(raw, expiresAt);
    }

    /**
     * Exchanges one token for the next in its family. A revoked token is a
     * reuse signal, so the family is revoked before the result is returned
     * (the caller then answers 401).
     */
    @Transactional
    public Rotation rotate(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return Rotation.invalid();
        }
        Instant now = clock.instant();
        Optional<RefreshToken> found = tokens.findByTokenHashForUpdate(hasher.sha256Hex(rawToken));
        if (found.isEmpty()) {
            return Rotation.invalid();
        }
        RefreshToken token = found.get();
        if (token.isRevoked()) {
            tokens.revokeFamily(token.getFamilyId(), now);
            return new Rotation(RotationStatus.REUSED, token.getUserId(), null);
        }
        if (token.isExpired(now)) {
            return Rotation.invalid();
        }

        String rawNext = hasher.newRefreshToken();
        Instant expiresAt = now.plus(ttl);
        RefreshToken next = tokens.saveAndFlush(new RefreshToken(
                token.getUserId(), hasher.sha256Hex(rawNext), token.getFamilyId(), now, expiresAt));
        token.revoke(now, next.getId());
        tokens.save(token);
        return new Rotation(RotationStatus.ROTATED, token.getUserId(), new Issued(rawNext, expiresAt));
    }

    /** Logout: revoke this one token. Idempotent, and silent for unknown tokens. */
    @Transactional
    public void revoke(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return;
        }
        tokens.findByTokenHashForUpdate(hasher.sha256Hex(rawToken))
                .filter(token -> !token.isRevoked())
                .ifPresent(token -> {
                    token.revoke(clock.instant(), null);
                    tokens.save(token);
                });
    }

    /** Every session of the user, used when the password changes. */
    @Transactional
    public int revokeAllForUser(int userId) {
        return tokens.revokeAllForUser(userId, clock.instant());
    }
}
