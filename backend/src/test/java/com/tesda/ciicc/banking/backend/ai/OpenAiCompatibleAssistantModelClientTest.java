package com.tesda.ciicc.banking.backend.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantMessage;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantText;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantToolResult;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantToolSpec;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantToolUse;
import com.tesda.ciicc.banking.backend.ai.AssistantModelClient.AssistantTurn;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Reading the OpenAI answer format and flattening this application's
 * conversation into it. The response fixtures are captured from a real local
 * Ollama server rather than written by hand, because the shapes that differ from
 * the Anthropic format are exactly the ones worth pinning down.
 */
class OpenAiCompatibleAssistantModelClientTest {

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void readsAToolCallFromARealServerReply() throws Exception {
        JsonNode response = json.readTree("""
                {"choices": [{"message": {"role": "assistant", "content": "",
                   "tool_calls": [{"id": "call_vw6z8hf3", "index": 0, "type": "function",
                     "function": {"name": "list_transactions",
                       "arguments": "{\\"accountNumber\\":\\"my_account_number\\",\\"days\\":7}"}}],
                   "finish_reason": "tool_calls"}}]}
                """);

        AssistantTurn turn = OpenAiCompatibleAssistantModelClient.parseTurn(response);

        assertTrue(turn.text().isEmpty());
        assertEquals(1, turn.toolUses().size());
        AssistantToolUse use = turn.toolUses().get(0);
        assertEquals("call_vw6z8hf3", use.id());
        assertEquals("list_transactions", use.name());
        assertEquals("my_account_number", use.input().path("accountNumber").asText());
        assertEquals(7, use.input().path("days").asInt());
    }

    @Test
    void readsATextAnswerFromARealServerReply() throws Exception {
        JsonNode response = json.readTree("""
                {"choices": [{"message": {"role": "assistant",
                   "content": "You have $15000.00 in your account named Maya Santos."}}]}
                """);

        AssistantTurn turn = OpenAiCompatibleAssistantModelClient.parseTurn(response);

        assertEquals("You have $15000.00 in your account named Maya Santos.", turn.text());
        assertTrue(turn.toolUses().isEmpty());
    }

    /**
     * The model's arguments are untrusted. Anything that is not a JSON object
     * becomes an empty one so AssistantTools rejects the call instead of
     * inventing a value for a required argument.
     */
    @Test
    void unreadableArgumentsBecomeAnEmptyObject() throws Exception {
        AssistantTurn broken = OpenAiCompatibleAssistantModelClient.parseTurn(json.readTree("""
                {"choices": [{"message": {"content": "", "tool_calls": [
                  {"id": "call_1", "function": {"name": "get_balance", "arguments": "not json"}}]}}]}
                """));
        assertTrue(broken.toolUses().get(0).input().isObject());
        assertTrue(broken.toolUses().get(0).input().isEmpty());

        AssistantTurn array = OpenAiCompatibleAssistantModelClient.parseTurn(json.readTree("""
                {"choices": [{"message": {"content": "", "tool_calls": [
                  {"id": "call_2", "function": {"name": "get_balance", "arguments": "[1,2]"}}]}}]}
                """));
        assertTrue(array.toolUses().get(0).input().isEmpty());
    }

    @Test
    void refusesAnAnswerWithNothingUsableInIt() throws Exception {
        assertThrows(AssistantUnavailableException.class,
                () -> OpenAiCompatibleAssistantModelClient.parseTurn(json.readTree("{\"choices\": []}")));
        assertThrows(AssistantUnavailableException.class,
                () -> OpenAiCompatibleAssistantModelClient.parseTurn(json.readTree(
                        "{\"choices\": [{\"message\": {\"content\": \"  \"}}]}")));
        assertThrows(AssistantUnavailableException.class,
                () -> OpenAiCompatibleAssistantModelClient.parseTurn(null));
    }

    /**
     * The layout difference that matters: this application carries tool results
     * inside a user message, and this format wants one message per result.
     */
    @Test
    void splitsToolResultsOutOfTheMessageTheyArriveIn() {
        List<AssistantMessage> conversation = List.of(
                new AssistantMessage("user", List.of(new AssistantText("What is my balance?"))),
                new AssistantMessage("assistant", List.of(
                        new AssistantToolUse("call_1", "list_accounts",
                                JsonNodeFactory.instance.objectNode()))),
                new AssistantMessage("user", List.of(
                        new AssistantToolResult("call_1", "[{\"balance\":\"15000.00\"}]"),
                        new AssistantToolResult("call_2", "[{\"balance\":\"20.00\"}]"))));

        List<Map<String, Object>> encoded =
                OpenAiCompatibleAssistantModelClient.encodeConversation(conversation);

        assertEquals(4, encoded.size());
        assertEquals("user", encoded.get(0).get("role"));
        assertEquals("What is my balance?", encoded.get(0).get("content"));

        assertEquals("assistant", encoded.get(1).get("role"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> calls = (List<Map<String, Object>>) encoded.get(1).get("tool_calls");
        assertEquals("call_1", calls.get(0).get("id"));
        @SuppressWarnings("unchecked")
        Map<String, Object> function = (Map<String, Object>) calls.get(0).get("function");
        assertEquals("list_accounts", function.get("name"));
        assertEquals("{}", function.get("arguments"));

        assertEquals("tool", encoded.get(2).get("role"));
        assertEquals("call_1", encoded.get(2).get("tool_call_id"));
        assertEquals("tool", encoded.get(3).get("role"));
        assertEquals("call_2", encoded.get(3).get("tool_call_id"));
    }

    @Test
    void wrapsEachToolAsAFunction() {
        AssistantToolSpec spec = new AssistantToolSpec("get_balance", "Read one balance",
                Map.of("type", "object", "properties", Map.of()));

        Map<String, Object> encoded = OpenAiCompatibleAssistantModelClient.encodeTool(spec);

        assertEquals("function", encoded.get("type"));
        @SuppressWarnings("unchecked")
        Map<String, Object> function = (Map<String, Object>) encoded.get("function");
        assertEquals("get_balance", function.get("name"));
        assertEquals("Read one balance", function.get("description"));
        assertEquals(Map.of("type", "object", "properties", Map.of()), function.get("parameters"));
    }
}
