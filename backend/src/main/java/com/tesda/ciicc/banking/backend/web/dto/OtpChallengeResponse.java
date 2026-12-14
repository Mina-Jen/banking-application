package com.tesda.ciicc.banking.backend.web.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.tesda.ciicc.banking.backend.service.AuthService;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * What the client needs to render the code screen. The raw challenge id is
 * the only handle for the emailed code; the address is always masked.
 * {@code status} is present on login ("OTP_REQUIRED") and omitted on register.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@Schema(description = "A one-time-code challenge was created and mailed")
public record OtpChallengeResponse(

        @Schema(description = "Present on login; the caller still needs the code", example = "OTP_REQUIRED")
        String status,

        @Schema(description = "Send this with the six-digit code")
        String challengeId,

        @Schema(description = "Where the code was sent, masked", example = "j***n@example.com")
        String maskedEmail,

        @Schema(description = "When the code stops working")
        Instant expiresAt,

        @Schema(description = "When another code may be requested")
        Instant resendAvailableAt) {

    public static OtpChallengeResponse signIn(AuthService.ChallengeTicket ticket) {
        return new OtpChallengeResponse("OTP_REQUIRED", ticket.challengeId(), ticket.maskedEmail(),
                ticket.expiresAt(), ticket.resendAvailableAt());
    }

    public static OtpChallengeResponse verification(AuthService.ChallengeTicket ticket) {
        return new OtpChallengeResponse(null, ticket.challengeId(), ticket.maskedEmail(),
                ticket.expiresAt(), ticket.resendAvailableAt());
    }
}
