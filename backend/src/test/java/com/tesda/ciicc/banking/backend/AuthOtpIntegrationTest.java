package com.tesda.ciicc.banking.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tesda.ciicc.banking.backend.auth.CapturingOtpDelivery;
import com.tesda.ciicc.banking.backend.auth.MailDeliveryException;
import com.tesda.ciicc.banking.backend.support.AuthTestSupport;
import com.tesda.ciicc.banking.backend.support.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The email-OTP requirements against real MySQL: hashed codes, persistent
 * failed attempts, single use under a row lock, resend replacement, silent
 * forgot-password, reset revocation, refresh rotation with reuse detection,
 * and the stricter admin rules. The clock is moved by hand, so TTL and
 * cooldown tests do not sleep.
 */
@SpringBootTest(properties = {
        "JWT_SECRET=otp-integration-secret-0123456789abcdef",
        "ADMIN_PASSWORD=otp-admin-password",
        "ADMIN_EMAIL=admin@sinag.test",
        "spring.datasource.hikari.maximum-pool-size=8"
})
@AutoConfigureMockMvc
@Import(AuthOtpIntegrationTest.FixedClockConfig.class)
@Testcontainers(disabledWithoutDocker = true)
class AuthOtpIntegrationTest {

    private static final Instant BASE = Instant.parse("2026-10-27T08:00:00Z");
    private static final MutableClock CLOCK = new MutableClock(BASE);
    private static final String ADMIN_EMAIL = "admin@sinag.test";

    @Container
    @ServiceConnection
    private static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4")
            .withUrlParam("sslMode", "DISABLED")
            .withUrlParam("allowPublicKeyRetrieval", "true");

    @TestConfiguration
    static class FixedClockConfig {
        @Bean
        @Primary
        Clock testClock() {
            return CLOCK;
        }
    }

    @Autowired
    private MockMvc mvc;

    @MockitoSpyBean
    private CapturingOtpDelivery mailbox;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private PasswordEncoder encoder;

    private final ObjectMapper json = new ObjectMapper();
    private AuthTestSupport auth;

    @BeforeEach
    void reset() {
        CLOCK.set(BASE);
        mailbox.clear();
        auth = new AuthTestSupport(mvc, mailbox);
    }

    // =====================================================================
    //  Full sign-in
    // =====================================================================

    @Test
    void registerThenLoginNeedsTheEmailedCodeAndNeverReturnsTokensEarly() throws Exception {
        String user = "flow-user";
        String email = AuthTestSupport.emailFor(user);
        String password = "flow-password-1";

        MvcResult registered = register(user, email, password);
        JsonNode registration = body(registered);
        assertFalse(registration.has("accessToken"));
        assertTrue(registration.get("maskedEmail").asText().contains("***"));
        assertFalse(registration.get("maskedEmail").asText().contains(email));
        // Registering does not prove the address: the account stays unverified
        // until the emailed code comes back.
        assertEquals(1, count("select count(*) from users where username = ? and email_verified_at is null",
                user));

        JsonNode login = body(login(user, password));
        assertEquals("OTP_REQUIRED", login.get("status").asText());
        assertFalse(login.has("accessToken"));
        assertFalse(login.has("refreshToken"));
        assertTrue(login.get("challengeId").asText().length() >= 20);

        String code = mailbox.latestCode(email);
        JsonNode tokens = body(verify(login.get("challengeId").asText(), code));
        assertEquals("Bearer", tokens.get("tokenType").asText());
        assertFalse(tokens.get("refreshToken").asText().isBlank());

        mvc.perform(get("/api/accounts").header("Authorization", bearer(tokens.get("accessToken").asText())))
                .andExpect(status().isOk());

        assertEquals(1, count("select count(*) from users where username = ? and email_verified_at is not null",
                user));
        assertEquals(1, count("select count(*) from refresh_tokens t join users u on t.user_id = u.id "
                + "where u.username = ?", user));

        // The database holds hashes only: neither the digits nor the raw
        // challenge id can be read back from the row.
        Map<String, Object> challenge = jdbc.queryForMap(
                "select challenge_hash, code_hash, consumed_at from auth_challenges c "
                        + "join users u on c.user_id = u.id where u.username = ? order by c.id desc limit 1",
                user);
        assertEquals(64, ((String) challenge.get("challenge_hash")).length());
        assertEquals(64, ((String) challenge.get("code_hash")).length());
        assertFalse(code.equals(challenge.get("code_hash")));
        assertFalse(login.get("challengeId").asText().equals(challenge.get("challenge_hash")));
        assertNotNull(challenge.get("consumed_at"));

        List<String> actions = jdbc.queryForList(
                "select action from audit_log where username = ?", String.class, user);
        assertTrue(actions.contains("REGISTER"));
        assertTrue(actions.contains("OTP_SENT"));
        assertTrue(actions.contains("OTP_VERIFIED"));
        assertTrue(actions.contains("LOGIN_SUCCESS"));

        // Audit details never quote the code, the challenge id or the full address.
        List<String> details = jdbc.queryForList(
                "select details from audit_log where username = ?", String.class, user);
        for (String detail : details) {
            if (detail == null) {
                continue;
            }
            assertFalse(detail.contains(code), "audit detail leaks the code: " + detail);
            assertFalse(detail.contains(login.get("challengeId").asText()),
                    "audit detail leaks the challenge id: " + detail);
            assertFalse(detail.contains(email), "audit detail leaks the full email: " + detail);
        }
    }

