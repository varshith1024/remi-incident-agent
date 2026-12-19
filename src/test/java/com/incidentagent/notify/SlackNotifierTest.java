package com.incidentagent.notify;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class SlackNotifierTest {

    @Test
    void escapesTextSoLogsCannotPingTheWholeChannel() {
        assertEquals("&lt;!channel&gt; disk &amp; cpu", SlackNotifier.escape("<!channel> disk & cpu"));
        assertEquals("", SlackNotifier.escape(null));
    }

    @Test
    void doesNothingWhenSlackIsNotSetUp() {
        var slack = new SlackNotifier("", "http://localhost:8081");
        assertDoesNotThrow(() -> slack.send("hello"));
    }
}