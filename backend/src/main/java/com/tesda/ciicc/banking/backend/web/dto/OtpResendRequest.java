package com.tesda.ciicc.banking.backend.web.dto;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(description = "Request body for replacing the code of an existing challenge")
public record OtpResendRequest(

        @Schema(description = "The challengeId returned by login or register")
        String challengeId) {
}
