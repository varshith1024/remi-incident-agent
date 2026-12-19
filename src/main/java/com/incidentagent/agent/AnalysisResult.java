package com.incidentagent.agent;

import java.util.List;

/** runbookUsed is the runbook or post-mortem the answer followed, or null. */
public record AnalysisResult(String rootCause, String suggestedFix, List<String> memoriesUsed, String runbookUsed) {}