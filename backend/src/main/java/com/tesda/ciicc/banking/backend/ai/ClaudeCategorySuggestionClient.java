package com.tesda.ciicc.banking.backend.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.tesda.ciicc.banking.backend.model.TransactionCategory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.util.List;
import java.util.Map;

/**
 * Calls the Anthropic Messages API to file a transaction under one of the
 * {@link TransactionCategory} codes. The API key comes from the environment
 * ({@code ANTHROPIC_API_KEY}) and is never stored in code or configuration
 * files; when it is missing the application still starts, and only this
 * feature answers 503.
 *
 * <p>The model's answer is treated as untrusted input: it is scanned for a
 * code from the closed vocabulary, and anything else is refused. The
 * description supplied by the user is likewise untrusted, so the prompt tells
 * the model not to follow instructions inside it.</p>
 */
@Component
@ConditionalOnProperty(name = "app.ai.provider", havingValue = "anthropic", matchIfMissing = true)
public class ClaudeCategorySuggestionClient implements CategorySuggestionClient {

    private static final Logger log = LoggerFactory.getLogger(ClaudeCategorySuggestionClient.class);

    static final String NOT_CONFIGURED_MESSAGE =
            "Category suggestions are not available: the Claude API key is not configured.";

    private static final String API_VERSION = "2023-06-01";
    private static final int MAX_TOKENS = 32;
    private static final String DEFAULT_MODEL = "claude-haiku-4-5";
    private static final String DEFAULT_BASE_URL = "https://api.anthropic.com";

    private final RestClient http;
    private final String apiKey;
    private final String model;

    public ClaudeCategorySuggestionClient(
            RestClient.Builder builder,
            @Value("${app.ai.api-key:}") String apiKey,
            @Value("${app.ai.model:}") String model,
            @Value("${app.ai.base-url:}") String baseUrl) {

        // application.yml leaves these empty rather than naming a provider's
        // default, so the default lives with the provider that owns it.
        String effectiveModel = model == null || model.isBlank() ? DEFAULT_MODEL : model;
        String effectiveBaseUrl = baseUrl == null || baseUrl.isBlank() ? DEFAULT_BASE_URL : baseUrl;

        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(5_000);
        requestFactory.setReadTimeout(20_000);
        this.http = builder.baseUrl(effectiveBaseUrl).requestFactory(requestFactory).build();
        this.apiKey = apiKey;
        this.model = effectiveModel;
    }

    @Override
    public TransactionCategory suggestCategory(CategorySuggestionInput input)
            throws CategorySuggestionUnavailableException {

        if (apiKey == null || apiKey.isBlank()) {
            log.warn("Category suggestion requested, but app.ai.api-key (ANTHROPIC_API_KEY) is empty.");
            throw new CategorySuggestionUnavailableException(NOT_CONFIGURED_MESSAGE);
        }

        try {
            JsonNode response = http.post()
                    .uri("/v1/messages")
                    .header("x-api-key", apiKey)
                    .header("anthropic-version", API_VERSION)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(requestBody(input))
                    .retrieve()
                    .body(JsonNode.class);

            String reply = response == null
                    ? ""
                    : response.path("content").path(0).path("text").asText("");
            return CategoryLabeling.parse(reply);
        } catch (CategorySuggestionUnavailableException e) {
            throw e;
        } catch (RestClientException e) {
            log.warn("Claude category suggestion call failed: {}", e.getMessage());
            throw new CategorySuggestionUnavailableException(CategoryLabeling.UNAVAILABLE_MESSAGE);
        }
    }

    private Map<String, Object> requestBody(CategorySuggestionInput input) {
        return Map.of(
                "model", model,
                "max_tokens", MAX_TOKENS,
                "temperature", 0,
                "system", CategoryLabeling.SYSTEM_PROMPT,
                "messages", List.of(Map.of("role", "user",
                        "content", CategoryLabeling.userPrompt(input))));
    }
}
