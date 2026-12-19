package com.incidentagent.incident;

import jakarta.validation.constraints.*;

public record FeedbackRequest(
        @NotBlank @Size(max = 2000) String actualFix,
        @NotNull Boolean worked,
        @Size(max = 300) String conditions) {} // optional: when this fix applies