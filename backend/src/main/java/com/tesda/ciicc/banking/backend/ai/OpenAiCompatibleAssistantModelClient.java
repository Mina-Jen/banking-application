package com.tesda.ciicc.banking.backend.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tool-calling assistant client for any server that speaks the OpenAI
 * chat-completions format. Selected with {@code AI_PROVIDER=openai}.
 *
 * <p>The two formats agree on intent and differ only in layout, and the
 * difference that matters here is where a tool answer goes: this application
 * carries tool results inside a user message because that is what the Messages
 * API wants, while the OpenAI format expects one message per result with
 * {@code role: "tool"}. {@link #encodeConversation} performs that flattening,
 * verified request by request against a local Ollama server.</p>
 *
 * <p>Model input is still untrusted: names and arguments are handed to
 * {@code AssistantTools}, which ignores anything outside its own fixed
 * vocabulary, and the caller's identity never passes through this class.</p>
 */
@Component
@ConditionalOnProperty(name = "app.ai.provider", havingValue = "openai")
public class OpenAiCompatibleAssistantModelClient implements AssistantModelClient {

    private static final Logger log =
            LoggerFactory.getLogger(OpenAiCompatibleAssistantModelClient.class);

    static final String UNAVAILABLE_MESSAGE =
            "The banking assistant is temporarily unavailable. Please try again later.";

    private static final ObjectMapper ARGUMENTS = new ObjectMapper();
    private static final String DEFAULT_MODEL = "qwen2.5:3b";
    private static final String DEFAULT_BASE_URL = "http://localhost:11434";

    private final RestClient http;
    private final String apiKey;
    private final String model;
    private final int maxTokens;

    public OpenAiCompatibleAssistantModelClient(
            RestClient.Builder builder,
            @Value("${app.ai.api-key:}") String apiKey,
            @Value("${app.ai.model:}") String model,
            @Value("${app.ai.base-url:}") String baseUrl,
            @Value("${app.ai.assistant-max-tokens:1024}") int maxTokens) {

        // application.yml leaves these empty rather than naming a provider's
        // default, so the default lives with the provider that owns it.
        String effectiveModel = model == null || model.isBlank() ? DEFAULT_MODEL : model;
        String effectiveBaseUrl = baseUrl == null || baseUrl.isBlank() ? DEFAULT_BASE_URL : baseUrl;

        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(5_000);
        // A locally loaded model answers in about a second once warm but spends
        // its first seconds loading weights, so this is well above the Claude
        // client's 30s. Measured: 11s cold, 0.8s warm.
        //
        // Pick a model with no reasoning budget for this. One Ollama request to
        // a thinking model spent 2,447 hidden tokens to answer a single tool
        // call, and every documented switch for turning that off was ignored.
        requestFactory.setReadTimeout(60_000);
        this.http = builder.baseUrl(effectiveBaseUrl).requestFactory(requestFactory).build();
        this.apiKey = apiKey;
        this.model = effectiveModel;
        this.maxTokens = maxTokens;
    }

    @Override
    public AssistantTurn complete(String systemPrompt, List<AssistantMessage> conversation,
                                  List<AssistantToolSpec> tools) throws AssistantUnavailableException {

        try {
            JsonNode response = http.post()
                    .uri("/v1/chat/completions")
                    .headers(this::applyAuth)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(requestBody(systemPrompt, conversation, tools))
                    .retrieve()
                    .body(JsonNode.class);
            return parseTurn(response);
        } catch (AssistantUnavailableException e) {
            throw e;
        } catch (RestClientException e) {
            log.warn("Assistant call to {} failed: {}", model, e.getMessage());
            throw new AssistantUnavailableException(UNAVAILABLE_MESSAGE);
        }
    }

    private void applyAuth(HttpHeaders headers) {
        if (apiKey != null && !apiKey.isBlank()) {
            headers.setBearerAuth(apiKey);
        }
    }

    private Map<String, Object> requestBody(String systemPrompt, List<AssistantMessage> conversation,
                                            List<AssistantToolSpec> tools) {
        List<Map<String, Object>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", systemPrompt));
        messages.addAll(encodeConversation(conversation));

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", model);
        body.put("max_tokens", maxTokens);
        body.put("temperature", 0);
        body.put("messages", messages);
        if (!tools.isEmpty()) {
            body.put("tools", tools.stream()
                    .map(OpenAiCompatibleAssistantModelClient::encodeTool)
                    .toList());
        }
        return body;
    }

    static List<Map<String, Object>> encodeConversation(List<AssistantMessage> conversation) {
        List<Map<String, Object>> encoded = new ArrayList<>();
        for (AssistantMessage message : conversation) {
            StringBuilder text = new StringBuilder();
            List<Map<String, Object>> toolCalls = new ArrayList<>();
            List<Map<String, Object>> toolResults = new ArrayList<>();

            for (AssistantBlock block : message.content()) {
                if (block instanceof AssistantText asText) {
                    if (!text.isEmpty()) {
                        text.append('\n');
                    }
                    text.append(asText.text());
                } else if (block instanceof AssistantToolUse use) {
                    toolCalls.add(Map.of(
                            "id", use.id(),
                            "type", "function",
                            "function", Map.of("name", use.name(),
                                    "arguments", use.input().toString())));
                } else if (block instanceof AssistantToolResult result) {
                    toolResults.add(Map.of(
                            "role", "tool",
                            "tool_call_id", result.toolUseId(),
                            "content", result.content()));
                }
            }

            if (!toolResults.isEmpty()) {
                encoded.addAll(toolResults);
                continue;
            }

            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("role", message.role());
            entry.put("content", text.toString());
            if (!toolCalls.isEmpty()) {
                entry.put("tool_calls", toolCalls);
            }
            encoded.add(entry);
        }
        return encoded;
    }

    static Map<String, Object> encodeTool(AssistantToolSpec tool) {
        return Map.of(
                "type", "function",
                "function", Map.of("name", tool.name(),
                        "description", tool.description(),
                        "parameters", tool.inputSchema()));
    }

    /**
     * Reads the text and tool calls of one answer. Tool arguments arrive as a
     * JSON string in this format, and a reply that is not parseable becomes an
     * empty object so {@code AssistantTools} rejects it instead of guessing.
     */
    static AssistantTurn parseTurn(JsonNode response) {
        JsonNode message = response == null
                ? null
                : response.path("choices").path(0).path("message");
        if (message == null || message.isMissingNode()) {
            log.warn("Assistant returned no message to read.");
            throw new AssistantUnavailableException(UNAVAILABLE_MESSAGE);
        }

        List<AssistantBlock> blocks = new ArrayList<>();
        String text = message.path("content").asText("");
        if (!text.isBlank()) {
            blocks.add(new AssistantText(text));
        }
        for (JsonNode call : message.path("tool_calls")) {
            JsonNode function = call.path("function");
            JsonNode arguments;
            try {
                String raw = function.path("arguments").asText("");
                arguments = raw.isBlank()
                        ? JsonNodeFactory.instance.objectNode()
                        : ARGUMENTS.readTree(raw);
            } catch (Exception e) {
                arguments = JsonNodeFactory.instance.objectNode();
            }
            if (!arguments.isObject()) {
                arguments = JsonNodeFactory.instance.objectNode();
            }
            blocks.add(new AssistantToolUse(call.path("id").asText(""),
                    function.path("name").asText(""), arguments));
        }

        if (blocks.isEmpty()) {
            log.warn("Assistant returned no usable content.");
            throw new AssistantUnavailableException(UNAVAILABLE_MESSAGE);
        }
        return new AssistantTurn(blocks);
    }
}