    @Test
    void aSecondLoginInvalidatesTheFirstChallenge() throws Exception {
        String user = "two-logins";
        String email = AuthTestSupport.emailFor(user);
        String password = "two-logins-password-1";
        register(user, email, password);

        String firstChallenge = body(login(user, password)).get("challengeId").asText();
        String firstCode = mailbox.latestCode(email);
        String secondChallenge = body(login(user, password)).get("challengeId").asText();
        String secondCode = mailbox.latestCode(email);

        verifyRejected(firstChallenge, firstCode);
        assertEquals(200, verifyStatus(secondChallenge, secondCode));
    }

    // =====================================================================
    //  Failed attempts and locking
    // =====================================================================

    @Test
    void everyWrongCodeIsPersistedAndTheLastOneLocksTheChallenge() throws Exception {
        String user = "lock-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "lock-password-1");
        String challengeId = body(login(user, "lock-password-1")).get("challengeId").asText();
        String code = mailbox.latestCode(email);

        for (int attempt = 1; attempt <= 4; attempt++) {
            verifyRejected(challengeId, "000000");
            // The request failed, but the attempt counter moved and committed.
            assertEquals(attempt, attemptsOf(user));
        }

        mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, "000000")))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
        assertEquals(5, attemptsOf(user));

        // Even the right code is refused once the budget is spent.
        mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, code)))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void twoParallelCorrectVerificationsProduceExactlyOneSuccess() throws Exception {
        String user = "race-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "race-password-1");
        String challengeId = body(login(user, "race-password-1")).get("challengeId").asText();
        String code = mailbox.latestCode(email);

        CountDownLatch start = new CountDownLatch(1);
        Callable<Integer> attempt = () -> {
            start.await();
            return verifyStatus(challengeId, code);
        };
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> first = pool.submit(attempt);
            Future<Integer> second = pool.submit(attempt);
            start.countDown();
            List<Integer> statuses = List.of(first.get(10, TimeUnit.SECONDS),
                    second.get(10, TimeUnit.SECONDS));
            assertEquals(1, statuses.stream().filter(status -> status == 200).count(),
                    "statuses: " + statuses);
            assertEquals(1, statuses.stream().filter(status -> status == 400).count(),
                    "statuses: " + statuses);
        } finally {
            pool.shutdownNow();
        }
        // The registration challenge was retired when login issued its own, so
        // both rows are consumed; what proves single use is that only ONE pair
        // of tokens was minted by the two racing verifications.
        assertEquals(2, count("select count(*) from auth_challenges c join users u on c.user_id = u.id "
                + "where u.username = ? and c.consumed_at is not null", user));
        assertEquals(1, count("select count(*) from refresh_tokens t join users u on t.user_id = u.id "
                + "where u.username = ?", user));
    }

    // =====================================================================
    //  Resend and expiry
    // =====================================================================

    @Test
    void resendWaitsForTheCooldownReplacesTheCodeAndKeepsTheAttemptCount() throws Exception {
        String user = "resend-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "resend-password-1");
        String challengeId = body(login(user, "resend-password-1")).get("challengeId").asText();
        String oldCode = mailbox.latestCode(email);

        verifyRejected(challengeId, "000000");
        assertEquals(1, attemptsOf(user));

        resend(challengeId).andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"));

        CLOCK.advance(Duration.ofSeconds(31));
        resend(challengeId).andExpect(status().isOk())
                .andExpect(jsonPath("$.expiresAt").exists())
                .andExpect(jsonPath("$.resendAvailableAt").exists());
        String newCode = mailbox.latestCode(email);
        assertEquals(1, attemptsOf(user), "a resend must not restore guesses");

        verifyRejected(challengeId, oldCode);
        assertEquals(200, verifyStatus(challengeId, newCode));
    }

    @Test
    void anExpiredChallengeIsRejectedEvenWithTheCorrectCode() throws Exception {
        String user = "expired-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "expired-password-1");
        String challengeId = body(login(user, "expired-password-1")).get("challengeId").asText();
        String code = mailbox.latestCode(email);

        CLOCK.advance(Duration.ofMinutes(5).plusSeconds(1));
        verifyRejected(challengeId, code);
    }

    // =====================================================================
    //  Forgot password
    // =====================================================================

    @Test
    void forgotPasswordAnswersIdenticallyForKnownAndUnknownAddresses() throws Exception {
        String user = "forgot-known";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "forgot-password-1");

        MvcResult known = forgot(email).andExpect(status().isAccepted()).andReturn();
        MvcResult unknown = forgot("nobody-here@example.test")
                .andExpect(status().isAccepted()).andReturn();

        assertEquals(unknown.getResponse().getContentAsString(),
                known.getResponse().getContentAsString());
        assertEquals(0, known.getResponse().getContentAsByteArray().length);
        assertEquals(0, unknown.getResponse().getContentAsByteArray().length);

        // Only the known address actually receives a code, and that delivery is
        // off the request thread.
        String code = auth.awaitLatestCode(email);
        assertEquals(6, code.length());
    }

    @Test
    void resetChangesThePasswordRevokesEverySessionAndIssuesNoTokens() throws Exception {
        String user = "reset-user";
        String email = AuthTestSupport.emailFor(user);
        String oldPassword = "reset-old-password-1";
        String newPassword = "reset-new-password-2";
        register(user, email, oldPassword);
        JsonNode tokens = signIn(user, oldPassword, email);
        String oldRefresh = tokens.get("refreshToken").asText();
        String oldAccess = tokens.get("accessToken").asText();

        forgot(email).andExpect(status().isAccepted());
        String code = auth.awaitLatestCode(email);

        MvcResult reset = mvc.perform(post("/api/auth/password/reset")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "email", email, "code", code, "newPassword", newPassword))))
                .andExpect(status().isNoContent())
                .andReturn();
        assertEquals(0, reset.getResponse().getContentAsByteArray().length);

        assertEquals(1, count("select count(*) from users where username = ? "
                + "and password_changed_at is not null", user));
        assertEquals(0, count("select count(*) from refresh_tokens t join users u on t.user_id = u.id "
                + "where u.username = ? and t.revoked_at is null", user));

        // The old refresh token is dead; the old password no longer signs in.
        refresh(oldRefresh).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", user, "password", oldPassword))))
                .andExpect(status().isUnauthorized());

        // The new password works, and the reset itself did not sign anyone in.
        String newChallenge = body(login(user, newPassword)).get("challengeId").asText();
        assertEquals(200, verifyStatus(newChallenge, mailbox.latestCode(email)));

        // Access tokens are not tracked; they expire naturally within 15 minutes.
        mvc.perform(get("/api/accounts").header("Authorization", bearer(oldAccess)))
                .andExpect(status().isOk());

        assertTrue(auth.awaitNotice(email, "password was changed"));
        List<String> actions = jdbc.queryForList(
                "select action from audit_log where username = ?", String.class, user);
        assertTrue(actions.contains("PASSWORD_RESET_REQUESTED"));
        assertTrue(actions.contains("PASSWORD_RESET_COMPLETED"));
        assertTrue(actions.contains("SESSIONS_REVOKED"));
    }

    @Test
    void resetValidatesTheNewPasswordBeforeSpendingACodeAttempt() throws Exception {
        String user = "reset-order";
        String email = AuthTestSupport.emailFor(user);
        String password = "reset-order-password-1";
        register(user, email, password);
        forgot(email).andExpect(status().isAccepted());
        String code = auth.awaitLatestCode(email);

        // Same as the current password: a 422, and no attempt is consumed.
        reset(email, code, password).andExpect(status().isUnprocessableEntity());
        // Too short: also a 422 before the code is looked at.
        reset(email, code, "short").andExpect(status().isUnprocessableEntity());
        assertEquals(0, resetAttemptsOf(user));

        // A wrong code now does spend one attempt...
        reset(email, "000000", "reset-order-password-2").andExpect(status().isBadRequest());
        assertEquals(1, resetAttemptsOf(user));
        // ...and the correct code still works.
        reset(email, code, "reset-order-password-2").andExpect(status().isNoContent());
    }

    @Test
    void aWrongExpiredOrUnknownResetCodeAnswersTheSameBadRequest() throws Exception {
        String user = "reset-enum";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "reset-enum-password-1");
        forgot(email).andExpect(status().isAccepted());
        auth.awaitLatestCode(email);

        MvcResult wrongCode = reset(email, "000000", "reset-enum-password-2")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Invalid or expired code."))
                .andReturn();
        MvcResult unknownAddress = reset("unknown-reset@example.test", "123456", "reset-enum-password-2")
                .andExpect(status().isBadRequest())
                .andReturn();
        assertEquals(unknownAddress.getResponse().getContentAsString(),
                wrongCode.getResponse().getContentAsString());
    }

    @Test
    void aResetCodeCannotBeUsedForAnotherUserOrAPasswordChangeCannotUseALoginCode() throws Exception {
        String alice = "reset-alice";
        String aliceEmail = AuthTestSupport.emailFor(alice);
        register(alice, aliceEmail, "reset-alice-password-1");
        forgot(aliceEmail).andExpect(status().isAccepted());
        String aliceCode = auth.awaitLatestCode(aliceEmail);

        String bob = "reset-bob";
        String bobEmail = AuthTestSupport.emailFor(bob);
        register(bob, bobEmail, "reset-bob-password-1");

        // Alice's code does not work against Bob's account.
        reset(bobEmail, aliceCode, "reset-bob-password-2").andExpect(status().isBadRequest());

        // A LOGIN/EMAIL_VERIFY code is not a reset code.
        String bobLoginChallenge = body(login(bob, "reset-bob-password-1")).get("challengeId").asText();
        String bobLoginCode = mailbox.latestCode(bobEmail);
        reset(bobEmail, bobLoginCode, "reset-bob-password-2").andExpect(status().isBadRequest());

        // The sign-in challenge itself still works for sign-in.
        assertEquals(200, verifyStatus(bobLoginChallenge, bobLoginCode));
    }

    // =====================================================================
    //  Refresh rotation and logout
    // =====================================================================

    @Test
    void refreshRotatesAndReuseOfARevokedTokenRevokesTheWholeFamily() throws Exception {
        String user = "refresh-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "refresh-password-1");
        JsonNode first = signIn(user, "refresh-password-1", email);
        String firstRefresh = first.get("refreshToken").asText();

        JsonNode second = body(refresh(firstRefresh).andExpect(status().isOk()).andReturn());
        String secondRefresh = second.get("refreshToken").asText();
        assertFalse(firstRefresh.equals(secondRefresh));

        // Replaying the old token is the theft signal: the family dies, so the
        // token from the legitimate rotation stops working too.
        refresh(firstRefresh).andExpect(status().isUnauthorized());
        refresh(secondRefresh).andExpect(status().isUnauthorized());

        assertEquals(0, count("select count(*) from refresh_tokens t join users u on t.user_id = u.id "
                + "where u.username = ? and t.revoked_at is null", user));
    }

    @Test
    void logoutRevokesTheRefreshToken() throws Exception {
        String user = "logout-user";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "logout-password-1");
        String refreshToken = signIn(user, "logout-password-1", email).get("refreshToken").asText();

        mvc.perform(post("/api/auth/logout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("refreshToken", refreshToken))))
                .andExpect(status().isNoContent());
        refresh(refreshToken).andExpect(status().isUnauthorized());
    }

    // =====================================================================
    //  Admin
    // =====================================================================

    @Test
    void adminHasAShorterBudgetGetsAnEmailOnEverySignInAndLocksAfterThreeGuesses() throws Exception {
        String challengeId = body(login("admin", "otp-admin-password")).get("challengeId").asText();
        String code = mailbox.latestCode(ADMIN_EMAIL);

        assertEquals(300L, jdbc.queryForObject(
                "select timestampdiff(second, last_sent_at, expires_at) from auth_challenges c "
                        + "join users u on c.user_id = u.id where u.username = 'admin' "
                        + "order by c.id desc limit 1", Long.class));

        verifyRejected(challengeId, "000000");
        verifyRejected(challengeId, "000000");
        mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, "000000")))
                .andExpect(status().isTooManyRequests());
        // The correct code cannot rescue a locked admin challenge.
        mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, code)))
                .andExpect(status().isTooManyRequests());

        // A fresh challenge succeeds and sends the "new sign-in" notice.
        String freshChallenge = body(login("admin", "otp-admin-password")).get("challengeId").asText();
        assertEquals(200, verifyStatus(freshChallenge, mailbox.latestCode(ADMIN_EMAIL)));
        assertTrue(auth.awaitNotice(ADMIN_EMAIL, "New Sinag admin sign-in"));

        List<String> actions = jdbc.queryForList(
                "select action from audit_log where username = 'admin'", String.class);
        assertTrue(actions.contains("OTP_SENT"));
        assertTrue(actions.contains("OTP_FAILED"));
        assertTrue(actions.contains("OTP_LOCKED"));
        assertTrue(actions.contains("OTP_VERIFIED"));
        assertTrue(actions.contains("LOGIN_SUCCESS"));
    }

    // =====================================================================
    //  Registration hygiene and legacy users
    // =====================================================================

    @Test
    void duplicateUsernameAndDuplicateEmailGiveTheSameConflict() throws Exception {
        String first = "dupe-one";
        String email = AuthTestSupport.emailFor(first);
        register(first, email, "dupe-password-1");

        MvcResult duplicateUsername = mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", first,
                                "email", "other-" + email,
                                "password", "dupe-password-1"))))
                .andExpect(status().isConflict())
                .andReturn();
        MvcResult duplicateEmail = mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", "dupe-two",
                                "email", email,
                                "password", "dupe-password-1"))))
                .andExpect(status().isConflict())
                .andReturn();

        assertEquals(duplicateUsername.getResponse().getContentAsString(),
                duplicateEmail.getResponse().getContentAsString());
    }

    @Test
    void aLegacyAccountWithoutEmailLearnsThatOnlyAfterThePasswordIsProved() throws Exception {
        String user = "legacy-user";
        jdbc.update("insert into users (username, password_hash, role, enabled) values (?, ?, 'CUSTOMER', true)",
                user, encoder.encode("legacy-password-1"));

        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", user, "password", "wrong-password"))))
                .andExpect(status().isUnauthorized());

        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", user, "password", "legacy-password-1"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(
                        "Email not set for this account. Ask an administrator to add one."));
    }

    // =====================================================================
    //  Delivery failure
    // =====================================================================

    @Test
    void aFailedDeliveryAfterACorrectPasswordIs503AndNoCodeIsClaimed() throws Exception {
        String user = "mail-failure";
        String email = AuthTestSupport.emailFor(user);
        register(user, email, "mail-failure-password-1");

        doThrow(new MailDeliveryException("smtp is down", null))
                .when(mailbox).sendCode(eq(email), any(), any(), any());

        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", user, "password", "mail-failure-password-1"))))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.message").value("Could not send the code. Please try again."));
    }

    // =====================================================================
    //  Helpers
    // =====================================================================

    private MvcResult register(String username, String email, String password) throws Exception {
        return mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", username, "email", email, "password", password))))
                .andExpect(status().isAccepted())
                .andReturn();
    }

    private MvcResult login(String username, String password) throws Exception {
        return mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", username, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
    }

    private int loginStatus(String username, String password) throws Exception {
        return mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", username, "password", password))))
                .andReturn().getResponse().getStatus();
    }

    private MvcResult verify(String challengeId, String code) throws Exception {
        return mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, code)))
                .andExpect(status().isOk())
                .andReturn();
    }

    private void verifyRejected(String challengeId, String code) throws Exception {
        mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, code)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Invalid or expired code."));
    }

    private int verifyStatus(String challengeId, String code) throws Exception {
        return mvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(verifyBody(challengeId, code)))
                .andReturn().getResponse().getStatus();
    }

    private String verifyBody(String challengeId, String code) throws Exception {
        return json.writeValueAsString(Map.of("challengeId", challengeId, "code", code));
    }

    private JsonNode signIn(String username, String password, String email) throws Exception {
        String challengeId = body(login(username, password)).get("challengeId").asText();
        return body(verify(challengeId, mailbox.latestCode(email)));
    }

    private org.springframework.test.web.servlet.ResultActions forgot(String email) throws Exception {
        return mvc.perform(post("/api/auth/password/forgot")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email))));
    }

    private org.springframework.test.web.servlet.ResultActions reset(
            String email, String code, String newPassword) throws Exception {
        return mvc.perform(post("/api/auth/password/reset")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of(
                        "email", email, "code", code, "newPassword", newPassword))));
    }

    private org.springframework.test.web.servlet.ResultActions resend(String challengeId) throws Exception {
        return mvc.perform(post("/api/auth/otp/resend")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("challengeId", challengeId))));
    }

    private org.springframework.test.web.servlet.ResultActions refresh(String refreshToken) throws Exception {
        return mvc.perform(post("/api/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("refreshToken", refreshToken))));
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    private int attemptsOf(String username) {
        return count("select attempts from auth_challenges c join users u on c.user_id = u.id "
                + "where u.username = ? order by c.id desc limit 1", username);
    }

    private int resetAttemptsOf(String username) {
        return count("select attempts from auth_challenges c join users u on c.user_id = u.id "
                + "where u.username = ? and c.purpose = 'PASSWORD_RESET' order by c.id desc limit 1",
                username);
    }

    private int count(String sql, Object... args) {
        Integer value = jdbc.queryForObject(sql, Integer.class, args);
        return value == null ? 0 : value;
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }
}
