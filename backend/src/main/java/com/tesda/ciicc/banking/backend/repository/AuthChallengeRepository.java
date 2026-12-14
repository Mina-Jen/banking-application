package com.tesda.ciicc.banking.backend.repository;

import com.tesda.ciicc.banking.backend.model.AuthChallenge;
import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.sql.Timestamp;
import java.util.List;
import java.util.Optional;

public interface AuthChallengeRepository extends JpaRepository<AuthChallenge, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from AuthChallenge c where c.challengeHash = :challengeHash")
    Optional<AuthChallenge> findByChallengeHashForUpdate(@Param("challengeHash") String challengeHash);

    Optional<AuthChallenge> findByChallengeHash(String challengeHash);

    /**
     * The newest live reset challenge for one user, locked so two parallel
     * resets cannot both consume it.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from AuthChallenge c "
            + "where c.userId = :userId and c.purpose = :purpose "
            + "and c.consumedAt is null and c.expiresAt > :now "
            + "order by c.id desc")
    List<AuthChallenge> findActiveForUpdate(@Param("userId") int userId,
                                            @Param("purpose") OtpPurpose purpose,
                                            @Param("now") Timestamp now,
                                            Pageable pageable);

    /**
     * A new challenge for the same user and purpose retires the older ones.
     * Bulk update on purpose: it must not load or re-save rows the caller is
     * not otherwise touching.
     */
    @Modifying
    @Query("update AuthChallenge c set c.consumedAt = :now "
            + "where c.userId = :userId and c.purpose = :purpose and c.consumedAt is null")
    int consumeActive(@Param("userId") int userId,
                      @Param("purpose") OtpPurpose purpose,
                      @Param("now") Timestamp now);

    @Modifying
    @Query("delete from AuthChallenge c where c.createdAt < :cutoff")
    int deleteCreatedBefore(@Param("cutoff") Timestamp cutoff);

    default int deleteCreatedBefore(Instant cutoff) {
        return deleteCreatedBefore(Timestamp.from(cutoff));
    }
}
