package com.incidentagent.agent;

import java.util.List;

public record AnalysisResult(String rootCause, String suggestedFix, List<String> memoriesUsed) {}