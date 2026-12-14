package com.tesda.ciicc.banking.backend.service;

import com.tesda.ciicc.banking.backend.auth.RefreshTokenService;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;

/**
 * Commits the two things a password reset must never separate: the new hash
 * and the revocation of every refresh token. Access tokens are deliberately
 * not tracked; they expire on their own within the 15-minute lifetime (see
 * ADR 005).
 */
@Service
public class PasswordResetService {

    private final UserRepository users;
    private final RefreshTokenService refreshTokens;
    private final AuditService audit;

    public PasswordResetService(UserRepository users, RefreshTokenService refreshTokens,
                                AuditService audit) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.audit = audit;
    }

    @Transactional
    public void complete(int userId, String newPasswordHash, Instant now) {
        User user = users.findById(userId)
                .orElseThrow(() -> new IllegalStateException("User vanished during password reset"));
        user.changePassword(newPasswordHash, Timestamp.from(now));
        users.save(user);

        int revoked = refreshTokens.revokeAllForUser(userId);
        audit.record(user.getUsername(), AuditService.PASSWORD_RESET_COMPLETED, null,
                "Password changed from the forgot-password flow");
        audit.record(user.getUsername(), AuditService.SESSIONS_REVOKED, null,
                revoked + " refresh tokens revoked after the password change");
    }
}
