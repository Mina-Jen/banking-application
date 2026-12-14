package com.tesda.ciicc.banking.backend.service;

import com.tesda.ciicc.banking.backend.repository.AuthChallengeRepository;
import com.tesda.ciicc.banking.backend.repository.IdempotencyKeyRepository;
import com.tesda.ciicc.banking.backend.repository.RefreshTokenRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * Housekeeping for the auth tables. Codes, expired refresh tokens and old
 * idempotency keys are deleted on a schedule so neither table grows without
 * bound. The cutoff comes from the injected {@link Clock}, so a test can move
 * time and observe the purge deterministically.
 */
@Service
public class MaintenanceService {

    private static final Logger LOG = LoggerFactory.getLogger(MaintenanceService.class);

    private static final Duration CHALLENGE_RETENTION = Duration.ofDays(1);
    private static final Duration IDEMPOTENCY_RETENTION = Duration.ofHours(24);

    private final AuthChallengeRepository challenges;
    private final RefreshTokenRepository refreshTokens;
    private final IdempotencyKeyRepository idempotencyKeys;
    private final Clock clock;

    public MaintenanceService(AuthChallengeRepository challenges,
                              RefreshTokenRepository refreshTokens,
                              IdempotencyKeyRepository idempotencyKeys,
                              Clock clock) {
        this.challenges = challenges;
        this.refreshTokens = refreshTokens;
        this.idempotencyKeys = idempotencyKeys;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${app.auth.cleanup-interval-ms:3600000}")
    @Transactional
    public void purgeExpiredAuthRows() {
        Instant now = clock.instant();
        int deletedChallenges = challenges.deleteCreatedBefore(now.minus(CHALLENGE_RETENTION));
        int deletedTokens = refreshTokens.deleteExpired(now);
        int deletedKeys = idempotencyKeys.deleteCreatedBefore(now.minus(IDEMPOTENCY_RETENTION));
        if (deletedChallenges + deletedTokens + deletedKeys > 0) {
            LOG.info("Purged {} auth challenges, {} expired refresh tokens and {} idempotency keys",
                    deletedChallenges, deletedTokens, deletedKeys);
        }
    }
}
