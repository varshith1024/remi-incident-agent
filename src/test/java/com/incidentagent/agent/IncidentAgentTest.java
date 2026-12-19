package com.incidentagent.agent;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.incidentagent.incident.Incident;
import com.incidentagent.memory.HindsightClient;
import com.incidentagent.memory.Memory;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** Checks the agent's safety rules without calling Hindsight or Groq for real. */
class IncidentAgentTest {

    private static final String FIX_THAT_WORKED =
            "Clearing the JWKS cache on api-gateway fixed the 401 errors | When: 2026-10-08 | Where: api-gateway";
    private static final String FIX_THAT_FAILED =
            "Restarting auth-service did not help with the 401 errors | When: 2026-10-08 | Where: auth-service";
    private static final String HINDSIGHT_SUMMARY =
            "A summary Hindsight wrote itself, which can be out of date";

    private HindsightClient hindsight;
    private GroqClient groq;
    private IncidentAgent agent;
    private Incident incident;

    @BeforeEach
    void setUp() {
        hindsight = mock(HindsightClient.class);
        groq = mock(GroqClient.class);
        agent = new IncidentAgent(hindsight, groq, JsonMapper.builder().build());
        incident = new Incident("Users suddenly logged out", "auth-service", Incident.Severity.CRITICAL,
                "JwtException: Signed JWT rejected: no matching key(s) found");

        when(hindsight.recall(anyString())).thenReturn(List.of(
                new Memory("1", FIX_THAT_WORKED, "world"),
                new Memory("2", FIX_THAT_FAILED, "experience"),
                new Memory("3", HINDSIGHT_SUMMARY, "observation")));
    }

    private void aiAnswers(String json) {
        when(groq.askForJson(anyString(), anyString())).thenReturn(json);
    }

    @Test
    void ignoresMemoryNumbersThatDoNotExist() {
        aiAnswers("""
                {"rootCause": "Old key cached", "suggestedFix": "1. Clear the JWKS cache 2. Do not restart",
                 "usedMemories": [1, 7, 1, -2], "runbookUsed": ""}
                """);

        AnalysisResult result = agent.analyze(incident, true);

        // 7 and -2 were invented by the model, and 1 was repeated: only one real memory is shown
        assertEquals(List.of(FIX_THAT_WORKED), result.memoriesUsed());
    }

    @Test
    void neverSendsHindsightSummariesToTheModel() {
        aiAnswers("""
                {"rootCause": "x", "suggestedFix": "1. Do not guess", "usedMemories": []}
                """);

        agent.analyze(incident, true);

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(groq).askForJson(anyString(), prompt.capture());
        assertTrue(prompt.getValue().contains(FIX_THAT_WORKED));
        assertFalse(prompt.getValue().contains(HINDSIGHT_SUMMARY));
    }

    @Test
    void addsTheDoNotStepWhenTheModelForgetsIt() {
        aiAnswers("""
                {"rootCause": "Old key cached", "suggestedFix": "1. Clear the JWKS cache 2. Watch the 401 rate",
                 "usedMemories": [1]}
                """);

        AnalysisResult result = agent.analyze(incident, true);

        // The failed restart is about this same service, so it must become a warning
        assertTrue(result.suggestedFix().contains("3. Do not repeat what failed"));
        assertTrue(result.suggestedFix().contains("Restarting auth-service did not help"));
        assertTrue(result.memoriesUsed().contains(FIX_THAT_FAILED));
    }

    @Test
    void keepsTheAnswerWhenTheModelAlreadyWarned() {
        aiAnswers("""
                {"rootCause": "Old key cached", "suggestedFix": "1. Clear the JWKS cache 2. Do not restart auth-service",
                 "usedMemories": [1, 2], "runbookUsed": "JWKS runbook"}
                """);

        AnalysisResult result = agent.analyze(incident, true);

        assertEquals("1. Clear the JWKS cache 2. Do not restart auth-service", result.suggestedFix());
        assertEquals("JWKS runbook", result.runbookUsed());
    }

    @Test
    void withoutMemoryItNeverSearchesHindsight() {
        aiAnswers("""
                {"rootCause": "Unknown", "suggestedFix": "1. Check the logs", "usedMemories": []}
                """);

        AnalysisResult result = agent.analyze(incident, false);

        verify(hindsight, never()).recall(anyString());
        assertTrue(result.memoriesUsed().isEmpty());
    }

    @Test
    void unreadableAiAnswerBecomesAClearError() {
        aiAnswers("this is not json");

        assertThrows(ResponseStatusException.class, () -> agent.analyze(incident, true));
    }
}