# Deploying Scout

[compose.yaml](compose.yaml) runs Scout as three containers. Each can be rebuilt, restarted or stopped without the others.

| Container | Runs | Recreated by `up --build` when these change |
| --- | --- | --- |
| `web` | Site and API, port 3000 | `src/`, `public/`, `server/`, `listing_monitor/` |
| `worker` | Marketplace scans, Telegram/email alerts, support mail | `server/`, `listing_monitor/` |
| `tunnel` | Cloudflare Tunnel to `https://scout.rubenlekli.com` | Only when you pull a new cloudflared image |

`web` and `worker` share only MongoDB (Atlas). While `web` is down the site shows a Cloudflare error, but scans and alerts continue. While `worker` is down the site works, and scans and alerts resume from the queue when it starts again. Docs-only changes recreate nothing.

Run every `docker compose` command from this `deploy/` directory.

## First setup

1. **Proxmox LXC.** In the container's *Options → Features*, enable `nesting` (and `keyctl` for an unprivileged container), then restart it. Install Docker if `docker compose version` fails: `curl -fsSL https://get.docker.com | sh`.
2. **Cloudflare.** In Zero Trust → *Networks → Tunnels*, open the tunnel and add a public hostname (called a *published application route* in newer dashboards): `scout.rubenlekli.com`, service type **HTTP**, URL **`web:3000`**. From the tunnel's install command, `docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token <token>`, copy only the token. The `tunnel` container runs that command for you.
3. **Settings.** Copy your existing `.env` to `deploy/.env` (or start from `../.env.example`) and add `TUNNEL_TOKEN=<token>`. Keep the same `ENCRYPTION_KEY`: saved Telegram credentials cannot be decrypted without it. Set `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`: every user searches eBay with these, and eBay is unavailable without them. Confirm `DOCKER_APP_URL=https://scout.rubenlekli.com`, `DOCKER_COOKIE_SECURE=true` and `DOCKER_TRUST_PROXY=true`.
4. **Start.**

   ```bash
   docker compose config --quiet
   docker compose build
   docker compose run --rm worker npm run check:deployment
   docker compose up -d
   docker compose ps
   ```

   The check sends no mail. It verifies the origin settings, MongoDB access and SMTP login. If it fails at `database`, add the server's public IP to the Atlas network access list.

## Updating after a push

```bash
git pull
docker compose up -d --build
```

Compose rebuilds both images from cache and recreates only the containers whose image or settings changed. After editing `deploy/.env`, run `docker compose up -d`. `web` and `worker` read the whole file, so both restart; `tunnel` restarts only if `TUNNEL_TOKEN` changed.

## Working on one part

```bash
docker compose up -d --build web     # rebuild and replace only the site
docker compose up -d --build worker  # rebuild and replace only scanning/alerts
docker compose stop worker           # pause scanning and alerts; start with `docker compose start worker`
docker compose restart tunnel        # reconnect the tunnel
docker compose pull tunnel && docker compose up -d tunnel   # update cloudflared
```

Stopping the worker waits up to 150 seconds for in-flight scans to finish.

## Checking it

```bash
docker compose ps                         # web should show (healthy)
docker compose logs -f --tail=100 worker  # or web, tunnel
curl -s http://127.0.0.1:3000/api/health  # from the server: {"ok":true}
```

The tunnel log should show `Registered tunnel connection`. Then open `https://scout.rubenlekli.com`, log in and request a fresh password-reset link to confirm email.
