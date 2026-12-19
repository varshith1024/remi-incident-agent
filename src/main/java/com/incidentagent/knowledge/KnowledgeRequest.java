package com.incidentagent.knowledge;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PastOrPresent;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;

public record KnowledgeRequest(
        @NotNull Type type,
        @NotBlank @Size(max = 150) String title,
        @NotBlank @Size(max = 100) String service,
        @NotNull @PastOrPresent LocalDate happenedOn,
        @NotBlank @Size(max = 8000) String content) {

    public enum Type { POSTMORTEM, RUNBOOK }
}