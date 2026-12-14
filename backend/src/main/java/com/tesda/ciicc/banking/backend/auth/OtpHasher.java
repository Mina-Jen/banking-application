package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.OtpPurpose;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;

/**
 * The cryptographic parts of the OTP flow: random ids and codes, SHA-256 for
 * opaque lookups, HMAC-SHA256 for the codes, and a constant-time comparison.
 *
 * <p>{@code OTP_HMAC_SECRET} is required and must be at least 32 characters.
 * Like {@code JWT_SECRET} it is read from the environment and the application
 * refuses to start without it.</p>
 */
@Component
public class OtpHasher {

    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final int MIN_SECRET_LENGTH = 32;
    private static final int CHALLENGE_ID_BYTES = 16;   // 128 bits
    private static final int REFRESH_TOKEN_BYTES = 32;  // 256 bits

    private final SecureRandom random = new SecureRandom();
    private final byte[] hmacKey;

    public OtpHasher(@Value("${OTP_HMAC_SECRET:}") String secret) {
        if (secret == null || secret.length() < MIN_SECRET_LENGTH) {
            throw new IllegalStateException(
                    "OTP_HMAC_SECRET is missing or too short. Set it in the environment to a random "
                            + "value of at least " + MIN_SECRET_LENGTH
                            + " characters, e.g. `openssl rand -base64 48`.");
        }
        this.hmacKey = secret.getBytes(StandardCharsets.UTF_8);
    }

    /** SHA-256 of the raw challenge id, used as the database lookup key. */
    public String challengeHash(String rawChallengeId) {
        return sha256Hex(rawChallengeId);
    }

    /**
     * HMAC-SHA256(secret, rowId + ":" + purpose + ":" + code), hex encoded.
     * The row id binds the hash to one database row, so two users who happen to
     * receive the same six digits never share a stored value.
     */
    public String codeHash(long challengeRowId, OtpPurpose purpose, String code) {
        String material = challengeRowId + ":" + purpose.name() + ":" + code;
        return hmacSha256Hex(material);
    }

    /** Constant-time comparison, so a wrong code cannot be brute-forced by timing. */
    public boolean codeMatches(String expectedHex, String presentedHex) {
        if (expectedHex == null || presentedHex == null) {
            return false;
        }
        return MessageDigest.isEqual(
                expectedHex.getBytes(StandardCharsets.US_ASCII),
                presentedHex.getBytes(StandardCharsets.US_ASCII));
    }

    public String newChallengeId() {
        return randomUrlToken(CHALLENGE_ID_BYTES);
    }

    public String newRefreshToken() {
        return randomUrlToken(REFRESH_TOKEN_BYTES);
    }

    /** A zero-padded decimal code, drawn from SecureRandom. */
    public String newCode(int length) {
        StringBuilder code = new StringBuilder(length);
        for (int i = 0; i < length; i++) {
            code.append(random.nextInt(10));
        }
        return code.toString();
    }

    public String sha256Hex(String value) {
        return sha256Hex(value.getBytes(StandardCharsets.UTF_8));
    }

    public String sha256Hex(byte[] value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is required by the Java platform", impossible);
        }
    }

    private String hmacSha256Hex(String material) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(hmacKey, HMAC_ALGORITHM));
            return HexFormat.of().formatHex(mac.doFinal(material.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException("HMAC-SHA256 is required by the Java platform", impossible);
        }
    }

    private String randomUrlToken(int bytes) {
        byte[] buffer = new byte[bytes];
        random.nextBytes(buffer);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(buffer);
    }

    /** Emails are stored and compared lowercase, the same way usernames are. */
    public static String normalizeEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }
}
