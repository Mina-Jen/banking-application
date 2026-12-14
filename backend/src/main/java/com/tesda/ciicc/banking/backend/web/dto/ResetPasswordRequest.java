package com.tesda.ciicc.banking.backend.web.dto;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(description = "Request body for completing a password reset with the emailed code")
public record ResetPasswordRequest(

        @Schema(example = "juan@example.com")
        String email,

        @Schema(description = "The code from the reset email", example = "123456")
        String code,

        @Schema(description = "8 to 72 characters and different from the current password")
        String newPassword) {
}
