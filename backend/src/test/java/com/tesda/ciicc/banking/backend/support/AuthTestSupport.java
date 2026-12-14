package com.tesda.ciicc.banking.backend.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tesda.ciicc.banking.backend.auth.CapturingOtpDelivery;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Drives the two-step auth flow over HTTP for the integration tests. Nothing
 * here reaches inside the services: the code is read from the capturing
 * mailbox exactly the way a person reads their inbox, so the tests exercise
 * the same endpoints the frontend uses.
 */
public final class AuthTestSupport {

    private final MockMvc mvc;
    private final CapturingOtpDelivery mailbox;
    private final ObjectMapper json = new ObjectMapper();

    public AuthTestSupport(MockMvc mvc, CapturingOtpDelivery mailbox) {
        this.mvc = mvc;
        this.mailbox = mailbox;
    }

    /** Every helper-created customer uses this address. */
    public static String emailFor(String username) {
        return username + "@example.test";
    }

    public void register(String username, String password) throws Exception {
        register(username, emailFor(username), password);
    }

    public void register(String username, String email, String password) throws Exception {
        mvc.perform(post("/api/auth/register")
                        .contentType("application/json")
                        .content("{\"username\":\"" + username + "\",\"email\":\"" + email
                                + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isAccepted());
    }

    /** The login step: returns the challenge id and mails the code. */
    public String loginChallengeId(String username, String password) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsString()).get("challengeId").asText();
    }

    public JsonNode verify(String challengeId, String code) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/otp/verify")
                        .contentType("application/json")
                        .content("{\"challengeId\":\"" + challengeId + "\",\"code\":\"" + code + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return json.readTree(result.getResponse().getContentAsString());
    }

    public String accessToken(String username, String password) throws Exception {
        String challengeId = loginChallengeId(username, password);
        return verify(challengeId, mailbox.latestCode()).get("accessToken").asText();
    }

    public String refreshToken(String username, String password) throws Exception {
        String challengeId = loginChallengeId(username, password);
        return verify(challengeId, mailbox.latestCode()).get("refreshToken").asText();
    }

    public String latestCode(String email) {
        return mailbox.latestCode(email);
    }

    /** Forgot-password mail is queued asynchronously; wait briefly for it to land. */
    public String awaitLatestCode(String email) throws InterruptedException {
        return await(() -> mailbox.latest(email).map(CapturingOtpDelivery.SentCode::code).orElse(null),
                "a code for " + email);
    }

    public boolean awaitNotice(String email, String fragment) throws InterruptedException {
        await(() -> mailbox.notices(email).stream()
                        .anyMatch(notice -> notice.subject().contains(fragment)
                                || notice.body().contains(fragment)) ? "yes" : null,
                "a notice containing '" + fragment + "' for " + email);
        return true;
    }

    private String await(java.util.function.Supplier<String> probe, String what)
            throws InterruptedException {
        long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
        while (System.nanoTime() < deadline) {
            String value = probe.get();
            if (value != null) {
                return value;
            }
            Thread.sleep(25);
        }
        throw new AssertionError("Timed out waiting for " + what);
    }
}
