package com.tesda.ciicc.banking.backend.web.dto;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(description = "Request body for starting a password reset")
public record ForgotPasswordRequest(

        @Schema(example = "juan@example.com")
        String email) {
}
