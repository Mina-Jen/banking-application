package com.tesda.ciicc.banking.backend.web;

import com.tesda.ciicc.banking.backend.exception.BankingException;
import com.tesda.ciicc.banking.backend.service.AuthService;
import com.tesda.ciicc.banking.backend.web.dto.ForgotPasswordRequest;
import com.tesda.ciicc.banking.backend.web.dto.LoginRequest;
import com.tesda.ciicc.banking.backend.web.dto.OtpChallengeResponse;
import com.tesda.ciicc.banking.backend.web.dto.OtpResendRequest;
import com.tesda.ciicc.banking.backend.web.dto.OtpResendResponse;
import com.tesda.ciicc.banking.backend.web.dto.OtpVerifyRequest;
import com.tesda.ciicc.banking.backend.web.dto.RefreshRequest;
import com.tesda.ciicc.banking.backend.web.dto.RegisterRequest;
import com.tesda.ciicc.banking.backend.web.dto.ResetPasswordRequest;
import com.tesda.ciicc.banking.backend.web.dto.TokenResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The auth endpoints. A password never yields tokens by itself: both login and
 * registration answer with a challenge, and tokens only come from
 * {@code /otp/verify}. Forgot-password always answers 202 with an empty body,
 * so the endpoint cannot be used to discover registered addresses.
 */
@RestController
@RequestMapping("/api/auth")
@Tag(name = "Auth", description = "Registration, emailed one-time codes, password reset and tokens")
public class AuthController {

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @Operation(summary = "Register a customer login",
            description = "Always creates a CUSTOMER and mails an email-verification code. ADMIN logins "
                    + "are created by the operator at startup, never through this endpoint.")
    @ApiResponses({
            @ApiResponse(responseCode = "202", description = "Login created; a verification code was mailed"),
            @ApiResponse(responseCode = "409", description = "Username or email already registered"),
            @ApiResponse(responseCode = "422", description = "Invalid username, email or password format"),
            @ApiResponse(responseCode = "503", description = "The code could not be emailed")
    })
    @PostMapping("/register")
    public ResponseEntity<OtpChallengeResponse> register(@RequestBody RegisterRequest request)
            throws BankingException {
        AuthService.ChallengeTicket ticket =
                auth.register(request.username(), request.email(), request.password());
        return ResponseEntity.status(HttpStatus.ACCEPTED)
                .body(OtpChallengeResponse.verification(ticket));
    }

    @Operation(summary = "Prove the password and receive a challenge",
            description = "Returns a challenge and mails a six-digit code. Never returns tokens; call "
                    + "/otp/verify with the code. Repeated failed passwords are rate limited with 429.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Password accepted; a code was mailed"),
            @ApiResponse(responseCode = "401", description = "Invalid username or password"),
            @ApiResponse(responseCode = "403", description = "Account is disabled"),
            @ApiResponse(responseCode = "409", description = "The account has no email address"),
            @ApiResponse(responseCode = "429", description = "Too many failed login attempts"),
            @ApiResponse(responseCode = "503", description = "The code could not be emailed")
    })
    @PostMapping("/login")
    public OtpChallengeResponse login(@RequestBody LoginRequest request) {
        return OtpChallengeResponse.signIn(auth.login(request.username(), request.password()));
    }

    @Operation(summary = "Verify the emailed code",
            description = "Exchanges a LOGIN or EMAIL_VERIFY challenge and its code for the token pair.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Code accepted; tokens issued"),
            @ApiResponse(responseCode = "400", description = "Wrong, expired or already-used code"),
            @ApiResponse(responseCode = "403", description = "Account is disabled"),
            @ApiResponse(responseCode = "429", description = "Too many attempts or verification requests")
    })
    @PostMapping("/otp/verify")
    public TokenResponse verifyOtp(@RequestBody OtpVerifyRequest request) {
        return TokenResponse.from(auth.verifyOtp(request.challengeId(), request.code()));
    }

    @Operation(summary = "Replace the code of a live challenge",
            description = "Mails a new code and invalidates the previous one. Does not reset the "
                    + "attempt counter. Early calls are answered 429 with Retry-After.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "A new code was mailed"),
            @ApiResponse(responseCode = "400", description = "Challenge is unknown, expired or already used"),
            @ApiResponse(responseCode = "429", description = "Cooldown, no resends left, or too many attempts"),
            @ApiResponse(responseCode = "503", description = "The code could not be emailed")
    })
    @PostMapping("/otp/resend")
    public OtpResendResponse resendOtp(@RequestBody OtpResendRequest request) {
        return OtpResendResponse.from(auth.resendOtp(request.challengeId()));
    }

    @Operation(summary = "Start a password reset",
            description = "Always answers 202 with an empty body, whether or not the address exists. "
                    + "When it does, a reset code is mailed.")
    @ApiResponses({
            @ApiResponse(responseCode = "202", description = "Request accepted")
    })
    @PostMapping("/password/forgot")
    public ResponseEntity<Void> forgotPassword(@RequestBody ForgotPasswordRequest request) {
        auth.forgotPassword(request.email());
        return ResponseEntity.status(HttpStatus.ACCEPTED).build();
    }

    @Operation(summary = "Complete a password reset",
            description = "Validates the new password before spending a code attempt, then changes the "
                    + "password and revokes every refresh token. No tokens are issued.")
    @ApiResponses({
            @ApiResponse(responseCode = "204", description = "Password changed; sign in again"),
            @ApiResponse(responseCode = "400", description = "Wrong, expired or already-used code"),
            @ApiResponse(responseCode = "422", description = "Password fails the policy or matches the old one"),
            @ApiResponse(responseCode = "429", description = "Too many incorrect attempts")
    })
    @PostMapping("/password/reset")
    public ResponseEntity<Void> resetPassword(@RequestBody ResetPasswordRequest request)
            throws BankingException {
        auth.resetPassword(request.email(), request.code(), request.newPassword());
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Exchange the refresh token for a new pair",
            description = "Rotates the refresh token: the old one is revoked. Reusing a revoked token "
                    + "revokes the whole family and answers 401.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "New token pair"),
            @ApiResponse(responseCode = "401", description = "Refresh token is missing, invalid, expired or reused")
    })
    @PostMapping("/refresh")
    public TokenResponse refresh(@RequestBody RefreshRequest request) {
        return TokenResponse.from(auth.refresh(request.refreshToken()));
    }

    @Operation(summary = "Revoke the refresh token",
            description = "Ends the session. Idempotent: an unknown token is still answered 204.")
    @ApiResponses({
            @ApiResponse(responseCode = "204", description = "Token revoked")
    })
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestBody RefreshRequest request) {
        auth.logout(request.refreshToken());
        return ResponseEntity.noContent().build();
    }
}
