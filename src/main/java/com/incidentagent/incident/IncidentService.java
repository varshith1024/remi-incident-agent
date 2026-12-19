package com.incidentagent.incident;

import static com.incidentagent.notify.SlackNotifier.escape;

import com.incidentagent.agent.AnalysisResult;
import com.incidentagent.agent.IncidentAgent;
import com.incidentagent.notify.SlackNotifier;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class IncidentService {

    private final IncidentRepository repository;
    private final IncidentAgent agent;
    private final SlackNotifier slack;

    public IncidentService(IncidentRepository repository, IncidentAgent agent, SlackNotifier slack) {
        this.repository = repository;
        this.agent = agent;
        this.slack = slack;
    }

    public Incident create(CreateIncidentRequest r) {
        return repository.save(new Incident(r.title(), r.service(), r.severity(), r.logs()));
    }

    public List<Incident> list() {
        return repository.findAllByOrderByCreatedAtDesc();
    }

    public Incident get(Long id) {
        return repository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Incident not found"));
    }

    public AnalysisResult analyze(Long id, boolean useMemory) {
        Incident incident = get(id);
        AnalysisResult result = agent.analyze(incident, useMemory);
        if (useMemory) { // the no-memory answer is only for comparison
            incident.saveAnalysis(result.rootCause(), result.suggestedFix(),
                    String.join("\n", result.memoriesUsed()), result.runbookUsed());
            repository.save(incident);

            String firstStep = result.suggestedFix().split("\\s2[.)]\\s")[0];
            slack.send(":robot_face: Remi investigated *" + escape(incident.getTitle()) + "*\n"
                    + "*Likely cause:* " + escape(result.rootCause()) + "\n"
                    + "*Start with:* " + escape(firstStep) + "\n"
                    + "_Used " + result.memoriesUsed().size() + " past memories"
                    + (result.runbookUsed() == null ? "" : ", runbook: " + escape(result.runbookUsed())) + "_");
        }
        return result;
    }

    public Incident feedback(Long id, FeedbackRequest r) {
        Incident incident = get(id);
        incident.saveFeedback(r.actualFix(), r.worked(), r.conditions());
        Incident saved = repository.save(incident);
        agent.learn(saved);

        slack.send(Boolean.TRUE.equals(r.worked())
                ? ":white_check_mark: Fixed: *" + escape(saved.getTitle()) + "*. Remi learned: " + escape(r.actualFix())
                : ":x: Didn't work on *" + escape(saved.getTitle()) + "*: " + escape(r.actualFix())
                  + ". Remi will warn the next person.");
        return saved;
    }

    /** Creates an incident from a monitoring alert, unless the same one is already open. */
    public Optional<Incident> createFromAlert(String title, String service,
                                              Incident.Severity severity, String logs) {
        if (repository.existsByTitleAndServiceAndStatus(title, service, Incident.Status.OPEN)) {
            return Optional.empty(); // the alert fired again, but the incident is already open
        }
        Incident saved = repository.save(new Incident(title, service, severity, logs, "ALERT"));
        slack.send(":rotating_light: New *" + saved.getSeverity() + "* incident from an alert: *"
                + escape(saved.getTitle()) + "* (" + escape(saved.getService()) + ")");
        return Optional.of(saved);
    }
}