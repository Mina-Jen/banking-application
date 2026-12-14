package com.tesda.ciicc.banking.backend.web.dto;

import com.tesda.ciicc.banking.backend.service.AuthService;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

@Schema(description = "A replacement code was mailed; the previous code no longer works")
public record OtpResendResponse(

        @Schema(description = "When the new code stops working")
        Instant expiresAt,

        @Schema(description = "When another code may be requested")
        Instant resendAvailableAt) {

    public static OtpResendResponse from(AuthService.ResendConfirmation confirmation) {
        return new OtpResendResponse(confirmation.expiresAt(), confirmation.resendAvailableAt());
    }
}
