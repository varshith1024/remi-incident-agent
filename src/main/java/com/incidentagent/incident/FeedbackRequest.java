package com.incidentagent.incident;

import jakarta.validation.constraints.*;

public record FeedbackRequest(
        @NotBlank @Size(max = 2000) String actualFix,
        @NotNull Boolean worked) {}