package com.tesda.ciicc.banking.backend.auth;

/**
 * Email helpers for the auth code. Full addresses never belong in audit rows
 * or logs, so everything that records an address uses {@link #mask(String)}.
 */
public final class Emails {

    /** Practical address shape: one @, a dot in the domain, no whitespace. */
    private static final String PATTERN = "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$";
    private static final int MAX_LENGTH = 254;

    private Emails() {
    }

    public static boolean isValid(String email) {
        return email != null && email.length() <= MAX_LENGTH && email.matches(PATTERN);
    }

    /** {@code alice@example.com} becomes {@code a***e@example.com}. */
    public static String mask(String email) {
        if (email == null || email.isBlank()) {
            return "";
        }
        int at = email.indexOf('@');
        if (at <= 0) {
            return "***";
        }
        String local = email.substring(0, at);
        String domain = email.substring(at);
        if (local.length() <= 2) {
            return local.charAt(0) + "***" + domain;
        }
        return local.charAt(0) + "***" + local.charAt(local.length() - 1) + domain;
    }
}
