package com.incidentagent.stats;

import com.incidentagent.incident.Incident;
import com.incidentagent.incident.IncidentRepository;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

@Service
public class StatsService {

    private static final int TIMELINE_SIZE = 12; // bars in the chart

    private final IncidentRepository repository;

    public StatsService(IncidentRepository repository) {
        this.repository = repository;
    }

    public Stats get() {
        List<Incident> all = repository.findAll(Sort.by("createdAt")); // oldest first

        // Only answers made with memory on are saved, so these are the real investigations
        List<Incident> investigated = all.stream()
                .filter(i -> i.getRootCause() != null)
                .toList();

        int fromMemory = (int) investigated.stream()
                .filter(i -> countMemories(i) > 0)
                .count();

        int hitRate = investigated.isEmpty() ? 0
                : Math.round(fromMemory * 100f / investigated.size());

        int learned = (int) all.stream()
                .filter(i -> i.getActualFix() != null)
                .count();

                int failed = all.stream()
                .mapToInt(i -> countFailed(i.getAttempts()))
                .sum();

        List<Stats.Point> timeline = investigated.stream()
                .skip(Math.max(0, investigated.size() - TIMELINE_SIZE)) // keep the newest 12
                .map(i -> new Stats.Point(i.getId(), i.getTitle(), countMemories(i)))
                .toList();

        return new Stats(investigated.size(), fromMemory, hitRate, learned, failed, timeline);
    }

    // memories_used holds one memory per line
    private int countMemories(Incident incident) {
        String text = incident.getMemoriesUsed();
        if (text == null || text.isBlank()) {
            return 0;
        }
        return (int) text.lines().filter(line -> !line.isBlank()).count();
    }
        // Each "DID NOT WORK" line is one failed fix Remi now warns about
    private int countFailed(String attempts) {
        if (attempts == null) {
            return 0;
        }
        return (int) attempts.lines().filter(line -> line.contains("DID NOT WORK")).count();
    }
}