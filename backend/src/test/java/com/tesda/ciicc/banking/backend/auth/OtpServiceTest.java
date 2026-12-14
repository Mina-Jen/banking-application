package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.AuthChallenge;
import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import com.tesda.ciicc.banking.backend.model.Role;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.AuthChallengeRepository;
import com.tesda.ciicc.banking.backend.support.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The code state machine with a hand-moved clock: TTLs, attempt caps, resend
 * cooldown and single use, without waiting five real minutes.
 */
class OtpServiceTest {

    private static final String SECRET = "otp-service-test-secret-0123456789abcdef";
    private static final Instant START = Instant.parse("2026-10-27T08:00:00Z");

    private final AuthChallengeRepository challenges = mock(AuthChallengeRepository.class);
    private final OtpHasher hasher = new OtpHasher(SECRET);
    private final OtpProperties properties = new OtpProperties();
    private final MutableClock clock = new MutableClock(START);
    private final OtpService service = new OtpService(challenges, hasher, properties, clock);

    private AuthChallenge lastSaved;
    private long nextId = 1;

    @BeforeEach
    void wireRepository() {
        reset(challenges);
        lastSaved = null;
        nextId = 1;
        when(challenges.save(any(AuthChallenge.class))).thenAnswer(call -> call.getArgument(0));
        when(challenges.saveAndFlush(any(AuthChallenge.class))).thenAnswer(call -> {
            lastSaved = call.getArgument(0);
            // A real INSERT assigns the generated id; the code hash is bound to
            // it, so the mock has to hand one out too.
            if (lastSaved.getId() == null) {
                ReflectionTestUtils.setField(lastSaved, "id", nextId++);
            }
            return lastSaved;
        });
    }

    @Test
    void aCustomerLoginCodeLivesFiveMinutes() {
        OtpService.IssuedChallenge issued =
                service.create(customer(), OtpPurpose.LOGIN, "127.0.0.1");
        assertEquals(START.plus(Duration.ofMinutes(5)), issued.expiresAt());
        assertEquals(START.plus(Duration.ofSeconds(30)), issued.resendAvailableAt());
        assertEquals(OtpPurpose.LOGIN, issued.purpose());
        assertNotNull(issued.code());
        assertEquals(properties.getMaxAttempts(), lastSaved.getMaxAttempts());
    }

    @Test
    void ttlAndAttemptCapsFollowThePurposeAndTheRole() {
        assertEquals(START.plus(Duration.ofMinutes(10)),
                service.create(customer(), OtpPurpose.PASSWORD_RESET, "127.0.0.1").expiresAt());
        assertEquals(START.plus(Duration.ofMinutes(5)),
                service.create(customer(), OtpPurpose.EMAIL_VERIFY, "127.0.0.1").expiresAt());
        assertEquals(properties.getMaxAttempts(), lastSaved.getMaxAttempts());

        service.create(admin(), OtpPurpose.LOGIN, "127.0.0.1");
        assertEquals(properties.getMaxAttemptsAdmin(), lastSaved.getMaxAttempts());
    }

