package com.incidentagent.notify;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Posts short updates to a Slack channel. Turned off when no webhook URL is set. */
@Component
public class SlackNotifier {

    private static final Logger log = LoggerFactory.getLogger(SlackNotifier.class);

    private final String webhookUrl;
    private final String publicUrl;
    private final RestClient restClient;

    public SlackNotifier(@Value("${app.slack-webhook-url:}") String webhookUrl,
                         @Value("${app.public-url:http://localhost:8081}") String publicUrl) {
        this.webhookUrl = webhookUrl;
        this.publicUrl = publicUrl;

        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.restClient = RestClient.builder().requestFactory(factory).build();
    }

    /** Sends in the background, so a slow or broken Slack never slows Remi down. */
    public void send(String text) {
        if (webhookUrl.isBlank()) {
            return; // Slack is not set up
        }
        String message = text + "\n<" + publicUrl + "|Open in Remi>";
        CompletableFuture.runAsync(() -> {
            try {
                restClient.post()
                        .uri(webhookUrl)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(Map.of("text", message))
                        .retrieve()
                        .toBodilessEntity();
            } catch (RestClientException e) {
                log.warn("Slack message failed: {}", e.getMessage());
            }
        });
    }

    /** Slack treats <, > and & as formatting, so text from incidents is escaped. */
    public static String escape(String text) {
        return text == null ? "" : text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}