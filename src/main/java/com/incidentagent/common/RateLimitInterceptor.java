package com.incidentagent.common;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Component
public class RateLimitInterceptor implements HandlerInterceptor {

    private static final int PER_USER_LIMIT = 5;              // per IP
    private static final long WINDOW_MS = 60 * 60 * 1000L;    // 1 hour
    private static final int DAILY_LIMIT = 80;                // whole app

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final DateTimeFormatter TIME =
            DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH); // e.g. 9:25 PM

    private final Map<String, Deque<Long>> hits = new ConcurrentHashMap<>();
    private final AtomicInteger todayCount = new AtomicInteger();
    private LocalDate today = LocalDate.now(IST);

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler)
            throws IOException {
        if (!"POST".equalsIgnoreCase(req.getMethod())) {
            return true;
        }

        resetIfNewDay();

        // 1. Per-user limit: 5 per hour
        String ip = clientIp(req);
        long now = System.currentTimeMillis();
        Deque<Long> times = hits.computeIfAbsent(ip, k -> new ArrayDeque<>());
        synchronized (times) {
            while (!times.isEmpty() && now - times.peekFirst() > WINDOW_MS) {
                times.pollFirst();
            }
            if (times.size() >= PER_USER_LIMIT) {
                long freeAt = times.peekFirst() + WINDOW_MS; // oldest click + 1 hour
                return reject(res, "You've used " + PER_USER_LIMIT
                        + " investigations this hour. Try again at " + formatTime(freeAt) + ".");
            }
            times.addLast(now);
        }

        // 2. Whole-app daily limit
        if (todayCount.incrementAndGet() > DAILY_LIMIT) {
            todayCount.decrementAndGet();
            return reject(res, "Remi has reached today's limit. Try again tomorrow at 12:00 AM.");
        }

        return true;
    }

    private synchronized void resetIfNewDay() {
        LocalDate now = LocalDate.now(IST);
        if (!now.equals(today)) {
            today = now;
            todayCount.set(0);
            hits.clear();
        }
    }

    private String formatTime(long epochMillis) {
        return Instant.ofEpochMilli(epochMillis).atZone(IST).format(TIME);
    }

    private String clientIp(HttpServletRequest req) {
        String forwarded = req.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return req.getRemoteAddr();
    }

    private boolean reject(HttpServletResponse res, String message) throws IOException {
        res.setStatus(429);
        res.setContentType("application/json");
        res.getWriter().write("{\"message\":\"" + message + "\"}");
        return false;
    }
}