    @Test
    void fiveWrongCodesLockACustomerChallengeAndTheCorrectCodeStillFails() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.LOGIN);
        AuthChallenge challenge = lastSaved;

        for (int attempt = 1; attempt < properties.getMaxAttempts(); attempt++) {
            assertEquals(OtpService.Outcome.INVALID, wrongCode(issued));
        }
        // The wrong submission that exhausts the budget is reported as locked.
        assertEquals(OtpService.Outcome.LOCKED, wrongCode(issued));
        // The increment reached the entity, and the correct code is still refused.
        assertEquals(properties.getMaxAttempts(), challenge.getAttempts());
        assertEquals(OtpService.Outcome.LOCKED,
                service.verify(issued.challengeId(), issued.code(), EnumSet.of(OtpPurpose.LOGIN)).outcome());
        verify(challenges, atLeast(properties.getMaxAttempts())).save(any(AuthChallenge.class));
    }

    @Test
    void anAdminChallengeGetsThreeAttempts() {
        OtpService.IssuedChallenge issued = issue(admin(), OtpPurpose.LOGIN);
        AuthChallenge challenge = lastSaved;

        assertEquals(OtpService.Outcome.INVALID, wrongCode(issued));
        assertEquals(OtpService.Outcome.INVALID, wrongCode(issued));
        assertEquals(OtpService.Outcome.LOCKED, wrongCode(issued));
        assertEquals(OtpService.Outcome.LOCKED,
                service.verify(issued.challengeId(), issued.code(), EnumSet.of(OtpPurpose.LOGIN)).outcome());
        assertEquals(properties.getMaxAttemptsAdmin(), challenge.getAttempts());
    }

    @Test
    void aCorrectCodeIsSingleUse() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.LOGIN);

        assertEquals(OtpService.Outcome.VERIFIED,
                service.verify(issued.challengeId(), issued.code(), EnumSet.of(OtpPurpose.LOGIN)).outcome());
        assertNotNull(lastSaved.getConsumedAt());
        assertEquals(OtpService.Outcome.INVALID,
                service.verify(issued.challengeId(), issued.code(), EnumSet.of(OtpPurpose.LOGIN)).outcome());
    }

    @Test
    void anExpiredChallengeCannotBeVerifiedAndIsRetired() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.LOGIN);
        clock.advance(Duration.ofMinutes(5).plusSeconds(1));

        assertEquals(OtpService.Outcome.INVALID,
                service.verify(issued.challengeId(), issued.code(), EnumSet.of(OtpPurpose.LOGIN)).outcome());
        assertNotNull(lastSaved.getConsumedAt());
    }

    @Test
    void aChallengeOnlyWorksForThePurposeItWasIssuedFor() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.LOGIN);
        assertEquals(OtpService.Outcome.INVALID,
                service.verify(issued.challengeId(), issued.code(),
                        EnumSet.of(OtpPurpose.EMAIL_VERIFY)).outcome());
    }

    @Test
    void resendWaitsForTheCooldownThenReplacesTheCodeWithoutResettingAttempts() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.LOGIN);
        AuthChallenge challenge = lastSaved;
        // One wrong guess before the resend.
        assertEquals(OtpService.Outcome.INVALID, wrongCode(issued));
        assertEquals(1, challenge.getAttempts());

        assertThrows(OtpLockedException.class, () -> service.resend(issued.challengeId()));
        clock.advance(Duration.ofSeconds(31));

        OtpService.ResendTicket resent = service.resend(issued.challengeId());
        assertNotEquals(issued.code(), resent.code());
        assertEquals(1, challenge.getAttempts(), "a resend must not restore guesses");
        assertEquals(1, challenge.getResendCount());

        assertEquals(OtpService.Outcome.INVALID,
                service.verify(issued.challengeId(), issued.code(),
                        EnumSet.of(OtpPurpose.LOGIN)).outcome());
        assertEquals(OtpService.Outcome.VERIFIED,
                service.verify(issued.challengeId(), resent.code(),
                        EnumSet.of(OtpPurpose.LOGIN)).outcome());
    }

    @Test
    void aPasswordResetChallengeCannotBeResent() {
        OtpService.IssuedChallenge issued = issue(customer(), OtpPurpose.PASSWORD_RESET);
        clock.advance(Duration.ofSeconds(31));
        assertThrows(InvalidOtpException.class, () -> service.resend(issued.challengeId()));
    }

    @Test
    void resetLookupAnswersInvalidWhenThereIsNoLiveResetChallenge() {
        when(challenges.findActiveForUpdate(any(Integer.class), any(OtpPurpose.class),
                any(Timestamp.class), any(org.springframework.data.domain.Pageable.class)))
                .thenReturn(List.of());
        OtpService.Verification result = service.verifyResetCode(42, "123456");
        assertEquals(OtpService.Outcome.INVALID, result.outcome());
    }

    // =====================================================================
    //  Helpers
    // =====================================================================

    /**
     * Creates a challenge and makes the locked lookup return that row, the way
     * the repository would after the INSERT.
     */
    private OtpService.IssuedChallenge issue(User user, OtpPurpose purpose) {
        OtpService.IssuedChallenge issued = service.create(user, purpose, "127.0.0.1");
        when(challenges.findByChallengeHashForUpdate(lastSaved.getChallengeHash()))
                .thenReturn(Optional.of(lastSaved));
        return issued;
    }

    private OtpService.Outcome wrongCode(OtpService.IssuedChallenge issued) {
        return service.verify(issued.challengeId(), "000000", EnumSet.of(OtpPurpose.LOGIN)).outcome();
    }

    private static User customer() {
        return new User("otp-customer", "hash", Role.CUSTOMER, "customer@example.test");
    }

    private static User admin() {
        return new User("otp-admin", "hash", Role.ADMIN, "admin@example.test");
    }
}
