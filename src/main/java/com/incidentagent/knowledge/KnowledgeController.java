package com.incidentagent.knowledge;

import com.incidentagent.memory.HindsightClient;
import jakarta.validation.Valid;
import java.time.ZoneOffset;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** Saves old post-mortems and runbooks, so Remi is useful from day one. */
@RestController
@RequestMapping("/api/knowledge")
public class KnowledgeController {

    private final HindsightClient hindsight;

    public KnowledgeController(HindsightClient hindsight) {
        this.hindsight = hindsight;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, String> save(@Valid @RequestBody KnowledgeRequest r) {
        boolean runbook = r.type() == KnowledgeRequest.Type.RUNBOOK;

               String text = runbook
                ? """
                  Runbook "%s" for %s. When this problem happens, follow these steps:
                  %s
                  """.formatted(r.title(), r.service(), r.content())
                : """
                  Post-mortem "%s" for %s.
                  %s
                  """.formatted(r.title(), r.service(), r.content());

        // Same type + service + title = same document, so importing it again updates it
        String documentId = (runbook ? "runbook-" : "postmortem-") + slug(r.service() + "-" + r.title());

               hindsight.retain(text, runbook ? "runbook" : "postmortem",
                r.happenedOn().atStartOfDay(ZoneOffset.UTC).toInstant(), documentId);

        return Map.of("message", runbook ? "Runbook saved to memory" : "Post-mortem saved to memory");
    }
        // "Redis memory full" -> "redis-memory-full"
    private String slug(String text) {
        return text.toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
    }
}