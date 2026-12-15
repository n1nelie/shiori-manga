#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Shiori — Автоматическая установка на VPS (Ubuntu / Debian)
# Использование:
#   sudo bash deploy/install.sh
#   sudo bash deploy/install.sh --domain manga.example.com --port 8000 --proxy auto
# ==============================================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
err()   { echo -e "${RED}[ERROR]${NC} $*" >&2; }

if [[ "${EUID}" -ne 0 ]]; then
  err "Запустите скрипт с правами root: sudo bash deploy/install.sh"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${APP_DIR}"

DOMAIN=""
HOST_PORT=""
PROXY_MODE="auto"   # auto | caddy | nginx | none
CERTBOT_EMAIL=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --port)   HOST_PORT="${2:-}"; shift 2 ;;
    --proxy)  PROXY_MODE="${2:-auto}"; shift 2 ;;
    --email)  CERTBOT_EMAIL="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Использование: sudo bash deploy/install.sh [--domain manga.site.ru] [--port 8000] [--proxy auto|caddy|nginx|none] [--email you@mail.com]"
      exit 0
      ;;
    *) err "Неизвестный параметр: $1"; exit 1 ;;
  esac
done

port_in_use() {
  local p="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -tlnH 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${p}$"
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"${p}" -sTCP:LISTEN >/dev/null 2>&1
  else
    return 1
  fi
}

find_free_port() {
  local p=8000
  # Если на 8000 уже крутится сам контейнер shiori-manga, оставляем 8000
  if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx 'shiori-manga'; then
    echo "8000"
    return
  fi
  while port_in_use "${p}"; do
    p=$((p + 1))
  done
  echo "${p}"
}

detect_proxy() {
  if systemctl is-active --quiet nginx 2>/dev/null; then
    echo "nginx"
  elif systemctl is-active --quiet caddy 2>/dev/null; then
    echo "caddy"
  else
    echo "caddy"
  fi
}

echo -e "\n${BOLD}=== Установка Shiori (Трекер манги и манхвы) ===${NC}"
echo -e "Папка проекта: ${BOLD}${APP_DIR}${NC}\n"

# 1. Запрос поддомена
if [[ -z "${DOMAIN}" ]]; then
  read -r -p "Введите поддомен для Shiori (например, manga.example.com, или Enter для запуска без домена): " DOMAIN
  DOMAIN="$(echo "${DOMAIN}" | tr -d '[:space:]' | sed 's|^https\?://||; s|/.*$||')"
fi

# 2. Выбор локального порта
DEFAULT_PORT="$(find_free_port)"
if [[ -z "${HOST_PORT}" ]]; then
  read -r -p "Локальный порт контейнера на 127.0.0.1 [${DEFAULT_PORT}]: " HOST_PORT
  HOST_PORT="${HOST_PORT:-$DEFAULT_PORT}"
fi

if ! [[ "${HOST_PORT}" =~ ^[0-9]+$ ]] || (( HOST_PORT < 1024 || HOST_PORT > 65535 )); then
  err "Некорректный порт: ${HOST_PORT} (укажите число от 1024 до 65535)"
  exit 1
fi

# 3. Выбор прокси и HTTPS
if [[ -z "${DOMAIN}" ]]; then
  PROXY_MODE="none"
  warn "Домен не указан — HTTPS и обратный прокси настраиваться не будут."
