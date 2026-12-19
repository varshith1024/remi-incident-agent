package com.incidentagent.common;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RateLimitInterceptorTest {

    private final RateLimitInterceptor limiter = new RateLimitInterceptor();

    private MockHttpServletRequest post(String ip) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/incidents/1/analyze");
        request.addHeader("X-Forwarded-For", ip);
        return request;
    }

    @Test
    void blocksOneUserAfterTheLimitAndSaysWhenToTryAgain() throws Exception {
        int allowed = 0;
        MockHttpServletResponse response = new MockHttpServletResponse();
        while (allowed < 100 && limiter.preHandle(post("1.2.3.4"), response, null)) {
            allowed++;
            response = new MockHttpServletResponse();
        }

        assertEquals(10, allowed); // PER_USER_LIMIT
        assertEquals(429, response.getStatus());
        assertTrue(response.getContentAsString().contains("Try again at"));
    }

    @Test
    void otherUsersAreNotBlocked() throws Exception {
        for (int i = 0; i < 10; i++) {
            limiter.preHandle(post("1.2.3.4"), new MockHttpServletResponse(), null);
        }
        assertTrue(limiter.preHandle(post("5.6.7.8"), new MockHttpServletResponse(), null));
    }

    @Test
    void readingIsNeverLimited() throws Exception {
        MockHttpServletRequest get = new MockHttpServletRequest("GET", "/api/incidents/1/analyze");
        assertTrue(limiter.preHandle(get, new MockHttpServletResponse(), null));
    }
}