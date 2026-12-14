package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OtpHasherTest {

    private static final String SECRET = "otp-hasher-test-secret-0123456789abcdef";
    private static final OtpHasher HASHER = new OtpHasher(SECRET);

    @Test
    void refusesToStartWithoutALongEnoughSecret() {
        assertThrows(IllegalStateException.class, () -> new OtpHasher(""));
        assertThrows(IllegalStateException.class, () -> new OtpHasher("short-secret"));
        assertThrows(IllegalStateException.class, () -> new OtpHasher(null));
    }

    @Test
    void codeHashIsBoundToTheRowThePurposeAndTheCode() {
        String base = HASHER.codeHash(7, OtpPurpose.LOGIN, "123456");
        assertEquals(base, HASHER.codeHash(7, OtpPurpose.LOGIN, "123456"));
        assertNotEquals(base, HASHER.codeHash(8, OtpPurpose.LOGIN, "123456"));
        assertNotEquals(base, HASHER.codeHash(7, OtpPurpose.PASSWORD_RESET, "123456"));
        assertNotEquals(base, HASHER.codeHash(7, OtpPurpose.LOGIN, "654321"));
        assertNotEquals("123456", base);
        assertEquals(64, base.length());
    }

    @Test
    void comparisonIsTrueOnlyForTheSameHexString() {
        String stored = HASHER.codeHash(1, OtpPurpose.LOGIN, "000000");
        assertTrue(HASHER.codeMatches(stored, stored));
        assertFalse(HASHER.codeMatches(stored, HASHER.codeHash(1, OtpPurpose.LOGIN, "000001")));
        assertFalse(HASHER.codeMatches(stored, null));
        assertFalse(HASHER.codeMatches(null, stored));
    }

    @Test
    void generatedCodesAreSixDigitsFromTheFullRange() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 200; i++) {
            String code = HASHER.newCode(6);
            assertTrue(code.matches("\\d{6}"), "not six digits: " + code);
            seen.add(code);
        }
        assertTrue(seen.size() > 150, "codes repeat too often: " + seen.size());
    }

    @Test
    void challengeIdsAndRefreshTokensAreUrlSafeAndUnguessable() {
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < 100; i++) {
            String id = HASHER.newChallengeId();
            assertTrue(id.matches("[A-Za-z0-9_-]{22}"), "unexpected challenge id: " + id);
            assertTrue(ids.add(id));
        }
        String refresh = HASHER.newRefreshToken();
        assertTrue(refresh.matches("[A-Za-z0-9_-]{43}"), "unexpected refresh token: " + refresh);
    }

    @Test
    void challengeHashIsASha256OfTheRawId() {
        String hash = HASHER.challengeHash("abc");
        assertEquals(64, hash.length());
        assertEquals(hash, HASHER.sha256Hex("abc"));
        assertNotEquals(hash, HASHER.challengeHash("abd"));
    }

    @Test
    void emailNormalizationTrimsAndLowercases() {
        assertEquals("juan@example.com", OtpHasher.normalizeEmail("  Juan@Example.COM "));
        assertEquals("", OtpHasher.normalizeEmail(null));
    }
}