elif [[ "${PROXY_MODE}" == "auto" ]]; then
  DETECTED="$(detect_proxy)"
  echo ""
  echo "Выберите способ настройки HTTPS для ${DOMAIN}:"
  if [[ "${DETECTED}" == "nginx" ]]; then
    echo "  1) Nginx + Certbot (обнаружен запущенный Nginx) [по умолчанию]"
    echo "  2) Caddy (авто-HTTPS)"
    echo "  3) Не настраивать (у меня свой прокси: NPM / Traefik / Cloudflare Tunnel)"
    read -r -p "Ваш выбор [1]: " choice
    case "${choice:-1}" in
      1) PROXY_MODE="nginx" ;;
      2) PROXY_MODE="caddy" ;;
      3) PROXY_MODE="none" ;;
      *) PROXY_MODE="nginx" ;;
    esac
  else
    echo "  1) Caddy — самый простой авто-HTTPS Let's Encrypt [по умолчанию]"
    echo "  2) Nginx + Certbot"
    echo "  3) Не настраивать (у меня свой прокси: NPM / Traefik / Cloudflare Tunnel)"
    read -r -p "Ваш выбор [1]: " choice
    case "${choice:-1}" in
      1) PROXY_MODE="caddy" ;;
      2) PROXY_MODE="nginx" ;;
      3) PROXY_MODE="none" ;;
      *) PROXY_MODE="caddy" ;;
    esac
  fi
fi

# 4. Базовые пакеты и Docker
if ! command -v curl >/dev/null 2>&1; then
  info "Устанавливаю curl..."
  apt-get update -qq && apt-get install -y -qq curl
fi

if ! command -v docker >/dev/null 2>&1; then
  info "Docker не найден — устанавливаю через официальный скрипт get.docker.com..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  ok "Docker установлен."
else
  ok "Docker уже установлен ($(docker --version | cut -d',' -f1))."
fi

if ! docker compose version >/dev/null 2>&1; then
  info "Устанавливаю плагин docker-compose-plugin..."
  apt-get update -qq && apt-get install -y -qq docker-compose-plugin
fi

# 5. Создание .env (не трогает файлы git!)
COOKIE_SECURE="true"
if [[ -z "${DOMAIN}" ]]; then
  COOKIE_SECURE="false"
fi

if [[ ! -f "${APP_DIR}/.env" ]]; then
  info "Создаю .env..."
  cat > "${APP_DIR}/.env" <<EOF
HOST_PORT=${HOST_PORT}
PORT=8000
DATA_DIR=/data
COOKIE_SECURE=${COOKIE_SECURE}
APP_NAME=Shiori
SECRET_KEY=
EOF
  chmod 600 "${APP_DIR}/.env"
else
  info "Обновляю HOST_PORT и COOKIE_SECURE в существующем .env..."
  if grep -q '^HOST_PORT=' "${APP_DIR}/.env"; then
    sed -i "s|^HOST_PORT=.*|HOST_PORT=${HOST_PORT}|" "${APP_DIR}/.env"
  else
    echo "HOST_PORT=${HOST_PORT}" >> "${APP_DIR}/.env"
  fi
  if grep -q '^COOKIE_SECURE=' "${APP_DIR}/.env"; then
    sed -i "s|^COOKIE_SECURE=.*|COOKIE_SECURE=${COOKIE_SECURE}|" "${APP_DIR}/.env"
  else
    echo "COOKIE_SECURE=${COOKIE_SECURE}" >> "${APP_DIR}/.env"
  fi
fi

mkdir -p "${APP_DIR}/data/covers"

# 6. Сборка и запуск Docker-контейнера
info "Собираю и запускаю контейнер Shiori..."
docker compose up -d --build

info "Жду готовности приложения на http://127.0.0.1:${HOST_PORT}/api/health ..."
READY=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [[ "${READY}" -ne 1 ]]; then
  err "Контейнер не ответил за 30 секунд. Проверьте логи: docker compose logs"
  exit 1
fi
ok "Shiori запущен и отвечает на 127.0.0.1:${HOST_PORT}."

