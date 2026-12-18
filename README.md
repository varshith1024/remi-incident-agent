# Remi: the on-call agent that remembers

When something breaks in production, the fix is often already known. It is just stuck in an old chat, or in the head of someone who left. Remi is an incident response agent that remembers every incident your team has fixed, finds the similar ones when something breaks, and learns from each new fix.

![Remi, ready to look at an incident](docs/1-home-page.png)

It is built with Spring Boot, [Hindsight](https://github.com/vectorize-io/hindsight) for memory, and Groq for the language model.

## What it does

1. You report an incident with its error logs.
2. Remi searches its memory for similar past incidents.
3. It suggests the likely cause and a fix, and shows exactly which memories it used.
4. You tell it what you did and whether it worked.
5. It saves that, so the next similar incident gets a better answer.

You can also turn memory off and compare both answers side by side.

## How Hindsight memory is used

Memory is the core of the project. Without it, Remi can only guess from the logs.

| Step | Hindsight operation | Where in the code |
|---|---|---|
| Load past incidents | Retain, in one background batch | `HindsightClient.retainAll` |
| Find similar incidents | Recall, using the title, service and logs | `HindsightClient.recall`, called from `IncidentAgent.analyze` |
| Learn from a fix | Retain, including whether the fix worked or failed | `HindsightClient.retain`, called from `IncidentAgent.learn` |

Failed fixes are saved too. Knowing that a restart did not help last time is as useful as knowing what did.

The language model must list the numbers of the memories it used. The backend matches those numbers to the real memories, so the page never shows a memory that the model made up.

There was no Java client for Hindsight in its list of SDKs, so `HindsightClient` calls the REST API with Spring's `RestClient`.

### Example

Incident: users are logged out and 401 errors rise just after a JWT signing key is changed.

| | Answer |
|---|---|
| Without memory | General advice based only on the error logs |
| With memory | Clear the JWKS cache on `api-gateway`, because that fixed the same problem on 8 October and 19 November |

Another incident, with both answers next to each other:

![The same incident answered with and without memory](docs/3-compare.png)

## Architecture

```mermaid
flowchart LR
    UI[Web page with Remi] -->|REST| API[Spring Boot]
    API -->|incident records| DB[(PostgreSQL)]
    API -->|recall and retain| H[Hindsight Cloud]
    API -->|logs and memories| G[Groq LLM]
    G -->|cause, fix, memories used| API
```

- **PostgreSQL** keeps exact records: status, logs, answers and times.
- **Hindsight** keeps experience: what happened, what worked and what did not.

```
src/main/java/com/incidentagent
├── agent      IncidentAgent (recall, think, answer, learn) and GroqClient
├── memory     HindsightClient and the endpoint that loads past incidents
├── incident   Incident records, service and REST API
└── common     Clean error messages
src/main/resources
├── db/migration   Flyway table setup
├── seed           Sample past incidents
└── static         The page and the 3D robot (Three.js)
```

## Run it

You need Java 21, Maven, a PostgreSQL database, a Hindsight Cloud key and a Groq key.

1. Copy `.env.example` to `.env` and fill it in. Never commit `.env`. It is listed in `.gitignore`.

2. Start the app. Flyway creates the table by itself.

   ```
   mvn spring-boot:run
   ```

3. Load the sample past incidents. Set `SEED_ENABLED=true` in `.env`, restart, and run this **once**:

   ```
   curl -X POST http://localhost:8081/api/memory/seed
   ```

   Hindsight processes them in the background, so wait two or three minutes. Then set `SEED_ENABLED=false` again.

4. Open http://localhost:8081

### With Docker

```
docker build -t remi .
docker run --env-file .env -p 8081:8081 remi
```

To put it online, follow [DEPLOY.md](DEPLOY.md).

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/incidents` | Report an incident |
| GET | `/api/incidents` | List all incidents |
| GET | `/api/incidents/{id}` | Get one incident |
| POST | `/api/incidents/{id}/analyze?useMemory=true` | Investigate, with or without memory |
| POST | `/api/incidents/{id}/feedback` | Save the fix and whether it worked |
| POST | `/api/memory/seed` | Load the sample past incidents, only when `SEED_ENABLED=true` |
| GET | `/api/memory/search?q=` | Search memory directly |

## Edge cases it handles

- **AI limit reached:** a clear message asks you to try again in a minute.
- **No similar incident:** Remi says so and gives general advice.
- **Unreadable AI answer:** it is rejected and not saved.
- **Text inside logs:** the model is told to treat logs as data, and the page never runs them as code.

## Limits and next steps

- The past incidents in `seed/incidents.json` are realistic samples written for this project, not data from a real company. Next: import real incident history from tools like Jira or PagerDuty.
- Incidents are reported by hand. Next: receive alerts straight from monitoring tools.
- There is no login yet, so everyone using the public demo shares one daily AI limit. Next: add team accounts.
- Remi suggests fixes, and an engineer still decides and applies them. That is on purpose for production systems.