package com.tesda.ciicc.banking.backend.auth;

/**
 * A login whose email column is still NULL (a row created before email OTP).
 * Answered only AFTER the password is proved, so it cannot be used to probe
 * accounts.
 */
public class EmailNotSetException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public EmailNotSetException(String message) {
        super(message);
    }
}
