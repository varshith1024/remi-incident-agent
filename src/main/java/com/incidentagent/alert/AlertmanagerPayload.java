package com.incidentagent.alert;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;
import java.util.Map;

/** The JSON that Prometheus Alertmanager sends to a webhook. We only read the parts we need. */
@JsonIgnoreProperties(ignoreUnknown = true)
public record AlertmanagerPayload(List<Alert> alerts) {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Alert(String status, Map<String, String> labels,
                        Map<String, String> annotations, String startsAt) {}
}