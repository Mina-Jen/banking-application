package com.tesda.ciicc.banking.backend.model;

/**
 * What an emailed one-time code authorises. A challenge id is bound to exactly
 * one purpose, so a login code can never be replayed at the password-reset
 * endpoint and vice versa.
 */
public enum OtpPurpose {
    LOGIN,
    EMAIL_VERIFY,
    PASSWORD_RESET
}
