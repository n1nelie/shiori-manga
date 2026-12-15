#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Shiori — Безопасное обновление на VPS в 1 команду
# Делает бэкап SQLite, подтягивает свежий код из Git и пересобирает контейнер.
# ==============================================================================

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

info() { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()   { echo -e "${GREEN}[OK]${NC} $*"; }
err()  { echo -e "${RED}[ERROR]${NC} $*" >&2; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${APP_DIR}"

# 1. Автобэкап базы SQLite перед обновлением
if [[ -f "${APP_DIR}/data/shiori.db" ]]; then
  mkdir -p "${APP_DIR}/backups"
  BACKUP_FILE="${APP_DIR}/backups/shiori-$(date +%Y%m%d-%H%M%S).db"
  cp "${APP_DIR}/data/shiori.db" "${BACKUP_FILE}"
  ok "Создан бэкап базы: ${BACKUP_FILE}"
  # Храним последние 10 автобэкапов
  ls -1t "${APP_DIR}/backups"/shiori-*.db 2>/dev/null | tail -n +11 | xargs -r rm -f
fi

# 2. Обновление кода из Git
if [[ -d "${APP_DIR}/.git" ]]; then
  info "Загружаю обновления из Git..."
  git pull --ff-only
else
  info "Папка .git не найдена — пересобираю текущие файлы."
fi

# 3. Пересборка и перезапуск контейнера
info "Пересобираю и перезапускаю контейнер..."
docker compose up -d --build

HOST_PORT="8000"
if [[ -f "${APP_DIR}/.env" ]]; then
  ENV_PORT="$(grep -E '^HOST_PORT=' "${APP_DIR}/.env" | tail -n1 | cut -d'=' -f2 | tr -d '[:space:]')"
  if [[ -n "${ENV_PORT}" ]]; then
    HOST_PORT="${ENV_PORT}"
  fi
fi

info "Проверяю работоспособность (http://127.0.0.1:${HOST_PORT}/api/health)..."
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health" >/dev/null 2>&1; then
    ok "Shiori успешно обновлён и работает!"
    exit 0
  fi
  sleep 1
done

err "Контейнер не ответил после обновления. Проверьте логи: docker compose logs --tail=50"
exit 1
