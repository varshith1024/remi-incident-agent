package com.incidentagent.incident;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "incidents")
public class Incident {

    public enum Severity { LOW, MEDIUM, HIGH, CRITICAL }
    public enum Status { OPEN, RESOLVED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(nullable = false, length = 100)
    private String service;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Severity severity;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.OPEN;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String logs;

    @Column(columnDefinition = "TEXT")
    private String rootCause;

    @Column(columnDefinition = "TEXT")
    private String suggestedFix;

    @Column(columnDefinition = "TEXT")
    private String memoriesUsed;

    @Column(columnDefinition = "TEXT")
    private String actualFix;

    private Boolean fixWorked;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    private Instant resolvedAt;

    protected Incident() {}

    public Incident(String title, String service, Severity severity, String logs) {
        this.title = title;
        this.service = service;
        this.severity = severity;
        this.logs = logs;
    }

    // Step 3: saves the AI's answer
    public void saveAnalysis(String rootCause, String suggestedFix, String memoriesUsed) {
        this.rootCause = rootCause;
        this.suggestedFix = suggestedFix;
        this.memoriesUsed = memoriesUsed;
    }

    // Step 4: saves the engineer's feedback
    public void saveFeedback(String actualFix, boolean fixWorked) {
        this.actualFix = actualFix;
        this.fixWorked = fixWorked;
        if (fixWorked) {
            this.status = Status.RESOLVED;
            this.resolvedAt = Instant.now();
        }
    }

    public Long getId() { return id; }
    public String getTitle() { return title; }
    public String getService() { return service; }
    public Severity getSeverity() { return severity; }
    public Status getStatus() { return status; }
    public String getLogs() { return logs; }
    public String getRootCause() { return rootCause; }
    public String getSuggestedFix() { return suggestedFix; }
    public String getMemoriesUsed() { return memoriesUsed; }
    public String getActualFix() { return actualFix; }
    public Boolean getFixWorked() { return fixWorked; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getResolvedAt() { return resolvedAt; }
}