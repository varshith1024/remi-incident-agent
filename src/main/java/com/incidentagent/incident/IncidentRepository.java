package com.incidentagent.incident;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IncidentRepository extends JpaRepository<Incident, Long> {
    List<Incident> findAllByOrderByCreatedAtDesc();
    boolean existsByTitleAndServiceAndStatus(String title, String service, Incident.Status status);
}