package com.incidentagent.incident;

import jakarta.validation.constraints.*;

public record CreateIncidentRequest(
        @NotBlank @Size(max = 200) String title,
        @NotBlank @Size(max = 100) String service,
        @NotNull Incident.Severity severity,
        @NotBlank @Size(max = 6000) String logs) {}