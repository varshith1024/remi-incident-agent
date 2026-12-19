# Put Remi online with Render

You need a GitHub account and a Render account (free).

## 1. Put the code on GitHub

Create an empty **public** repository on GitHub, then run this inside the project folder:

```
git init
git add .
git status
git commit -m "Remi: on-call agent that remembers past incidents with Hindsight"
git branch -M main
git remote add origin YOUR_REPO_URL
git push -u origin main
```

Check the `git status` list before you commit. `.env` must **not** be in it. `.env.example` is fine, because it has no keys.

## 2. Collect these values

| Name | Where to get it |
|---|---|
| `INDB_URL` | Neon: `jdbc:postgresql://HOST/DATABASE?sslmode=require` |
| `INDB_USERNAME` | Neon, Connect |
| `INDB_PASSWORD` | Neon, Connect |
| `HINDSIGHT_API_KEY` | Hindsight Cloud, Connect |
| `GROQ_API_KEY` | console.groq.com, API Keys |

Use an empty database. The app creates its own tables.

Neon shows one line like `postgresql://USER:PASSWORD@HOST/neondb?sslmode=require`. Split it into the three `INDB_` values. `INDB_URL` must start with `jdbc:postgresql://` and must not contain the user name or password.

## 3. Deploy

1. On Render, choose **New**, then **Web Service**, and connect the GitHub repository.
2. Choose **Docker** as the language, the region closest to your database, and the **Free** instance type.
3. Add these environment variables:

   | Name | Value |
   |---|---|
   | `INDB_URL` | from step 2 |
   | `INDB_USERNAME` | from step 2 |
   | `INDB_PASSWORD` | from step 2 |
   | `HINDSIGHT_API_URL` | `https://api.hindsight.ai` |
   | `HINDSIGHT_API_KEY` | from step 2 |
   | `HINDSIGHT_BANK_ID` | the name of your memory bank |
   | `GROQ_API_KEY` | from step 2 |
   | `GROQ_MODEL` | `openai/gpt-oss-120b` |
   | `PUBLIC_URL` | your Render address, like `https://remi-incident-agent.onrender.com` |
   | `ALERT_TOKEN` | a long random value (optional, turns on alerts) |
   | `SLACK_WEBHOOK_URL` | your Slack incoming webhook (optional, turns on Slack) |

4. Click **Deploy Web Service**, and wait until it is live. The first build takes several minutes.

## 4. Load the memories (only for a new memory bank)

Skip this if your memory bank already has the past incidents in it.

1. Add `SEED_ENABLED` with the value `true` in Render's environment settings, and let it restart.
2. Run this **once**: `curl -X POST https://YOUR-APP.onrender.com/api/memory/seed`
3. Wait three minutes, then remove `SEED_ENABLED`.

## 5. Check it

1. Open the link. Remi waves.
2. Report an incident, and use the sample **Users logged out**.
3. Investigate **Without memory**, then **With memory**.
4. Click **Compare both answers**.

## If something fails

| In the logs | What to do |
|---|---|
| `'url' must start with "jdbc"` | Put `jdbc:` at the start of `INDB_URL` |
| `database "neondb&sslmode..." does not exist` | The first setting needs `?`, not `&` |
| `password authentication failed` | Copy the Neon user name and password again |
| `Migration checksum mismatch` | Use a new, empty database |
| `Hindsight recall failed: 401` | The Hindsight key is wrong or was deleted |
| `Groq call failed: 401` | The Groq key is wrong or was deleted |

Free services on Render go to sleep after 15 minutes without visitors, and the free plan has a small CPU, so Java can need a few minutes to start again. Open the link well before you show it to anyone.