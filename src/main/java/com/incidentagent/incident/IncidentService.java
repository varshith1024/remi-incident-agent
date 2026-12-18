package com.incidentagent.incident;

import com.incidentagent.agent.AnalysisResult;
import com.incidentagent.agent.IncidentAgent;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class IncidentService {

    private final IncidentRepository repository;
    private final IncidentAgent agent;

    public IncidentService(IncidentRepository repository, IncidentAgent agent) {
        this.repository = repository;
        this.agent = agent;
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
                    String.join("\n", result.memoriesUsed()));
            repository.save(incident);
        }
        return result;
    }

    public Incident feedback(Long id, FeedbackRequest r) {
        Incident incident = get(id);
        incident.saveFeedback(r.actualFix(), r.worked());
        Incident saved = repository.save(incident);
        agent.learn(saved);
        return saved;
    }
}