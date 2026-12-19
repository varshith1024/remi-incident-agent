package com.incidentagent.incident;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

/** Every fix that was tried is kept, so failed attempts are never lost. */
class IncidentTest {

    @Test
    void keepsEveryAttemptInOrder() {
        Incident incident = new Incident("Users cannot log in", "user-service", Incident.Severity.HIGH, "FATAL");

        incident.saveFeedback("Restarted user-service pods", false, "pool exhausted");
        assertEquals(Incident.Status.OPEN, incident.getStatus());

        incident.saveFeedback("Killed idle connections", true, null);
        assertEquals(Incident.Status.RESOLVED, incident.getStatus());

        String[] attempts = incident.getAttempts().split("\n");
        assertEquals(2, attempts.length);
        assertTrue(attempts[0].contains("Restarted user-service pods. Result: DID NOT WORK. Applies when: pool exhausted"));
        assertTrue(attempts[1].contains("Killed idle connections. Result: WORKED"));
    }

    @Test
    void newIncidentsAreManualUnlessAnAlertCreatedThem() {
        assertEquals("MANUAL", new Incident("t", "s", Incident.Severity.LOW, "l").getSource());
        assertEquals("ALERT", new Incident("t", "s", Incident.Severity.LOW, "l", "ALERT").getSource());
    }
}