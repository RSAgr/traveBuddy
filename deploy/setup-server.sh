#!/usr/bin/env bash
# One-shot setup for a fresh Ubuntu 22.04/24.04 server (e.g. AWS Lightsail).
# Usage:  curl -fsSL <raw url of this file> | bash -s -- <github-repo-url>
#    or:  bash deploy/setup-server.sh https://github.com/<you>/traveBuddy.git
set -euo pipefail

REPO_URL="${1:-https://github.com/RSAgr/traveBuddy.git}"
APP_DIR="$HOME/traveBuddy"

echo "==> Adding 2 GB swap (keeps builds from running out of memory)"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Installing Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

echo "==> Fetching the code"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"

if [ ! -f .env ]; then
  echo "==> Writing .env"
  PUBLIC_IP="$(curl -fsS https://checkip.amazonaws.com | tr -d '[:space:]')"
  cat > .env <<ENV
# Public address. <ip>.sslip.io gives you free HTTPS without buying a domain.
SITE_ADDRESS=${PUBLIC_IP//./-}.sslip.io
POSTGRES_PASSWORD=$(openssl rand -hex 16)
MOCK_TRAVEL_DATA_ENABLED=true
GEMINI_API_KEY=
GOOGLE_MAPS_API_KEY=
ENV
fi

echo "==> Building and starting (first build takes a few minutes)"
sudo docker compose -f docker-compose.prod.yml up -d --build

SITE="$(grep '^SITE_ADDRESS=' .env | cut -d= -f2)"
echo
echo "Done. Open: https://$SITE"
echo "Logs:  cd $APP_DIR && sudo docker compose -f docker-compose.prod.yml logs -f"
