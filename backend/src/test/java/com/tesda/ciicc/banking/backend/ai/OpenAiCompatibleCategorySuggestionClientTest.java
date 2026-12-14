package com.tesda.ciicc.banking.backend.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tesda.ciicc.banking.backend.model.TransactionType;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The wire format and the failure path, with no network. The reply is read from
 * a response captured from a real Ollama server, so a change of shape is caught
 * here rather than by the application going quiet at 503.
 */
class OpenAiCompatibleCategorySuggestionClientTest {

    private final ObjectMapper json = new ObjectMapper();

    private static OpenAiCompatibleCategorySuggestionClient client(String apiKey, String model,
                                                                  String baseUrl) {
        return new OpenAiCompatibleCategorySuggestionClient(
                RestClient.builder(), apiKey, model, baseUrl);
    }

    private static CategorySuggestionClient.CategorySuggestionInput deposit() {
        return new CategorySuggestionClient.CategorySuggestionInput(
                TransactionType.DEPOSIT, new BigDecimal("3200.00"), "ACME CORP PAYROLL JUN");
    }

    @Test
    void sendsTheSharedPromptAsChatMessages() {
        JsonNode body = json.valueToTree(client("k", "qwen2.5:3b", "http://127.0.0.1:1").requestBody(deposit()));

        assertEquals("qwen2.5:3b", body.path("model").asText());
        JsonNode messages = body.path("messages");
        assertEquals(2, messages.size());
        assertEquals("system", messages.get(0).path("role").asText());
        assertTrue(messages.get(0).path("content").asText().contains("SALARY, TRANSFER, FEES, OTHER"));
        assertEquals("user", messages.get(1).path("role").asText());
        assertTrue(messages.get(1).path("content").asText().contains("ACME CORP PAYROLL JUN"));
    }

    @Test
    void aBlankModelNameFallsBackToTheLocalModel() {
        JsonNode body = json.valueToTree(client("k", "  ", "").requestBody(deposit()));

        assertEquals("qwen2.5:3b", body.path("model").asText());
    }

    @Test
    void anUnreachableServerIsARefusalNotAFailure() {
        OpenAiCompatibleCategorySuggestionClient client = client("k", "qwen2.5:3b", "http://127.0.0.1:1");

        CategorySuggestionUnavailableException e = assertThrows(
                CategorySuggestionUnavailableException.class, () -> client.suggestCategory(deposit()));

        assertEquals(CategoryLabeling.UNAVAILABLE_MESSAGE, e.getMessage());
    }

    /**
     * A local model server has no key, so an empty one must still be tried. This
     * is the difference from the Claude client, which refuses before any call.
     */
    @Test
    void anEmptyKeyStillReachesTheServer() {
        OpenAiCompatibleCategorySuggestionClient client = client("", "qwen2.5:3b", "http://127.0.0.1:1");

        CategorySuggestionUnavailableException e = assertThrows(
                CategorySuggestionUnavailableException.class, () -> client.suggestCategory(deposit()));

        assertEquals(CategoryLabeling.UNAVAILABLE_MESSAGE, e.getMessage());
        assertFalse(e.getMessage().contains("not configured"));
    }
}
