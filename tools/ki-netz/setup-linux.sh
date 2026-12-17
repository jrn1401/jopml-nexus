#!/usr/bin/env bash
# KI-Netz: Linux-Rechner einrichten – Oracle-Server (Tresor + Dauer-Knoten) oder Linux-PC (Rechenknoten).
#
#   sudo bash tools/ki-netz/setup-linux.sh oracle      # Oracle Always Free (Ubuntu 24.04, Ampere/ARM oder x86)
#   sudo bash tools/ki-netz/setup-linux.sh pc          # beliebiger Linux-PC mit Ollama
#
# Was passiert (jeder Schritt wird angezeigt, nichts öffnet einen Port):
#   1. Sicherheitsupdates automatisch (unattended-upgrades)
#   2. Systembenutzer „kinetz“ ohne Login, Ordner /opt/ki-netz, /etc/ki-netz (0700)
#   3. Ollama (offizielles Installationsskript, lauscht nur auf 127.0.0.1) + Modell
#   4. Oracle: Tresor-Ordner /srv/tresor/data und Tresor-Schlüssel (32 Byte, 0600) – Kopie EINMAL angezeigt
#   5. Token aus Nexus › KI-Netz › Rechenknoten abfragen (Eingabe unsichtbar), Datei 0600
#   6. systemd-Dienst „ki-netz“ mit Härtung (kein Schreibzugriff außer Tresor, keine neuen Rechte)
set -euo pipefail
ROLE=${1:-}
[[ "$ROLE" == "oracle" || "$ROLE" == "pc" ]] || { echo "Aufruf: sudo bash $0 oracle|pc"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo starten"; exit 1; }
HERE=$(cd "$(dirname "$0")/../.." && pwd)
MODEL=${KI_NETZ_MODEL:-qwen3.5:4b}
ask() { read -r -p "$1 [j/N] " a; [[ "$a" =~ ^[jJyY]$ ]]; }

echo "== 1/6 Sicherheitsupdates"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades python3 curl ca-certificates >/dev/null
[[ "$ROLE" == "oracle" ]] && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-cryptography >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true

echo "== 2/6 Benutzer und Ordner"
id kinetz >/dev/null 2>&1 || useradd --system --home /opt/ki-netz --shell /usr/sbin/nologin kinetz
install -d -o root -g root -m 0755 /opt/ki-netz
if [[ -f "$HERE/agent/ki_worker.py" ]]; then
  install -o root -g root -m 0644 "$HERE/agent/ki_worker.py" /opt/ki-netz/ki_worker.py
  install -o root -g root -m 0644 "$HERE/agent/gaming_guard.py" /opt/ki-netz/gaming_guard.py
else
  # Ohne Repo (Download aus Nexus › KI-Netz › PC hinzufügen): Worker von der Nexus-Seite
  curl -fsSL https://jrn1401.github.io/jopml-nexus/agent/ki_worker.py -o /opt/ki-netz/ki_worker.py
  curl -fsSL https://jrn1401.github.io/jopml-nexus/agent/gaming_guard.py -o /opt/ki-netz/gaming_guard.py
  chmod 0644 /opt/ki-netz/ki_worker.py /opt/ki-netz/gaming_guard.py
fi
install -d -o kinetz -g kinetz -m 0700 /etc/ki-netz

echo "== 3/6 Ollama"
if ! command -v ollama >/dev/null; then
  if ask "Ollama mit dem offiziellen Skript von ollama.com installieren?"; then curl -fsSL https://ollama.com/install.sh | sh; else echo "Ohne Ollama nur Tresor-Betrieb"; fi
fi
if command -v ollama >/dev/null; then
  mkdir -p /etc/systemd/system/ollama.service.d
  printf '[Service]\nEnvironment="OLLAMA_HOST=127.0.0.1:11434"\n' > /etc/systemd/system/ollama.service.d/local-only.conf
  systemctl daemon-reload; systemctl restart ollama || true; sleep 3
  ask "Modell $MODEL laden (ca. 3 GB)?" && ollama pull "$MODEL" || true
fi

ARGS=""
if [[ "$ROLE" == "oracle" ]]; then
  echo "== 4/6 Tresor"
  if mountpoint -q /srv/tresor; then echo "Block-Volume unter /srv/tresor gefunden"; else
    echo "Hinweis: kein eigenes Block-Volume unter /srv/tresor gemountet – der Tresor liegt dann auf dem Boot-Volume."
    echo "         Empfohlen: in der Oracle-Konsole ein Block-Volume (z. B. 150 GB) anhängen und unter /srv/tresor mounten."
  fi
  install -d -o kinetz -g kinetz -m 0700 /srv/tresor /srv/tresor/data
  if [[ ! -s /etc/ki-netz/vault.key ]]; then
    umask 077; head -c 32 /dev/urandom > /etc/ki-netz/vault.key; chown kinetz:kinetz /etc/ki-netz/vault.key; chmod 600 /etc/ki-netz/vault.key
    echo
    echo "!! Tresor-Schlüssel – JETZT sicher aufbewahren (z. B. Vaultwarden). Ohne ihn sind die Daten verloren:"
    base64 /etc/ki-netz/vault.key
    echo "   (wird nicht noch einmal angezeigt)"; echo
  fi
  ARGS="--vault /srv/tresor/data --vault-key /etc/ki-netz/vault.key"
else
  echo "== 4/6 (kein Tresor auf einem PC)"
fi

echo "== 5/6 Token"
if [[ ! -s /etc/ki-netz/token ]]; then
  read -r -s -p "Token aus Nexus › KI-Netz › Rechenknoten (nxw_…): " TOKEN; echo
  [[ "$TOKEN" =~ ^nxw_[0-9a-f]{48}$ ]] || { echo "Token hat das falsche Format"; exit 1; }
  umask 077; printf '%s' "$TOKEN" > /etc/ki-netz/token; chown kinetz:kinetz /etc/ki-netz/token; chmod 600 /etc/ki-netz/token
  unset TOKEN
fi

echo "== 6/6 Dienst"
cat > /etc/systemd/system/ki-netz.service <<UNIT
[Unit]
Description=KI-Netz-Worker ($ROLE)
After=network-online.target ollama.service
Wants=network-online.target

[Service]
User=kinetz
Group=kinetz
Environment=KI_NETZ_HOME=/etc/ki-netz
ExecStart=/usr/bin/python3 -I /opt/ki-netz/ki_worker.py $ARGS
Restart=always
RestartSec=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
ReadWritePaths=$( [[ "$ROLE" == "oracle" ]] && echo /srv/tresor/data || echo /etc/ki-netz )

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now ki-netz
sleep 3
systemctl --no-pager --lines=5 status ki-netz || true
echo
echo "Fertig. Der Rechner erscheint in Nexus › KI-Netz als online. Logs: journalctl -u ki-netz -f"
echo "Offene Ports: keine neuen (Ollama nur 127.0.0.1, der Worker verbindet sich nur ausgehend)."
