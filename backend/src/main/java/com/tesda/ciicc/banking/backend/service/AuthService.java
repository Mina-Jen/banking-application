package com.tesda.ciicc.banking.backend.service;

import com.tesda.ciicc.banking.backend.auth.AuthRateLimiter;
import com.tesda.ciicc.banking.backend.auth.CurrentUser;
import com.tesda.ciicc.banking.backend.auth.EmailNotSetException;
import com.tesda.ciicc.banking.backend.auth.Emails;
import com.tesda.ciicc.banking.backend.auth.InvalidCredentialsException;
import com.tesda.ciicc.banking.backend.auth.InvalidOtpException;
import com.tesda.ciicc.banking.backend.auth.InvalidRefreshTokenException;
import com.tesda.ciicc.banking.backend.auth.JwtService;
import com.tesda.ciicc.banking.backend.auth.LoginRateLimiter;
import com.tesda.ciicc.banking.backend.auth.OtpLockedException;
import com.tesda.ciicc.banking.backend.auth.OtpMailer;
import com.tesda.ciicc.banking.backend.auth.OtpService;
import com.tesda.ciicc.banking.backend.auth.RateLimitExceededException;
import com.tesda.ciicc.banking.backend.auth.RefreshTokenService;
import com.tesda.ciicc.banking.backend.auth.RegistrationConflictException;
import com.tesda.ciicc.banking.backend.exception.BankingValidationException;
import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import com.tesda.ciicc.banking.backend.model.Role;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.UserRepository;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Registration, password sign-in, OTP verification, password reset and token
 * lifecycle. A password alone never yields tokens: the caller must prove
 * possession of the account's email inbox with a six-digit code.
 *
 * <p>Unknown usernames still run a BCrypt comparison against a dummy hash, so
 * request timing does not reveal which usernames exist.</p>
 */
@Service
public class AuthService {

    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int MAX_PASSWORD_LENGTH = 72;   // BCrypt ignores bytes after the 72nd
    private static final String USERNAME_PATTERN = "[a-z0-9._-]{3,50}";
    private static final Set<OtpPurpose> SIGN_IN_PURPOSES =
            EnumSet.of(OtpPurpose.LOGIN, OtpPurpose.EMAIL_VERIFY);

    public record SessionTokens(String accessToken, String refreshToken, long accessTtlSeconds) {
    }

    /** What the frontend needs to show the code screen. */
    public record ChallengeTicket(String challengeId, String maskedEmail, Instant expiresAt,
                                  Instant resendAvailableAt) {
    }

    public record ResendConfirmation(Instant expiresAt, Instant resendAvailableAt) {
    }

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final LoginRateLimiter loginRateLimiter;
    private final AuthRateLimiter authRateLimiter;
    private final OtpService otpService;
    private final OtpMailer mailer;
    private final RefreshTokenService refreshTokens;
    private final PasswordResetService passwordReset;
    private final AuditService audit;
    private final Clock clock;
    /** A real BCrypt hash for an unguessable password, used only for timing parity. */
    private final String dummyPasswordHash;

    public AuthService(UserRepository users, PasswordEncoder encoder, JwtService jwt,
                       LoginRateLimiter loginRateLimiter, AuthRateLimiter authRateLimiter,
                       OtpService otpService, OtpMailer mailer, RefreshTokenService refreshTokens,
                       PasswordResetService passwordReset, AuditService audit, Clock clock) {
        this.users = users;
        this.encoder = encoder;
        this.jwt = jwt;
        this.loginRateLimiter = loginRateLimiter;
        this.authRateLimiter = authRateLimiter;
        this.otpService = otpService;
        this.mailer = mailer;
        this.refreshTokens = refreshTokens;
        this.passwordReset = passwordReset;
        this.audit = audit;
        this.clock = clock;
        this.dummyPasswordHash = encoder.encode("sinag-timing-parity-not-a-real-password");
    }

    /**
     * Creates a CUSTOMER login with an unverified email and mails an
     * EMAIL_VERIFY code. Role is never taken from the request — an ADMIN can
     * only be created by the operator at startup.
     */
    @Transactional(rollbackFor = Exception.class)
    public ChallengeTicket register(String rawUsername, String rawEmail, String rawPassword)
            throws BankingValidationException {
        String username = normalizeUsername(rawUsername);
        String email = OtpHasherEmail.normalize(rawEmail);
        validateUsername(username);
        validatePassword(rawPassword);
        if (!Emails.isValid(email)) {
            throw new BankingValidationException("Enter a valid email address.");
        }

        if (users.existsByUsername(username) || users.existsByEmail(email)) {
            throw duplicateRegistration();
        }
        User user = new User(username, encoder.encode(rawPassword), Role.CUSTOMER, email);
        try {
            users.saveAndFlush(user);
        } catch (DataIntegrityViolationException duplicate) {
            throw duplicateRegistration();
        }

        OtpService.IssuedChallenge issued = otpService.create(user, OtpPurpose.EMAIL_VERIFY,
                AuditService.currentIpAddress());
        deliverNow(user, issued);
        audit.record(username, AuditService.REGISTER, null, "Registered a CUSTOMER login");
        return ticket(issued, user.getEmail());
    }

