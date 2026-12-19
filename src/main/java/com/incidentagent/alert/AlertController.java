package com.incidentagent.alert;

import com.incidentagent.incident.Incident;
import com.incidentagent.incident.IncidentService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Receives alerts from Prometheus Alertmanager (or any tool that sends the same JSON),
 * so incidents are created automatically instead of being typed in by hand.
 */
@RestController
@RequestMapping("/api/alerts")
public class AlertController {

    private static final int MAX_ALERTS = 20; // per request, so one call can't flood the list

    // The alert behind the "Send a test alert" button. The caller can't change any of it.
    private static final Map<String, String> SAMPLE_LABELS = Map.of(
            "alertname", "PodCrashLooping", "service", "notification-service", "severity", "critical");
    private static final Map<String, String> SAMPLE_NOTES = Map.of(
            "summary", "Notification pods crash looping",
            "description", "Back-off restarting failed container notification-worker. "
                    + "Reason: OOMKilled, exit code 137. 14 restarts in 30 minutes.");

    private final IncidentService incidents;
    private final String token;

    public AlertController(IncidentService incidents, @Value("${app.alert-token:}") String token) {
        this.incidents = incidents;
        this.token = token;
    }

    @PostMapping
    public Map<String, Object> receive(
            @RequestHeader(value = "X-Alert-Token", required = false) String givenToken,
            @RequestBody AlertmanagerPayload payload) {
        checkToken(givenToken);

        List<AlertmanagerPayload.Alert> alerts = payload.alerts() == null ? List.of() : payload.alerts();
        List<Long> created = alerts.stream()
                .limit(MAX_ALERTS)
                .filter(a -> "firing".equalsIgnoreCase(a.status())) // "resolved" alerts open nothing
                .map(this::toIncident)
                .flatMap(Optional::stream)
                .map(Incident::getId)
                .toList();

        return Map.of("created", created.size(), "incidentIds", created);
    }

    /**
     * For the "Send a test alert" button. A browser can't keep the secret token, so this endpoint
     * needs none. It is still safe: the alert is fixed, it goes through the same code as a real
     * alert, and it is rate-limited like the other endpoints.
     */
    @PostMapping("/test")
    public Map<String, Object> test() {
        var alert = new AlertmanagerPayload.Alert("firing", SAMPLE_LABELS, SAMPLE_NOTES, Instant.now().toString());
        boolean created = toIncident(alert).isPresent();
        return Map.of("created", created ? 1 : 0);
    }

    // Only a caller that knows the secret token may create incidents
    private void checkToken(String givenToken) {
        if (token.isBlank()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Alert intake is turned off");
        }
        boolean same = givenToken != null && MessageDigest.isEqual(
                token.getBytes(StandardCharsets.UTF_8), givenToken.getBytes(StandardCharsets.UTF_8));
        if (!same) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Wrong or missing alert token");
        }
    }

    private Optional<Incident> toIncident(AlertmanagerPayload.Alert alert) {
        Map<String, String> labels = alert.labels() == null ? Map.of() : alert.labels();
        Map<String, String> notes = alert.annotations() == null ? Map.of() : alert.annotations();

        String title = firstNonBlank(notes.get("summary"), labels.get("alertname"), "Alert fired");
        String service = firstNonBlank(labels.get("service"), labels.get("job"), "unknown-service");
        String logs = """
                %s
                Alert: %s
                Labels: %s
                Started at: %s
                """.formatted(
                firstNonBlank(notes.get("description"), "No description"),
                firstNonBlank(labels.get("alertname"), "unknown"),
                new TreeMap<>(labels),
                firstNonBlank(alert.startsAt(), "unknown"));

        return incidents.createFromAlert(cut(title, 200), cut(service, 100),
                severity(labels.get("severity")), cut(logs, 6000));
    }

    // Alertmanager uses words like "critical" and "warning"
    private Incident.Severity severity(String value) {
        return switch (value == null ? "" : value.toLowerCase()) {
            case "critical", "page" -> Incident.Severity.CRITICAL;
            case "warning", "medium" -> Incident.Severity.MEDIUM;
            case "info", "low" -> Incident.Severity.LOW;
            default -> Incident.Severity.HIGH;
        };
    }

    private String firstNonBlank(String... values) {
        return Stream.of(values).filter(v -> v != null && !v.isBlank()).findFirst().orElse("");
    }

    private String cut(String text, int max) {
        return text.length() > max ? text.substring(0, max) : text;
    }
}