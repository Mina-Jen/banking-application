package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.AuthChallenge;
import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import com.tesda.ciicc.banking.backend.model.Role;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.AuthChallengeRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Set;

/**
 * The one-time-code state machine. Codes are generated here, stored only as an
 * HMAC, and verified here under a row lock.
 *
 * <p>Verification deliberately returns a result instead of throwing on a wrong
 * code: the transaction that increments {@code attempts} must COMMIT even
 * though the caller answers an error. Throwing inside this method would roll
 * the increment back and hand an attacker unlimited guesses.</p>
 */
@Service
public class OtpService {

    public enum Outcome {
        VERIFIED,
        INVALID,
        LOCKED
    }

    public record IssuedChallenge(String challengeId, String code, OtpPurpose purpose, int userId,
                                  Instant expiresAt, Instant resendAvailableAt) {
    }

    public record ResendTicket(String code, OtpPurpose purpose, int userId,
                               Instant expiresAt, Instant resendAvailableAt) {
    }

    public record Verification(Outcome outcome, int userId, OtpPurpose purpose, long retryAfterSeconds) {

        static Verification invalid(int userId, OtpPurpose purpose) {
            return new Verification(Outcome.INVALID, userId, purpose, 0);
        }

        static Verification locked(int userId, OtpPurpose purpose, long retryAfterSeconds) {
            return new Verification(Outcome.LOCKED, userId, purpose, Math.max(1, retryAfterSeconds));
        }

        static Verification verified(int userId, OtpPurpose purpose) {
            return new Verification(Outcome.VERIFIED, userId, purpose, 0);
        }
    }

    private final AuthChallengeRepository challenges;
    private final OtpHasher hasher;
    private final OtpProperties properties;
    private final Clock clock;

