#!/usr/bin/env bash
# Installe Claude Bot sur un serveur Ubuntu (22.04 ou 24.04), pour qu'il tourne 24 h/24.
# À lancer sur le serveur, en root, depuis le dossier où tu as envoyé claude-bot :
#   bash /opt/claude-bot/deploy/installer-serveur.sh
set -euo pipefail
APP=/opt/claude-bot

if [ "$(id -u)" -ne 0 ]; then echo "Lance ce script en root (ou avec sudo)."; exit 1; fi
if [ ! -f "$APP/server.js" ]; then echo "Je ne trouve pas $APP/server.js : envoie d'abord le dossier claude-bot dans /opt."; exit 1; fi

echo "== 1/5 Mises à jour et pare-feu"
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates ufw unattended-upgrades
ufw allow OpenSSH >/dev/null
ufw --force enable >/dev/null

echo "== 2/5 Node.js 24"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "== 3/5 Utilisateur dédié et droits"
id claudebot >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin claudebot
mkdir -p "$APP/data"
chown -R claudebot:claudebot "$APP"
[ -f "$APP/.env" ] && chmod 600 "$APP/.env"

echo "== 4/5 Service qui redémarre tout seul (même après une coupure)"
cat > /etc/systemd/system/claude-bot.service <<UNIT
[Unit]
Description=Claude Bot
After=network-online.target
Wants=network-online.target

[Service]
User=claudebot
WorkingDirectory=$APP
ExecStart=/usr/bin/node --env-file-if-exists=.env server.js
Restart=always
RestartSec=10
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$APP/data
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable claude-bot
systemctl restart claude-bot
sleep 3
systemctl --no-pager --lines=5 status claude-bot || true

echo "== 5/5 Accès privé depuis ton téléphone (Tailscale)"
if ! command -v tailscale >/dev/null; then curl -fsSL https://tailscale.com/install.sh | sh; fi
echo
echo ">>> Ouvre le lien qui va s'afficher et connecte-toi avec TON compte Tailscale."
tailscale up
tailscale serve --bg 3000
echo
echo "C'est prêt. Adresse de l'appli (seulement depuis tes appareils connectés à Tailscale) :"
tailscale serve status | grep -o 'https://[^ ]*' | head -1 || true
echo "Journal du bot :  journalctl -u claude-bot -f"
