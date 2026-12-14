package com.tesda.ciicc.banking.backend.auth;

/** The code or notification could not be handed to the mail server. */
public class MailDeliveryException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    public MailDeliveryException(String message, Throwable cause) {
        super(message, cause);
    }
}