    /**
     * Proves the password, then mails a sign-in code and returns the challenge.
     * NEVER returns tokens, even when the password is correct.
     */
    public ChallengeTicket login(String rawUsername, String rawPassword) {
        String username = normalizeUsername(rawUsername);
        String ip = AuditService.currentIpAddress();

        try {
            loginRateLimiter.checkAllowed(username, ip);
        } catch (RateLimitExceededException blocked) {
            audit.record(username, AuditService.LOGIN_RATE_LIMITED, null,
                    "Login blocked after too many failures");
            throw blocked;
        }

        Optional<User> found = users.findByUsername(username);
        // Always run BCrypt: an unknown username must take the same time as a
        // wrong password for an existing one.
        String storedHash = found.map(User::getPasswordHash).orElse(dummyPasswordHash);
        boolean passwordMatches = encoder.matches(rawPassword, storedHash);
        if (found.isEmpty() || !passwordMatches) {
            loginRateLimiter.recordFailure(username, ip);
            audit.record(username, AuditService.LOGIN_FAILURE, null, "Invalid username or password");
            throw new InvalidCredentialsException("Invalid username or password.");
        }

        User user = found.get();
        if (!user.isEnabled()) {
            audit.record(username, AuditService.LOGIN_FAILURE, null, "Account is disabled");
            throw new DisabledException("Account is disabled.");
        }
        if (user.getEmail() == null || user.getEmail().isBlank()) {
            // Only after the password is proved, so this cannot enumerate users.
            throw new EmailNotSetException(
                    "Email not set for this account. Ask an administrator to add one.");
        }

        loginRateLimiter.recordSuccess(username, ip);
        OtpPurpose purpose = user.isEmailVerified() ? OtpPurpose.LOGIN : OtpPurpose.EMAIL_VERIFY;
        OtpService.IssuedChallenge issued = otpService.create(user, purpose, ip);
        deliverNow(user, issued);
        return ticket(issued, user.getEmail());
    }

    /**
     * Verifies a LOGIN or EMAIL_VERIFY code and only then issues the token
     * pair. The challenge is consumed under a row lock inside OtpService, so
     * two parallel correct submissions produce exactly one success.
     */
    public SessionTokens verifyOtp(String challengeId, String code) {
        authRateLimiter.checkVerifyAllowed(AuditService.currentIpAddress());

        OtpService.Verification result = otpService.verify(challengeId, code, SIGN_IN_PURPOSES);
        int userId = result.userId();
        String username = usernameOf(userId);

        switch (result.outcome()) {
            case LOCKED -> {
                audit.record(username, AuditService.OTP_LOCKED, null, "OTP challenge locked after attempts");
                throw new OtpLockedException(result.retryAfterSeconds(),
                        "Too many incorrect attempts. Request a new code.");
            }
            case INVALID -> {
                audit.record(username, AuditService.OTP_FAILED, null, "Rejected an OTP verification");
                throw new InvalidOtpException();
            }
            case VERIFIED -> {
                // continue below
            }
            default -> throw new IllegalStateException("Unknown OTP outcome " + result.outcome());
        }

        User user = users.findById(userId)
                .orElseThrow(InvalidOtpException::new);
        if (!user.isEnabled()) {
            throw new DisabledException("Account is disabled.");
        }
        if (result.purpose() == OtpPurpose.EMAIL_VERIFY && !user.isEmailVerified()) {
            user.markEmailVerified(java.sql.Timestamp.from(clock.instant()));
            users.save(user);
        }

        audit.record(user.getUsername(), AuditService.OTP_VERIFIED, null,
                "OTP verified for " + result.purpose());
        // Both sign-in purposes hand out a token pair, so both are a login.
        audit.record(user.getUsername(), AuditService.LOGIN_SUCCESS, null,
                "Signed in with " + result.purpose());
        if (result.purpose() == OtpPurpose.LOGIN && user.getRole() == Role.ADMIN) {
            notifyAdminSignIn(user);
        }
        return tokens(user);
    }