    public OtpService(AuthChallengeRepository challenges, OtpHasher hasher,
                      OtpProperties properties, Clock clock) {
        this.challenges = challenges;
        this.hasher = hasher;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * Retires the user's previous live challenge for the same purpose, then
     * creates and returns a new code. The plaintext code leaves this method
     * only so the mailer can put it in an email; nothing stores or logs it.
     */
    @Transactional
    public IssuedChallenge create(User user, OtpPurpose purpose, String ip) {
        Instant now = clock.instant();
        challenges.consumeActive(user.getId(), purpose, Timestamp.from(now));

        Duration ttl = ttlFor(purpose, user.getRole());
        String rawId = hasher.newChallengeId();
        String code = hasher.newCode(properties.getLength());
        Instant expiresAt = now.plus(ttl);

        AuthChallenge challenge = new AuthChallenge(
                hasher.challengeHash(rawId),
                user.getId(),
                purpose,
                "0".repeat(64),
                maxAttemptsFor(user.getRole()),
                now,
                expiresAt,
                ip);
        challenge = challenges.saveAndFlush(challenge);
        challenge.setCodeHash(hasher.codeHash(challenge.getId(), purpose, code));
        challenges.save(challenge);

        return new IssuedChallenge(rawId, code, purpose, user.getId(), expiresAt,
                now.plus(properties.getResendCooldown()));
    }

    /**
     * Issues a replacement code on the same challenge. Attempts are NOT reset:
     * a caller who exhausted the guesses cannot refresh the budget by asking
     * for another email.
     */
    @Transactional
    public ResendTicket resend(String rawChallengeId) {
        Instant now = clock.instant();
        AuthChallenge challenge = challenges.findByChallengeHashForUpdate(
                        hasher.challengeHash(rawChallengeId == null ? "" : rawChallengeId))
                .orElseThrow(InvalidOtpException::new);

        if (challenge.isConsumed() || challenge.isExpired(now)) {
            throw new InvalidOtpException();
        }
        if (challenge.getPurpose() == OtpPurpose.PASSWORD_RESET) {
            throw new InvalidOtpException();
        }
        if (challenge.isLocked()) {
            throw new OtpLockedException(secondsUntil(challenge, now),
                    "Too many incorrect attempts. Request a new code.");
        }
        if (challenge.getResendCount() >= properties.getMaxResends()) {
            throw new OtpLockedException(secondsUntil(challenge, now),
                    "No resends left for this code. Request a new code.");
        }
        Instant resendAvailableAt = challenge.getLastSentAt().toInstant()
                .plus(properties.getResendCooldown());
        if (now.isBefore(resendAvailableAt)) {
            long wait = Math.max(1, Duration.between(now, resendAvailableAt).toSeconds());
            throw new OtpLockedException(wait, "Wait " + wait + " seconds before asking for another code.");
        }

        String code = hasher.newCode(properties.getLength());
        challenge.replaceCode(hasher.codeHash(challenge.getId(), challenge.getPurpose(), code), now);
        challenges.save(challenge);

        return new ResendTicket(code, challenge.getPurpose(), challenge.getUserId(),
                challenge.getExpiresAt().toInstant(), now.plus(properties.getResendCooldown()));
    }

    /** Verifies a challenge the client identified by its raw id. */
    @Transactional
    public Verification verify(String rawChallengeId, String code, Set<OtpPurpose> allowedPurposes) {
        Instant now = clock.instant();
        AuthChallenge challenge = challenges.findByChallengeHashForUpdate(
                        hasher.challengeHash(rawChallengeId == null ? "" : rawChallengeId))
                .orElse(null);
        if (challenge == null || !allowedPurposes.contains(challenge.getPurpose())) {
            return Verification.invalid(0, challenge == null ? null : challenge.getPurpose());
        }
        return check(challenge, code, now);
    }

    /**
     * Verifies the newest live reset challenge for one user. The reset request
     * carries an email and a code, not a challenge id, so the row is found by
     * user + purpose and locked.
     */
    @Transactional
    public Verification verifyResetCode(int userId, String code) {
        Instant now = clock.instant();
        List<AuthChallenge> active = challenges.findActiveForUpdate(
                userId, OtpPurpose.PASSWORD_RESET, Timestamp.from(now), PageRequest.of(0, 1));
        if (active.isEmpty()) {
            return Verification.invalid(userId, OtpPurpose.PASSWORD_RESET);
        }
        return check(active.get(0), code, now);
    }

    /**
     * The shared attempt logic. Every branch that records an attempt returns a
     * value; none throws, so the caller's commit persists the counter.
     */
    private Verification check(AuthChallenge challenge, String presentedCode, Instant now) {
        int userId = challenge.getUserId();
        OtpPurpose purpose = challenge.getPurpose();

        if (challenge.isConsumed()) {
            return Verification.invalid(userId, purpose);
        }
        if (challenge.isExpired(now)) {
            challenge.consume(now);
            challenges.save(challenge);
            return Verification.invalid(userId, purpose);
        }
        if (challenge.isLocked()) {
            return Verification.locked(userId, purpose, secondsUntil(challenge, now));
        }

        String presented = hasher.codeHash(challenge.getId(), purpose,
                presentedCode == null ? "" : presentedCode.trim());
        if (!hasher.codeMatches(challenge.getCodeHash(), presented)) {
            challenge.recordFailedAttempt();
            challenges.save(challenge);
            if (challenge.isLocked()) {
                return Verification.locked(userId, purpose, secondsUntil(challenge, now));
            }
            return Verification.invalid(userId, purpose);
        }

        challenge.consume(now);
        challenges.save(challenge);
        return Verification.verified(userId, purpose);
    }

    private Duration ttlFor(OtpPurpose purpose, Role role) {
        return switch (purpose) {
            case LOGIN -> role == Role.ADMIN ? properties.getTtlAdmin() : properties.getTtlLogin();
            case EMAIL_VERIFY -> properties.getTtlVerify();
            case PASSWORD_RESET -> role == Role.ADMIN ? properties.getTtlAdmin() : properties.getTtlReset();
        };
    }

    private int maxAttemptsFor(Role role) {
        return role == Role.ADMIN ? properties.getMaxAttemptsAdmin() : properties.getMaxAttempts();
    }

    private static long secondsUntil(AuthChallenge challenge, Instant now) {
        return Math.max(1, Duration.between(now, challenge.getExpiresAt().toInstant()).toSeconds());
    }
}
