#!/usr/bin/env bash
# Updates the deployed site to the latest code of the checked-out branch. Run on the server:
#   bash ~/kaist-lost-and-found/deploy/deploy.sh
set -euo pipefail
# Built files must be readable by the web server (Caddy runs as its own user), whatever the caller's umask.
umask 022
cd "$(dirname "$0")/.."

echo "== Getting the latest code"
git pull --ff-only

echo "== Database"
docker compose -f docker-compose.prod.yml --env-file server/.env up -d

echo "== Building the server"
(cd server && npm ci --no-audit --no-fund && npm run build)

echo "== Building the client"
(cd client && npm ci --no-audit --no-fund && npm run build)

echo "== Publishing"
sudo rm -rf /var/www/lostfound
sudo mkdir -p /var/www
sudo cp -r client/dist /var/www/lostfound
sudo chmod -R a+rX /var/www/lostfound
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo cp deploy/lostfound-server.service /etc/systemd/system/lostfound-server.service
sudo systemctl daemon-reload
sudo systemctl enable lostfound-server > /dev/null 2>&1
sudo systemctl restart lostfound-server
sudo systemctl reload caddy

echo "== Done. Server log: journalctl -u lostfound-server -f"