# 7. Настройка обратного прокси + HTTPS
if [[ "${PROXY_MODE}" == "caddy" ]]; then
  if ! command -v caddy >/dev/null 2>&1; then
    info "Устанавливаю Caddy..."
    apt-get update -qq
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
    apt-get update -qq
    apt-get install -y -qq caddy
  fi

  mkdir -p /etc/caddy
  touch /etc/caddy/Caddyfile

  if grep -qE "^[[:space:]]*${DOMAIN}[[:space:]]*\{" /etc/caddy/Caddyfile; then
    warn "Блок для ${DOMAIN} уже есть в /etc/caddy/Caddyfile — пропускаю добавление."
  else
    info "Добавляю ${DOMAIN} в /etc/caddy/Caddyfile..."
    cat >> /etc/caddy/Caddyfile <<EOF

# Shiori Manga Tracker
${DOMAIN} {
    encode zstd gzip
    reverse_proxy 127.0.0.1:${HOST_PORT}
}
EOF
  fi

  caddy validate --config /etc/caddy/Caddyfile >/dev/null
  systemctl enable --now caddy
  systemctl reload caddy
  ok "Caddy настроен! HTTPS-сертификат для ${DOMAIN} выпустится автоматически."

elif [[ "${PROXY_MODE}" == "nginx" ]]; then
  if ! command -v nginx >/dev/null 2>&1; then
    info "Устанавливаю Nginx..."
    apt-get update -qq && apt-get install -y -qq nginx
  fi

  NGINX_CONF="/etc/nginx/sites-available/shiori-${DOMAIN}.conf"
  info "Создаю конфиг Nginx: ${NGINX_CONF}"
  cat > "${NGINX_CONF}" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    client_max_body_size 8M;

    location / {
        proxy_pass http://127.0.0.1:${HOST_PORT};
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

  ln -sf "${NGINX_CONF}" "/etc/nginx/sites-enabled/shiori-${DOMAIN}.conf"
  nginx -t
  systemctl enable --now nginx
  systemctl reload nginx

  if ! command -v certbot >/dev/null 2>&1; then
    info "Устанавливаю Certbot для Nginx..."
    apt-get update -qq && apt-get install -y -qq certbot python3-certbot-nginx
  fi

  info "Выпускаю HTTPS-сертификат Let's Encrypt для ${DOMAIN}..."
  if [[ -n "${CERTBOT_EMAIL}" ]]; then
    certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos -m "${CERTBOT_EMAIL}" --redirect
  else
    certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --register-unsafely-without-email --redirect
  fi
  ok "Nginx + HTTPS для ${DOMAIN} успешно настроены!"
fi

# 8. Открываем 80/443 в UFW, если фаервол активен
if [[ "${PROXY_MODE}" != "none" ]] && command -v ufw >/dev/null 2>&1; then
  if ufw status 2>/dev/null | grep -qi "Status: active"; then
    info "Открываю порты 80 и 443 в UFW..."
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    ok "Порты 80 и 443 открыты в UFW."
  fi
fi

echo ""
echo -e "${GREEN}${BOLD}====================================================${NC}"
echo -e "${GREEN}${BOLD}  Shiori успешно установлен и запущен!${NC}"
echo -e "${GREEN}${BOLD}====================================================${NC}"
if [[ -n "${DOMAIN}" ]]; then
  echo -e "  URL приложения:   ${BOLD}https://${DOMAIN}${NC}"
  if [[ "${PROXY_MODE}" == "none" ]]; then
    echo -e "  Настройте свой прокси на: ${BOLD}http://127.0.0.1:${HOST_PORT}${NC}"
  fi
else
  echo -e "  Локальный адрес:  ${BOLD}http://127.0.0.1:${HOST_PORT}${NC}"
fi
echo -e "  База и обложки:   ${APP_DIR}/data"
echo -e "  Обновить позже:   ${CYAN}cd ${APP_DIR} && sudo bash deploy/update.sh${NC}"
echo -e "  Логи контейнера:  ${CYAN}cd ${APP_DIR} && docker compose logs -f${NC}"
echo -e "  Сброс пароля:     ${CYAN}docker exec -it shiori-manga python -m app.cli reset-password <логин>${NC}"
echo ""
