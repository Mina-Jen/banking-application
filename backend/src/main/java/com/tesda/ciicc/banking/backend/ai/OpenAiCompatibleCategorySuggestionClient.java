package com.tesda.ciicc.banking.backend.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.tesda.ciicc.banking.backend.model.TransactionCategory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.util.List;
import java.util.Map;

/**
 * Calls any server that speaks the OpenAI chat-completions format: Ollama on a
 * local machine, or a hosted endpoint such as Google's. Selected with
 * {@code AI_PROVIDER=openai}, which needs no code change to switch vendor.
 *
 * <p>A blank key is allowed here, unlike the Claude client. A model server on
 * {@code localhost} has no key by design, so refusing to call it would make the
 * free option unusable; a hosted server that does need one answers 401, which
 * this class already turns into the same clean 503.</p>
 */
@Component
@ConditionalOnProperty(name = "app.ai.provider", havingValue = "openai")
public class OpenAiCompatibleCategorySuggestionClient implements CategorySuggestionClient {

    private static final Logger log =
            LoggerFactory.getLogger(OpenAiCompatibleCategorySuggestionClient.class);

    private static final int MAX_TOKENS = 32;
    private static final String DEFAULT_MODEL = "qwen2.5:3b";
    private static final String DEFAULT_BASE_URL = "http://localhost:11434";

    private final RestClient http;
    private final String apiKey;
    private final String model;

    public OpenAiCompatibleCategorySuggestionClient(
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
        // Longer than the Claude client: a local model spends its first seconds
        // loading weights, and answering from cold took ~11s measured on a 4 GB
        // laptop model.
        requestFactory.setReadTimeout(60_000);
        this.http = builder.baseUrl(effectiveBaseUrl).requestFactory(requestFactory).build();
        this.apiKey = apiKey;
        this.model = effectiveModel;
    }

    @Override
    public TransactionCategory suggestCategory(CategorySuggestionInput input)
            throws CategorySuggestionUnavailableException {

        try {
            JsonNode response = http.post()
                    .uri("/v1/chat/completions")
                    .headers(this::applyAuth)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(requestBody(input))
                    .retrieve()
                    .body(JsonNode.class);

            String reply = response == null
                    ? ""
                    : response.path("choices").path(0).path("message").path("content").asText("");
            return CategoryLabeling.parse(reply);
        } catch (CategorySuggestionUnavailableException e) {
            throw e;
        } catch (RestClientException e) {
            log.warn("Category suggestion call to {} failed: {}", model, e.getMessage());
            throw new CategorySuggestionUnavailableException(CategoryLabeling.UNAVAILABLE_MESSAGE);
        }
    }

    private void applyAuth(HttpHeaders headers) {
        if (apiKey != null && !apiKey.isBlank()) {
            headers.setBearerAuth(apiKey);
        }
    }

    Map<String, Object> requestBody(CategorySuggestionInput input) {
        return Map.of(
                "model", model,
                "max_tokens", MAX_TOKENS,
                "temperature", 0,
                "messages", List.of(
                        Map.of("role", "system", "content", CategoryLabeling.SYSTEM_PROMPT),
                        Map.of("role", "user", "content", CategoryLabeling.userPrompt(input))));
    }
}
