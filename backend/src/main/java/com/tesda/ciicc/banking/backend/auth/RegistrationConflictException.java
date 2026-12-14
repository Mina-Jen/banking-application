package com.tesda.ciicc.banking.backend.auth;

/**
 * A username or email is already registered. The message never says which, so
 * registration cannot be used to test whether an address has an account.
 */
public class RegistrationConflictException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public RegistrationConflictException(String message) {
        super(message);
    }
}
