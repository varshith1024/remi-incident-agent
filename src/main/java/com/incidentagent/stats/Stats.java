package com.incidentagent.stats;

import java.util.List;

/** Numbers that show Remi improving over time. */
public record Stats(
        int investigated,
        int answeredFromMemory,
        int memoryHitRate,
        int fixesLearned,
        int failedFixesRemembered,
        List<Point> timeline) {

    /** One investigation in the chart: how many past incidents it used. */
    public record Point(Long id, String title, int memoriesUsed) {}
}