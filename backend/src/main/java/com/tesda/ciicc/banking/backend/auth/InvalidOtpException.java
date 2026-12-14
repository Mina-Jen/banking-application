package com.tesda.ciicc.banking.backend.auth;

/**
 * The code was wrong, expired, already used, or the challenge does not exist.
 * One exception and one message for all of those, so the endpoint cannot be
 * used to learn which challenge ids exist.
 */
public class InvalidOtpException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public InvalidOtpException() {
        super("Invalid or expired code.");
    }
}
