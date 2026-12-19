package com.incidentagent.memory;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Recall eval: asks the real Hindsight bank about 9 past incidents and checks the right fact
 * comes back in the top 5. It scores one plain search, and Remi's two searches (the second one
 * looks for warnings and fixes that failed). Plus one near-miss: a look-alike from another
 * service must rank lower.
 * Runs only when the HINDSIGHT_* variables are set. Run it with:  ./mvnw test -Dtest=RecallEvalTest
 */
class RecallEvalTest {

    private static final int TOP = 5;

    private record Case(String query, String mustFind) {}

    private static final List<Case> CASES = List.of(
            new Case("auth-service 401 errors after JWT signing key rotation", "JWKS"),
            new Case("order-service Kafka consumer lag, malformed message retried forever", "dead letter"),
            new Case("search-service pods OOMKilled every 40 minutes", "cache"),
            new Case("payment-service checkout timeouts, HikariCP pool exhausted", "pool"),
            new Case("notification-service SMTP 535 authentication failed, email queue stuck", "secret"),
            new Case("OTP SMS not delivered, provider returns 429 rate limit", "backup SMS provider"),
            new Case("api-gateway 502 errors for a few minutes after every deployment", "readiness probe"),
            new Case("order-service No space left on device", "log rotation"),
            new Case("billing-service Stripe 401 Invalid API Key provided", "rolling restart"));

    @Test
    void findsThePastIncidentThatMatters() {
        String key = System.getenv("HINDSIGHT_API_KEY");
        assumeTrue(key != null && !key.isBlank(), "Set the HINDSIGHT_* variables to run the recall eval");
        HindsightClient hindsight = new HindsightClient(
                System.getenv("HINDSIGHT_API_URL"), key, System.getenv("HINDSIGHT_BANK_ID"));

        int oneSearch = 0;
        int twoSearches = 0;
        for (Case c : CASES) {
            List<String> first = topFacts(hindsight, c.query());
            List<String> second = topFacts(hindsight,
                    "Warnings, things NOT to do, and fixes that DID NOT WORK for " + c.query());
            boolean hitFirst = contains(first, c.mustFind());
            boolean hitEither = hitFirst || contains(second, c.mustFind());
            System.out.printf("%s  %-75s expects \"%s\"%s%n", hitEither ? "PASS" : "MISS",
                    c.query(), c.mustFind(), hitFirst ? "" : hitEither ? "  (found by the warnings search)" : "");
            if (hitFirst) {
                oneSearch++;
            }
            if (hitEither) {
                twoSearches++;
            }
        }

        // Near-miss: payment-service once fixed pool exhaustion by RAISING the pool size. For
        // user-service the runbook says the opposite, so the user-service facts must rank first.
        List<String> top = topFacts(hindsight, "user-service FATAL remaining connection slots are reserved");
        int userService = firstIndex(top, "user-service");
        int paymentService = firstIndex(top, "payment-service");
        boolean nearMissOk = userService >= 0 && (paymentService < 0 || userService < paymentService);
        System.out.printf("%s  near-miss: user-service facts rank above the payment-service look-alike%n",
                nearMissOk ? "PASS" : "MISS");

        System.out.printf("Recall eval: %d/%d with Remi's two searches (%d/%d with one search), top %d, near-miss %s%n",
                twoSearches, CASES.size(), oneSearch, CASES.size(), TOP, nearMissOk ? "passed" : "failed");
        assertTrue(twoSearches >= 8, "Recall eval found only " + twoSearches + "/" + CASES.size());
    }

    // Same filter as the agent: raw facts only, no Hindsight summaries
    private List<String> topFacts(HindsightClient hindsight, String query) {
        return hindsight.recall(query).stream()
                .filter(m -> !"observation".equals(m.type()))
                .map(Memory::text)
                .distinct()
                .limit(TOP)
                .toList();
    }

    private boolean contains(List<String> facts, String word) {
        return facts.stream().anyMatch(t -> t.toLowerCase().contains(word.toLowerCase()));
    }

    private int firstIndex(List<String> facts, String word) {
        for (int i = 0; i < facts.size(); i++) {
            if (facts.get(i).contains(word)) {
                return i;
            }
        }
        return -1;
    }
}