-- Email OTP sign-in verification and password reset for every role.
--
-- users.email is optional so rows created before this migration keep working;
-- such a user gets a 409 only after proving the password (see README for the
-- operator backfill snippet). Emails are stored lowercase and trimmed.
--
-- auth_challenges holds one row per code that was mailed. The client only ever
-- sees the raw challenge id; the database stores SHA-256(challenge id) so a
-- database dump cannot be replayed against the API. The code itself is stored
-- as HMAC-SHA256(OTP_HMAC_SECRET, row id + ':' + purpose + ':' + code), never
-- in plain text.
--
-- refresh_tokens makes refresh-token rotation and family-wide reuse detection
-- possible. Only the SHA-256 of the opaque token is stored.

ALTER TABLE users
    ADD COLUMN email VARCHAR(254) NULL,
    ADD COLUMN email_verified_at TIMESTAMP NULL,
    ADD COLUMN password_changed_at TIMESTAMP NULL,
    ADD UNIQUE KEY uq_users_email (email);

CREATE TABLE auth_challenges (
    id            BIGINT      AUTO_INCREMENT PRIMARY KEY,
    challenge_hash CHAR(64)   NOT NULL,
    user_id       INT         NOT NULL,
    purpose       ENUM('LOGIN','EMAIL_VERIFY','PASSWORD_RESET') NOT NULL,
    code_hash     CHAR(64)    NOT NULL,
    attempts      INT         NOT NULL DEFAULT 0,
    max_attempts  INT         NOT NULL,
    resend_count  INT         NOT NULL DEFAULT 0,
    last_sent_at  TIMESTAMP   NOT NULL,
    expires_at    TIMESTAMP   NOT NULL,
    consumed_at   TIMESTAMP   NULL,
    created_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_ip    VARCHAR(45) NULL,
    UNIQUE KEY uq_auth_challenges_hash (challenge_hash),
    CONSTRAINT fk_auth_challenges_user
        FOREIGN KEY (user_id) REFERENCES users (id),
    INDEX idx_auth_challenges_user_purpose (user_id, purpose, consumed_at),
    INDEX idx_auth_challenges_created (created_at)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_general_ci;

CREATE TABLE refresh_tokens (
    id             BIGINT      AUTO_INCREMENT PRIMARY KEY,
    user_id        INT         NOT NULL,
    token_hash     CHAR(64)    NOT NULL,
    family_id      CHAR(36)    NOT NULL,
    issued_at      TIMESTAMP   NOT NULL,
    expires_at     TIMESTAMP   NOT NULL,
    revoked_at     TIMESTAMP   NULL,
    replaced_by_id BIGINT      NULL,
    UNIQUE KEY uq_refresh_tokens_hash (token_hash),
    CONSTRAINT fk_refresh_tokens_user
        FOREIGN KEY (user_id) REFERENCES users (id),
    INDEX idx_refresh_tokens_family (family_id),
    INDEX idx_refresh_tokens_user (user_id)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_general_ci;
