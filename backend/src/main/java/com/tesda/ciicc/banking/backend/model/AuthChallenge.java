package com.tesda.ciicc.banking.backend.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.sql.Timestamp;
import java.time.Instant;

/**
 * One emailed one-time code. The client holds the raw challenge id; only its
 * SHA-256 hash is stored. The code is stored as an HMAC over this row's id, the
 * purpose and the code, so neither the database nor the logs ever contain the
 * six digits in a usable form.
 */
@Entity
@Table(name = "auth_challenges")
public class AuthChallenge {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "challenge_hash", nullable = false, unique = true, length = 64,
            columnDefinition = "char(64)")
    private String challengeHash;

    @Column(name = "user_id", nullable = false)
    private int userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20,
            columnDefinition = "enum('LOGIN','EMAIL_VERIFY','PASSWORD_RESET')")
    private OtpPurpose purpose;

    @Column(name = "code_hash", nullable = false, length = 64, columnDefinition = "char(64)")
    private String codeHash;

    @Column(nullable = false)
    private int attempts;

    @Column(name = "max_attempts", nullable = false)
    private int maxAttempts;

    @Column(name = "resend_count", nullable = false)
    private int resendCount;

    @Column(name = "last_sent_at", nullable = false)
    private Timestamp lastSentAt;

    @Column(name = "expires_at", nullable = false)
    private Timestamp expiresAt;

    @Column(name = "consumed_at")
    private Timestamp consumedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Timestamp createdAt;

    @Column(name = "created_ip", length = 45)
    private String createdIp;

    /** For JPA only. */
    protected AuthChallenge() {
    }

    public AuthChallenge(String challengeHash, int userId, OtpPurpose purpose, String codeHash,
                         int maxAttempts, Instant now, Instant expiresAt, String createdIp) {
        this.challengeHash = challengeHash;
        this.userId = userId;
        this.purpose = purpose;
        this.codeHash = codeHash;
        this.maxAttempts = maxAttempts;
        this.lastSentAt = Timestamp.from(now);
        this.expiresAt = Timestamp.from(expiresAt);
        this.createdAt = Timestamp.from(now);
        this.createdIp = createdIp;
    }

    public Long getId() { return id; }

    public String getChallengeHash() { return challengeHash; }

    public int getUserId() { return userId; }

    public OtpPurpose getPurpose() { return purpose; }

    public String getCodeHash() { return codeHash; }

    public void setCodeHash(String codeHash) { this.codeHash = codeHash; }

    public int getAttempts() { return attempts; }

    public int getMaxAttempts() { return maxAttempts; }

    public int getResendCount() { return resendCount; }

    public Timestamp getLastSentAt() { return lastSentAt; }

    public Timestamp getExpiresAt() { return expiresAt; }

    public Timestamp getConsumedAt() { return consumedAt; }

    public Timestamp getCreatedAt() { return createdAt; }

    public String getCreatedIp() { return createdIp; }

    public boolean isConsumed() {
        return consumedAt != null;
    }

    public boolean isExpired(Instant now) {
        return !expiresAt.toInstant().isAfter(now);
    }

    public boolean isLocked() {
        return attempts >= maxAttempts;
    }

    /** Records a wrong code. The caller commits this even when it answers an error. */
    public void recordFailedAttempt() {
        attempts++;
    }

    public void consume(Instant now) {
        if (consumedAt == null) {
            consumedAt = Timestamp.from(now);
        }
    }

    public void replaceCode(String newCodeHash, Instant now) {
        this.codeHash = newCodeHash;
        this.resendCount++;
        this.lastSentAt = Timestamp.from(now);
    }
}
