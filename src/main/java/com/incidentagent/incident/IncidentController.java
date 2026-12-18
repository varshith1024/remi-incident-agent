package com.incidentagent.incident;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import com.incidentagent.agent.AnalysisResult;

@RestController
@RequestMapping("/api/incidents")
public class IncidentController {

    private final IncidentService service;

    public IncidentController(IncidentService service) {
        this.service = service;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Incident create(@Valid @RequestBody CreateIncidentRequest request) {
        return service.create(request);
    }

    @GetMapping
    public List<Incident> list() {
        return service.list();
    }

    @GetMapping("/{id}")
    public Incident get(@PathVariable Long id) {
        return service.get(id);
    }

        @PostMapping("/{id}/analyze")
    public AnalysisResult analyze(@PathVariable Long id,
                                  @RequestParam(defaultValue = "true") boolean useMemory) {
        return service.analyze(id, useMemory);
    }

    @PostMapping("/{id}/feedback")
    public Incident feedback(@PathVariable Long id, @Valid @RequestBody FeedbackRequest request) {
        return service.feedback(id, request);
    }
}