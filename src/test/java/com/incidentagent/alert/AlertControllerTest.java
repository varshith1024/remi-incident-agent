package com.incidentagent.alert;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.incidentagent.incident.Incident;
import com.incidentagent.incident.IncidentService;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class AlertControllerTest {

    private IncidentService incidents;
    private AlertController controller;

    @BeforeEach
    void setUp() {
        incidents = mock(IncidentService.class);
        when(incidents.createFromAlert(anyString(), anyString(), any(), anyString()))
                .thenReturn(Optional.of(new Incident("t", "s", Incident.Severity.HIGH, "l", "ALERT")));
        controller = new AlertController(incidents, "secret-token");
    }

    private AlertmanagerPayload.Alert alert(String status, Map<String, String> labels, Map<String, String> notes) {
        return new AlertmanagerPayload.Alert(status, labels, notes, "2026-12-19T13:05:00Z");
    }

    @Test
    void wrongOrMissingTokenIsRejected() {
        var payload = new AlertmanagerPayload(List.of());
        var wrong = assertThrows(ResponseStatusException.class, () -> controller.receive("nope", payload));
        var missing = assertThrows(ResponseStatusException.class, () -> controller.receive(null, payload));
        assertEquals(HttpStatus.UNAUTHORIZED, wrong.getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, missing.getStatusCode());
    }

    @Test
    void turnedOffWhenNoTokenIsSet() {
        var off = new AlertController(incidents, "");
        var error = assertThrows(ResponseStatusException.class,
                () -> off.receive("anything", new AlertmanagerPayload(List.of())));
        assertEquals(HttpStatus.FORBIDDEN, error.getStatusCode());
    }

    @Test
    void onlyFiringAlertsBecomeIncidents() {
        var firing = alert("firing",
                Map.of("alertname", "KafkaLag", "service", "order-service", "severity", "critical"),
                Map.of("summary", "Orders stuck", "description", "lag=84120"));
        var resolved = alert("resolved", Map.of("alertname", "DiskFull"), Map.of());

        Map<String, Object> result = controller.receive("secret-token", new AlertmanagerPayload(List.of(firing, resolved)));

        assertEquals(1, result.get("created"));
        verify(incidents).createFromAlert(eq("Orders stuck"), eq("order-service"),
                eq(Incident.Severity.CRITICAL), contains("Alert: KafkaLag"));
        verifyNoMoreInteractions(incidents);
    }

    @Test
    void fallsBackToAlertNameJobAndHighSeverity() {
        var bare = alert("firing", Map.of("alertname", "HighLatencyP99", "job", "api-gateway", "severity", "urgent"), null);

        controller.receive("secret-token", new AlertmanagerPayload(List.of(bare)));

        verify(incidents).createFromAlert(eq("HighLatencyP99"), eq("api-gateway"),
                eq(Incident.Severity.HIGH), contains("No description"));
    }

    @Test
    void warningMeansMediumSeverity() {
        var warning = alert("firing", Map.of("alertname", "CertExpiring", "service", "payment-service", "severity", "warning"),
                Map.of("summary", "Certificate expires soon"));

        controller.receive("secret-token", new AlertmanagerPayload(List.of(warning)));

        verify(incidents).createFromAlert(anyString(), anyString(), eq(Incident.Severity.MEDIUM), anyString());
    }
}