    /**
     * Sends a new code for the same challenge. The previous code stops working;
     * the attempt counter does not move.
     */
    public ResendConfirmation resendOtp(String challengeId) {
        OtpService.ResendTicket ticket = otpService.resend(challengeId);
        User user = users.findById(ticket.userId())
                .orElseThrow(InvalidOtpException::new);
        if (user.getEmail() == null || user.getEmail().isBlank()) {
            throw new InvalidOtpException();
        }
        mailer.sendCodeNow(user.getEmail(), ticket.purpose(), ticket.code(), ticket.expiresAt());
        audit.record(user.getUsername(), AuditService.OTP_RESEND, null,
                "Resent a " + ticket.purpose() + " code to " + Emails.mask(user.getEmail()));
        return new ResendConfirmation(ticket.expiresAt(), ticket.resendAvailableAt());
    }

    /**
     * Always succeeds before the caller looks at the result. The controller
     * answers an identical 202 whether or not the address exists; mail is
     * queued on a bounded executor so the SMTP round trip is not part of the
     * response time.
     */
    public void forgotPassword(String rawEmail) {
        String email = OtpHasherEmail.normalize(rawEmail);
        String ip = AuditService.currentIpAddress();

        if (!authRateLimiter.allowForgot(email, ip)) {
            audit.record(null, AuditService.PASSWORD_RESET_REQUESTED, null,
                    "Suppressed by the forgot-password rate limit for " + Emails.mask(email));
            return;
        }

        Optional<User> user = users.findByEmail(email);
        if (user.isEmpty()) {
            audit.record(null, AuditService.PASSWORD_RESET_REQUESTED, null,
                    "No account for " + Emails.mask(email));
            return;
        }

        OtpService.IssuedChallenge issued = otpService.create(user.get(),
                OtpPurpose.PASSWORD_RESET, ip);
        mailer.sendCodeLater(user.get().getEmail(), OtpPurpose.PASSWORD_RESET,
                issued.code(), issued.expiresAt());
        audit.record(user.get().getUsername(), AuditService.PASSWORD_RESET_REQUESTED, null,
                "Reset code requested for " + Emails.mask(user.get().getEmail()));
        audit.record(user.get().getUsername(), AuditService.OTP_SENT, null,
                "PASSWORD_RESET code queued for " + Emails.mask(user.get().getEmail()));
    }

    /**
     * Validates the new password BEFORE spending a code attempt, then verifies
     * the code, stores the hash, revokes every refresh token and sends a
     * notification. No tokens are issued: the user signs in again with OTP.
     */
    public void resetPassword(String rawEmail, String code, String newPassword)
            throws BankingValidationException {
        validatePassword(newPassword);

        String email = OtpHasherEmail.normalize(rawEmail);
        Optional<User> found = users.findByEmail(email);
        if (found.isEmpty()) {
            // Spend a BCrypt round anyway, so unknown addresses are not faster.
            encoder.matches(newPassword, dummyPasswordHash);
            audit.record(null, AuditService.OTP_FAILED, null, "Reset attempted for an unknown address");
            throw new InvalidOtpException();
        }
        User user = found.get();
        if (encoder.matches(newPassword, user.getPasswordHash())) {
            throw new BankingValidationException(
                    "New password must differ from the current password.");
        }

        OtpService.Verification result = otpService.verifyResetCode(user.getId(), code);
        switch (result.outcome()) {
            case LOCKED -> {
                audit.record(user.getUsername(), AuditService.OTP_LOCKED, null,
                        "Reset challenge locked after attempts");
                throw new OtpLockedException(result.retryAfterSeconds(),
                        "Too many incorrect attempts. Request a new code.");
            }
            case INVALID -> {
                audit.record(user.getUsername(), AuditService.OTP_FAILED, null,
                        "Rejected a password-reset code");
                throw new InvalidOtpException();
            }
            case VERIFIED -> {
                // continue below
            }
            default -> throw new IllegalStateException("Unknown OTP outcome " + result.outcome());
        }

        audit.record(user.getUsername(), AuditService.OTP_VERIFIED, null,
                "Password-reset code verified");
        passwordReset.complete(user.getId(), encoder.encode(newPassword), clock.instant());
        mailer.sendNoticeLater(user.getEmail(), "Your Sinag password was changed",
                "The password for account '" + user.getUsername() + "' was changed. "
                        + "If this wasn't you, contact support immediately.");
    }

