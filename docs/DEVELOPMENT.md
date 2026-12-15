# Локальный запуск и разработка

Инструкция для запуска Shiori локально на ПК, знакомства со структурой проекта и прогона автотестов.

---

## Требования
* **Python 3.12+** (Node.js и сборщики фронтенда не требуются — интерфейс написан на чистых ES Modules и CSS).

---

## Локальный запуск

### Windows (PowerShell)
```powershell
git clone https://github.com/n1nelie/shiori-manga.git
cd shiori-manga

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

uvicorn app.main:app --reload --port 8000
```

### Linux / macOS
```bash
git clone https://github.com/n1nelie/shiori-manga.git
cd shiori-manga

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

uvicorn app.main:app --reload --port 8000
```

После запуска откройте [http://127.0.0.1:8000](http://127.0.0.1:8000) — при первом заходе появится экран первичной настройки владельца.

Локальный сброс пароля (если нужно в разработке):
```powershell
python -m app.cli list-users
python -m app.cli reset-password <логин>
```

---

## Запуск автотестов

Установите `pytest` в виртуальное окружение и запустите набор тестов:

```bash
pip install pytest
pytest -v
```

Тесты используют временную изолированную директорию `DATA_DIR` и не затрагивают вашу локальную папку `data/`.

---

## Архитектура и структура проекта

```text
shiori-manga/
├── app/
│   ├── main.py                # Точка входа FastAPI, статика, PWA-маршруты, robots.txt
│   ├── config.py              # Конфигурация из окружения и автогенерация SECRET_KEY
│   ├── database.py            # Схема SQLite и автоматические миграции
│   ├── security.py            # PBKDF2-SHA256, HMAC-сессии, rate-limit, шифрование кода восстановления
│   ├── models.py              # Pydantic-схемы запросов
│   ├── cli.py                 # Консольная утилита администрирования (list-users / reset-password)
│   ├── routers/
│   │   ├── auth.py            # Авторизация, регистрация по инвайту, восстановление пароля, очистка данных
│   │   ├── invites.py         # Инвайт-коды и админ-сброс паролей друзей
│   │   ├── manga.py           # Каталог, история глав, +1, загрузка обложек, JSON-бэкапы
│   │   ├── parse.py           # Разбор ссылок и поиск по Shikimori / MangaDex
│   │   └── share.py           # Настройки шеринга и публичный read-only API
│   └── services/
│       ├── shikimori.py       # Shikimori GraphQL API + MangaDex фолбэк + локальный кэш обложек
│       └── url_parser.py      # Парсер ссылок (MangaLib, Teletype и др.) + строгое сопоставление
├── static/
│   ├── index.html             # Оболочка SPA + PWA-теги для Android и iOS
│   ├── manifest.webmanifest   # Манифест PWA + Android Web Share Target (/quick-add)
│   ├── sw.js                  # Service Worker (офлайн-оболочка и кэш обложек)
│   ├── css/styles.css         # Адаптивная тёмная тема (mobile-first)
│   ├── icons/                 # SVG и PNG-иконки для Android / iOS
│   └── js/                    # Модульный фронтенд (api.js, utils.js, views.js, app.js)
├── deploy/
│   ├── install.sh             # Автоустановщик на VPS (Docker + Caddy/Nginx + HTTPS)
│   ├── update.sh              # Обновление на VPS с автобэкапом БД
│   ├── Caddyfile              # Шаблон конфига Caddy
│   └── nginx.conf             # Шаблон конфига Nginx
├── docs/                      # Документация и скриншоты
├── tests/                     # Автотесты (pytest)
├── Dockerfile
└── docker-compose.yml
```
