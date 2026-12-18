package com.incidentagent.memory;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/memory")
public class MemoryController {

    private final HindsightClient hindsight;
    private final JsonMapper jsonMapper;
    private final boolean seedEnabled;

    public MemoryController(HindsightClient hindsight, JsonMapper jsonMapper,
                            @Value("${app.seed-enabled:false}") boolean seedEnabled)  {
        this.hindsight = hindsight;
        this.jsonMapper = jsonMapper;
        this.seedEnabled = seedEnabled;
    }

    /** Loads the sample incidents. Run it only once per memory bank, or they are saved twice. */
    @PostMapping("/seed")
    public String seed() throws IOException {
        if (!seedEnabled) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Loading sample incidents is turned off");
        }
        try (InputStream in = new ClassPathResource("seed/incidents.json").getInputStream()) {
            List<PastIncident> incidents = List.of(jsonMapper.readValue(in, PastIncident[].class));
            hindsight.retainAll(incidents);
            return incidents.size() + " past incidents sent to memory";
        }
    }

    @GetMapping("/search")
    public List<Memory> search(@RequestParam String q) {
        return hindsight.recall(q);
    }
}