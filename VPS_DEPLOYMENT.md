# Hostinger VPS deployment

This deployment runs PostgreSQL, Redis, MinIO, the API, and the web dashboard on one VPS. The existing ERP owns Nginx ports 80 and 443; the maintenance containers bind only to loopback ports 3002, 8088, and 9002. Keep `.env.production` on the VPS and out of Git.

## DNS

Point these A records to the VPS IPv4 address before starting Caddy:

- `maintenance.avtlgrp.com`
- `api.maintenance.avtlgrp.com`
- `files.maintenance.avtlgrp.com`

## Server preparation

Install Docker Engine and the Compose plugin on the VPS if they are absent. Allow inbound TCP 22, 80, and 443 in the VPS firewall. Do not expose PostgreSQL, Redis, or MinIO ports.

Clone the repository on the VPS and create the private configuration file:

```sh
git clone https://github.com/BeeYonix/Maintenance-App.git /opt/maintenance-platform
cd /opt/maintenance-platform
cp deploy.env.example .env.production
chmod 600 .env.production
```

Generate separate secrets with `openssl rand -hex 32` and replace every placeholder in `.env.production`. The PostgreSQL and MinIO passwords should be hexadecimal, because the PostgreSQL password is interpolated into a URL. Set `SMTP_URL` and `MAIL_FROM` to a working sender for verification and invitation emails. Do not put credentials in Git or chat.

## Start services

```sh
docker compose --env-file .env.production -f compose.prod.yml up -d postgres redis minio minio-init
docker compose --env-file .env.production -f compose.prod.yml ps
```

For a new empty database, apply migrations before starting the API:

```sh
docker compose --env-file .env.production -f compose.prod.yml run --rm api corepack pnpm db:migrate
```

For an existing local organization, restore a PostgreSQL dump into the empty VPS database instead. Preserve the local Docker volumes until organization, ticket, and asset counts match. Copy the local MinIO bucket contents before testing ticket photos and logos. Do not seed demo accounts into the migrated database.

Start the API and web container:

```sh
docker compose --env-file .env.production -f compose.prod.yml up -d --build api caddy
docker compose --env-file .env.production -f compose.prod.yml ps
```

Add `nginx.maintenance.conf` to `/etc/nginx/sites-enabled/`, validate with `nginx -t`, and reload Nginx. Once DNS points to the VPS, obtain HTTPS certificates with `certbot --nginx` for the three maintenance hostnames. Do not replace or edit the existing ERP server block. The dashboard is at `https://maintenance.avtlgrp.com` and the API is at `https://api.maintenance.avtlgrp.com/api`.

## Updates

```sh
cd /opt/maintenance-platform
git pull --ff-only
docker compose --env-file .env.production -f compose.prod.yml run --rm api corepack pnpm db:migrate
docker compose --env-file .env.production -f compose.prod.yml up -d --build api caddy
```

Build the mobile app separately with `EXPO_PUBLIC_API_URL=https://api.maintenance.avtlgrp.com/api` so it connects to this VPS.