    /**
     * Rotates a refresh token. A revoked token presented again revokes its
     * whole family, because that pattern means the token leaked.
     */
    public SessionTokens refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            throw new InvalidRefreshTokenException("Refresh token is required.");
        }
        rejectAccessTokenPresentedAsRefresh(refreshToken);

        RefreshTokenService.Rotation rotation = refreshTokens.rotate(refreshToken);
        if (rotation.status() == RefreshTokenService.RotationStatus.REUSED) {
            audit.record(usernameOf(rotation.userId()), AuditService.SESSIONS_REVOKED, null,
                    "Refresh token reuse detected; the whole family was revoked");
            throw new InvalidRefreshTokenException(
                    "Refresh token has already been used. Sign in again.");
        }
        if (rotation.status() == RefreshTokenService.RotationStatus.INVALID
                || rotation.issued() == null) {
            throw new InvalidRefreshTokenException("Refresh token is invalid or expired.");
        }

        User user = users.findById(rotation.userId())
                .orElseThrow(() -> new InvalidRefreshTokenException("Refresh token is invalid or expired."));
        if (!user.isEnabled()) {
            throw new InvalidRefreshTokenException("Account is disabled.");
        }
        audit.record(user.getUsername(), AuditService.REFRESH, null, "Issued a new token pair");
        return tokens(user, rotation.issued());
    }

    public void logout(String refreshToken) {
        refreshTokens.revoke(refreshToken);
        audit.record(null, AuditService.SESSIONS_REVOKED, null, "Logout revoked a refresh token");
    }

    private void deliverNow(User user, OtpService.IssuedChallenge issued) {
        if (user.getEmail() == null || user.getEmail().isBlank()) {
            throw new EmailNotSetException(
                    "Email not set for this account. Ask an administrator to add one.");
        }
        mailer.sendCodeNow(user.getEmail(), issued.purpose(), issued.code(), issued.expiresAt());
        audit.record(user.getUsername(), AuditService.OTP_SENT, null,
                issued.purpose() + " code sent to " + Emails.mask(user.getEmail()));
    }

    private SessionTokens tokens(User user) {
        RefreshTokenService.Issued refresh = refreshTokens.issue(user.getId());
        return tokens(user, refresh);
    }

    private SessionTokens tokens(User user, RefreshTokenService.Issued refresh) {
        CurrentUser caller = new CurrentUser(user.getId(), user.getUsername(), user.getRole());
        return new SessionTokens(jwt.createAccessToken(caller), refresh.rawToken(),
                jwt.accessTtlSeconds());
    }

    private void notifyAdminSignIn(User admin) {
        mailer.sendNoticeLater(admin.getEmail(), "New Sinag admin sign-in",
                "A new sign-in to the Sinag admin account '" + admin.getUsername() + "' succeeded at "
                        + clock.instant() + " from IP "
                        + String.valueOf(AuditService.currentIpAddress()) + ".");
    }

    /**
     * Preserves the old, helpful error when an access token is sent to
     * /api/auth/refresh. Opaque refresh tokens are not JWTs, so a parse failure
     * is the normal path and must not be reported.
     */
    private void rejectAccessTokenPresentedAsRefresh(String token) {
        try {
            Claims claims = jwt.parse(token);
            if (JwtService.TYPE_ACCESS.equals(claims.get("typ", String.class))) {
                throw new InvalidRefreshTokenException(
                        "That is an access token. Send the refresh token you received at login.");
            }
        } catch (JwtException | IllegalArgumentException notAJsonWebToken) {
            // Expected: refresh tokens are opaque random strings.
        }
    }

    private String usernameOf(int userId) {
        if (userId <= 0) {
            return null;
        }
        return users.findById(userId).map(User::getUsername).orElse(null);
    }

    private static RegistrationConflictException duplicateRegistration() {
        return new RegistrationConflictException(
                "That username or email is already registered.");
    }

    private static ChallengeTicket ticket(OtpService.IssuedChallenge issued, String email) {
        return new ChallengeTicket(issued.challengeId(), Emails.mask(email), issued.expiresAt(),
                issued.resendAvailableAt());
    }

    /** Usernames are lowercase everywhere: stored, looked up, and rate-limited that way. */
    private static String normalizeUsername(String username) {
        return username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
    }

    private static void validateUsername(String username) throws BankingValidationException {
        if (!username.matches(USERNAME_PATTERN)) {
            throw new BankingValidationException(
                    "Username must be 3 to 50 characters: lowercase letters, digits, dot, underscore or hyphen.");
        }
    }

    private static void validatePassword(String password) throws BankingValidationException {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH || password.length() > MAX_PASSWORD_LENGTH) {
            throw new BankingValidationException(
                    "Password must be " + MIN_PASSWORD_LENGTH + " to " + MAX_PASSWORD_LENGTH + " characters.");
        }
    }

    /** Small indirection so both register and reset normalize addresses identically. */
    private static final class OtpHasherEmail {
        private OtpHasherEmail() {
        }

        static String normalize(String email) {
            return com.tesda.ciicc.banking.backend.auth.OtpHasher.normalizeEmail(email);
        }
    }
}
