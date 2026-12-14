package com.tesda.ciicc.banking.backend.auth;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EmailsTest {

    @Test
    void acceptsPracticalAddressesAndRejectsMalformedOnes() {
        assertTrue(Emails.isValid("juan@example.com"));
        assertTrue(Emails.isValid("first.last+tag@mail.example.ph"));
        assertFalse(Emails.isValid(null));
        assertFalse(Emails.isValid(""));
        assertFalse(Emails.isValid("no-at-sign"));
        assertFalse(Emails.isValid("two@@example.com"));
        assertFalse(Emails.isValid("space in@example.com"));
        assertFalse(Emails.isValid("no-dot@example"));
        assertFalse(Emails.isValid("a".repeat(250) + "@example.com"));
    }

    @Test
    void masksTheLocalPartButKeepsTheDomainReadable() {
        assertEquals("j***n@example.com", Emails.mask("juan@example.com"));
        assertEquals("a***e@example.com", Emails.mask("alice@example.com"));
        assertEquals("a***@example.com", Emails.mask("ab@example.com"));
        assertEquals("***", Emails.mask("not-an-email"));
        assertEquals("", Emails.mask(null));
    }
}
