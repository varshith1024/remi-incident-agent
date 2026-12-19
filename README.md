# Remi: the on-call agent that remembers

When something breaks in production, the fix is often already known. It is just stuck in an old chat, an old post-mortem, or in the head of someone who left. Remi is an incident response agent that remembers every incident your team has fixed, finds the similar ones when something breaks, and learns from every fix, including the ones that failed.

**[Live demo](https://remi-incident-agent.onrender.com)** · **[Watch the demo video](https://youtu.be/qdX0nv76jNU)** · **[How I connected Hindsight to Spring Boot](https://dev.to/varshith1/i-connected-hindsight-to-spring-boot-without-a-java-sdk-2391)**

![Remi, ready to look at an incident](docs/1-home-page.png)

Built with Spring Boot, [Hindsight](https://github.com/vectorize-io/hindsight) for memory, and Groq for the language model.

## Try it in 60 seconds

Open **[the guided demo](https://remi-incident-agent.onrender.com/?demo)**. It plays by itself: an incident comes in, Remi answers once without memory and once with it, and shows which past incidents it used.

The live site is on a free server, so the first load can take about a minute while it wakes up.

## What it does

1. An incident arrives, reported by hand or sent by a monitoring alert.
2. Remi searches its memory for similar past incidents, post-mortems and runbooks.
3. It suggests the likely cause and the fix, and shows exactly which memories it used.
4. You tell it what you did and whether it worked.
5. It remembers that. The next similar incident gets a better answer, and a fix that failed is never suggested again.

You can turn memory off and compare both answers side by side.

## How Hindsight memory is used

Memory is the core of the project. Without it, Remi can only guess from the logs.

| Step | Hindsight operation | Where in the code |
|---|---|---|
| Learn from an incident | **Retain** one document per incident, with every attempt and whether it worked | `IncidentAgent.learn` |
| Find similar incidents | **Recall** twice: once for fixes, once for warnings and fixes that failed | `IncidentAgent.findMemories` |
| Import old knowledge | **Retain** post-mortems and runbooks with their real dates | `KnowledgeController` |
| Load sample history | **Retain** in one background batch | `HindsightClient.retainAll` |

How it uses what it recalls:

- **Failed fixes become warnings.** If a fix did not work before, Remi ends its answer with a "Do not" step. If the model forgets, the backend adds it.
- **Runbooks are followed and tracked.** When a runbook matches, Remi names it, and the page shows which runbook the answer was based on.
- **Every attempt is kept.** The incident page lists what was tried, in order, and which attempt worked.
- **Conditions matter.** You can say when a fix applies ("only when traffic is above normal"), and Remi checks that before suggesting it again.
- **Look-alikes are ignored.** A similar error on a different service does not mean the same fix.
- **Updates replace old memories.** Each incident and document has its own document ID, so a new attempt updates the memory instead of adding a duplicate.
- **Nothing is made up.** The model must list the numbers of the memories it used, and the backend matches them to the real memories, so the page never shows a memory that does not exist.

Hindsight has no Java SDK, so `HindsightClient` calls the REST API with Spring's `RestClient`.

### Example

Incident: users are logged out and 401 errors rise just after a JWT signing key is changed.

| | Answer |
|---|---|
| Without memory | General advice based only on the error logs |
| With memory | Clear the JWKS cache on `api-gateway`, because that fixed the same problem on 8 October and 19 November |

The same kind of comparison, in the app:

![The same incident answered with and without memory](docs/3-compare.png)

## Measured

| Check | Result |
|---|---|
| Unit tests (agent, incidents, alerts, rate limits, Slack) | 18 passed |
| Recall eval against the live memory bank: is the right past fix in the top 5? | 9 of 9 incidents |
| Near-miss check: does the right service rank above a look-alike from another service? | Passed |

The page also shows Remi's progress as it works: how many investigations used memory, how many fixes it learned, and how many failed fixes it now warns about.

## Built for real on-call work

- **Monitoring alerts open incidents.** `POST /api/alerts` accepts the Prometheus Alertmanager webhook format. Firing alerts become incidents, repeats of an open incident are ignored, and severity comes from the alert's labels. The page has a button that sends a sample alert, so you can see it work.
- **Slack updates.** Remi posts to a Slack channel when an alert opens an incident, when it finishes an investigation, and when a fix works or fails.
- **Day-one memory.** A new team can paste old post-mortems and runbooks with **Import docs**, so Remi is useful before it has seen a single incident.
- **Fair use of the AI.** Investigations are rate-limited per user, with a daily limit for the whole app, and the message says exactly when you can try again.

## Architecture

```mermaid
flowchart LR
    M[Monitoring alerts] -->|webhook| API[Spring Boot]
    UI[Web page with Remi] -->|REST| API
    API -->|incident records| DB[(PostgreSQL)]
    API -->|recall and retain| H[Hindsight Cloud]
    API -->|logs and memories| G[Groq LLM]
    G -->|cause, fix, memories used| API
    API -->|updates| S[Slack]
```

- **PostgreSQL** keeps exact records: status, logs, answers, attempts and times.
- **Hindsight** keeps experience: what happened, what worked, what did not, and when.

```
src/main/java/com/incidentagent
├── agent      IncidentAgent (recall, think, answer, learn) and GroqClient
├── memory     HindsightClient and memory search
├── incident   Incident records, service and REST API
├── knowledge  Import post-mortems and runbooks
├── alert      Monitoring alert intake
├── notify     Slack updates
├── stats      Progress numbers for the page
└── common     Rate limits and clean error messages
src/main/resources
├── db/migration   Flyway table setup
├── seed           Sample past incidents
└── static         The page and the 3D robot (Three.js)
```

## Run it

You need Java 21, a PostgreSQL database, a Hindsight Cloud key and a Groq key.

1. Copy `.env.example` to `.env` and fill it in. Never commit `.env`. It is listed in `.gitignore`.
2. Start the app. Flyway creates the tables by itself.

   ```
   ./mvnw spring-boot:run
   ```

3. Open http://localhost:8081
4. Give Remi something to remember. See [Starting memory](#starting-memory) below.

`ALERT_TOKEN`, `SLACK_WEBHOOK_URL` and `PUBLIC_URL` are optional. Leave them empty to turn alerts and Slack off.

### With Docker

```
docker build -t remi .
docker run --env-file .env -p 8081:8081 remi
```

To put it online, follow [DEPLOY.md](DEPLOY.md).

### Send an alert

Set `ALERT_TOKEN` to a long random value, then:

```
curl -X POST http://localhost:8081/api/alerts \
  -H "Content-Type: application/json" \
  -H "X-Alert-Token: YOUR_TOKEN" \
  -d '{"alerts":[{"status":"firing","labels":{"alertname":"KafkaConsumerLag","service":"order-service","severity":"critical"},"annotations":{"summary":"Order consumer lag growing","description":"Consumer group order-processor is 50k messages behind."}}]}'
```

### Slack

Create an incoming webhook in Slack (**Apps**, then **Incoming Webhooks**), and put its URL in `SLACK_WEBHOOK_URL`. Set `PUBLIC_URL` to your app's address so each message links back to Remi. Keep the webhook URL secret.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/incidents` | Report an incident |
| GET | `/api/incidents` | List all incidents |
| GET | `/api/incidents/{id}` | Get one incident |
| POST | `/api/incidents/{id}/analyze?useMemory=true` | Investigate, with or without memory |
| POST | `/api/incidents/{id}/feedback` | Save the fix, whether it worked, and when it applies |
| POST | `/api/knowledge` | Import a post-mortem or runbook |
| POST | `/api/alerts` | Receive monitoring alerts (needs `X-Alert-Token`) |
| POST | `/api/alerts/test` | Send the sample alert used by the page |
| GET | `/api/stats` | Progress numbers shown on the page |
| GET | `/api/memory/search?q=` | Search memory directly |
| POST | `/api/memory/seed` | Load the sample past incidents, only when `SEED_ENABLED=true` |

## Edge cases it handles

- **AI limit reached:** a clear message asks you to try again later.
- **No similar incident:** Remi says so and gives general advice.
- **Unreadable AI answer:** it is rejected and not saved.
- **Text inside logs:** the model is told to treat logs as data, and the page never runs them as code.
- **The same alert firing again:** it does not open a second incident.
- **Slack is slow or down:** messages are sent in the background, so Remi is never slowed down.
- **Old summaries in memory:** Remi uses the original facts, not Hindsight's older summaries, so a fix that later failed is not suggested again.

## Starting memory

A new memory bank is empty. There are two ways to fill it:

- **Import docs** (on the page): paste your team's old post-mortems and runbooks. This is how a real team would start.
- **Sample incidents**: `seed/incidents.json` holds 17 realistic incidents written for this project. Set `SEED_ENABLED=true`, run `curl -X POST http://localhost:8081/api/memory/seed` once, wait two or three minutes while Hindsight processes them, then set it back to `false`. The live demo was loaded this way, and the seed is turned off there.