# Deploying TraveBuddy on AWS Lightsail

One small server runs everything with Docker Compose:

```
browser ──HTTPS──> Caddy (React app + /api proxy) ──> FastAPI backend ──> PostgreSQL
```

Caddy gets a free HTTPS certificate for `<your-ip>.sslip.io`, so you get a
shareable `https://` link without buying a domain.

**Cost:** the Lightsail 2 GB plan is $12/month, so $80 of credit lasts about six months.
The 1 GB plan ($7/month) also works, but builds are slower and memory is tight.

## 1. Push the code to GitHub

The server pulls the code from GitHub. From `D:\traveBuddy`:

```bash
git add -A
git status        # check that .env, backend/.env and temp.py are NOT listed
git commit -m "Vite frontend, demo-ready backend, Docker deployment"
git push
```

If the repo is private, either make it public (good for a portfolio) or use a
GitHub personal access token in the clone URL in step 3.

## 2. Create the server

1. Open the [Lightsail console](https://lightsail.aws.amazon.com/) → **Create instance**.
2. Region: **Mumbai (ap-south-1)**, which is closest to Indian users.
3. Platform **Linux/Unix** → **OS Only** → **Ubuntu 24.04 LTS**.
4. Plan: **$12 USD (2 GB RAM)** with a public IPv4 address. Name it `travebuddy` → **Create**.
5. Open the instance → **Networking**:
   - **Attach a static IP** (free while it is attached), so the address never changes.
   - Under **IPv4 Firewall**, add a rule for **HTTPS (TCP 443)**. SSH (22) and HTTP (80) are open by default.

## 3. Install and start the app

On the instance page, click **Connect using SSH** (opens a terminal in the browser) and run:

```bash
git clone https://github.com/RSAgr/traveBuddy.git
bash traveBuddy/deploy/setup-server.sh https://github.com/RSAgr/traveBuddy.git
```

The script adds swap, installs Docker, writes a `.env` with a random database
password, then builds and starts everything. The first build takes about 5–10 minutes.
At the end it prints your link, for example `https://13-233-10-20.sslip.io`.

Check that it is healthy: `https://<your-link>/api/health` should show `"storage": "postgres"`.

## 4. Updating after you push new code

```bash
cd ~/traveBuddy
git pull
sudo docker compose -f docker-compose.prod.yml up -d --build
```

## Useful commands

```bash
cd ~/traveBuddy
sudo docker compose -f docker-compose.prod.yml ps        # what is running
sudo docker compose -f docker-compose.prod.yml logs -f   # live logs (Ctrl+C to exit)
sudo docker compose -f docker-compose.prod.yml restart backend
```

## Configuration (`~/traveBuddy/.env` on the server)

| Variable | Default | Meaning |
| --- | --- | --- |
| `SITE_ADDRESS` | `<ip>.sslip.io` | Public hostname. Use your own domain here if you buy one (point an A record at the static IP). `:80` = plain HTTP only. |
| `POSTGRES_PASSWORD` | random | Database password (generated on first setup). |
| `MOCK_TRAVEL_DATA_ENABLED` | `true` | Keep `true` for the demo: sample inventory and no paid APIs. |
| `GOOGLE_MAPS_API_KEY` | empty | Optional: real city autocomplete. Empty = built-in list of Indian cities. |
| `GEMINI_API_KEY` | empty | Only used when mock mode is off. |
| `TRIP_MONITOR_MAX_MINUTES` | `30` | How long one trip is price-monitored before asking the user. |

After editing `.env`, run `sudo docker compose -f docker-compose.prod.yml up -d`.

## Keeping costs under control

- In **Billing → Budgets**, create a $10/month budget with an email alert.
- A *stopped* Lightsail instance is still billed. To stop paying, **delete** the
  instance and release the static IP.

## Troubleshooting

- **Browser shows a certificate error for a minute after first start:** Caddy is
  still getting the certificate. Wait, then reload. If it persists, check that port
  443 is open in the Lightsail firewall and look at `logs web`.
- **Build killed / out of memory:** make sure the swap step ran (`swapon --show`),
  or use the 2 GB plan.
- **"I couldn't reach the TraveBuddy backend":** run `logs backend` and look for the
  Python error.
