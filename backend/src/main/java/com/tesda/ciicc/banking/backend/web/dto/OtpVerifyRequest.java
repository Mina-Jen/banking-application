package com.tesda.ciicc.banking.backend.web.dto;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(description = "Request body for verifying an emailed sign-in code")
public record OtpVerifyRequest(

        @Schema(description = "The challengeId returned by login or register")
        String challengeId,

        @Schema(description = "The six digits from the email", example = "123456")
        String code) {
}
