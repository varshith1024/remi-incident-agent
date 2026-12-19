package com.incidentagent.memory;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashMap;

@Component
public class HindsightClient {

    private static final Logger log = LoggerFactory.getLogger(HindsightClient.class);
    private static final int MAX_QUERY_LENGTH = 1000;

    private final RestClient restClient;
    private final String bankId;

    public HindsightClient(
            @Value("${hindsight.api-url}") String apiUrl,
            @Value("${hindsight.api-key}") String apiKey,
            @Value("${hindsight.bank-id}") String bankId) {

        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(60));

        this.bankId = bankId;
        this.restClient = RestClient.builder()
                .baseUrl(apiUrl)
                .defaultHeader("Authorization", "Bearer " + apiKey)
                .requestFactory(factory)
                .build();
    }

    
       // Save a memory from a resolved incident
       // Save a memory from a resolved incident
    public void retain(String content, Instant happenedAt) {
        retain(content, "incident_report", happenedAt, null);
    }

    // Save a memory with its type: incident_report, postmortem or runbook
    public void retain(String content, String context, Instant happenedAt) {
        retain(content, context, happenedAt, null);
    }

    // Save a memory under a fixed document ID. Saving again with the same ID replaces the old
    // version and its facts, so one incident or one runbook never turns into duplicates.
    public void retain(String content, String context, Instant happenedAt, String documentId) {
        Map<String, Object> item = new HashMap<>();
        item.put("content", content);
        item.put("context", context);
        item.put("timestamp", happenedAt.toString());
        if (documentId != null) {
            item.put("document_id", documentId);
        }
        try {
            restClient.post()
                    .uri("/v1/default/banks/{bank}/memories", bankId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("items", List.of(item)))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException e) {
            throw failed("retain", e);
        }
    }

        // Save many memories at once. Hindsight processes them in the background
    public void retainAll(List<PastIncident> incidents) {
        List<Map<String, String>> items = incidents.stream()
                .map(i -> Map.of("content", i.text(), "context", "incident_report", "timestamp", i.date()))
                .toList();
        try {
            restClient.post()
                    .uri("/v1/default/banks/{bank}/memories", bankId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("items", items, "async", true))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException e) {
            throw failed("batch retain", e);
        }
    }

    // Search memories
    public List<Memory> recall(String query) {
        String shortQuery = query.length() > MAX_QUERY_LENGTH
                ? query.substring(0, MAX_QUERY_LENGTH) : query;
        try {
            RecallResponse response = restClient.post()
                    .uri("/v1/default/banks/{bank}/memories/recall", bankId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("query", shortQuery))
                    .retrieve()
                    .body(RecallResponse.class);
            return response == null || response.results() == null
                    ? List.of() : response.results();
        } catch (RestClientException e) {
            throw failed("recall", e);
        }
    }

    private ResponseStatusException failed(String action, RestClientException e) {
        log.error("Hindsight {} failed: {}", action, e.getMessage());
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Memory service failed", e);
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record RecallResponse(List<Memory> results) {}
}