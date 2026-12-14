package com.tesda.ciicc.banking.backend.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.sql.Timestamp;
import java.time.Instant;

/**
 * One persisted, opaque refresh token. Only its SHA-256 hash is stored. The
 * family id groups every token rotated from one sign-in, so reuse of a revoked
 * token can revoke the whole chain.
 */
@Entity
@Table(name = "refresh_tokens")
public class RefreshToken {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private int userId;

    @Column(name = "token_hash", nullable = false, unique = true, length = 64,
            columnDefinition = "char(64)")
    private String tokenHash;

    @Column(name = "family_id", nullable = false, length = 36, columnDefinition = "char(36)")
    private String familyId;

    @Column(name = "issued_at", nullable = false)
    private Timestamp issuedAt;

    @Column(name = "expires_at", nullable = false)
    private Timestamp expiresAt;

    @Column(name = "revoked_at")
    private Timestamp revokedAt;

    @Column(name = "replaced_by_id")
    private Long replacedById;

    /** For JPA only. */
    protected RefreshToken() {
    }

    public RefreshToken(int userId, String tokenHash, String familyId, Instant issuedAt, Instant expiresAt) {
        this.userId = userId;
        this.tokenHash = tokenHash;
        this.familyId = familyId;
        this.issuedAt = Timestamp.from(issuedAt);
        this.expiresAt = Timestamp.from(expiresAt);
    }

    public Long getId() { return id; }

    public int getUserId() { return userId; }

    public String getTokenHash() { return tokenHash; }

    public String getFamilyId() { return familyId; }

    public Timestamp getIssuedAt() { return issuedAt; }

    public Timestamp getExpiresAt() { return expiresAt; }

    public Timestamp getRevokedAt() { return revokedAt; }

    public Long getReplacedById() { return replacedById; }

    public boolean isRevoked() {
        return revokedAt != null;
    }

    public boolean isExpired(Instant now) {
        return !expiresAt.toInstant().isAfter(now);
    }

    public void revoke(Instant now, Long replacementId) {
        if (revokedAt == null) {
            revokedAt = Timestamp.from(now);
            replacedById = replacementId;
        }
    }
}
