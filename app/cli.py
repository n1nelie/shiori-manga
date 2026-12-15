"""CLI utility for VPS administration (emergency password reset, user list).

Usage inside Docker:
  docker exec -it shiori-manga python -m app.cli list-users
  docker exec -it shiori-manga python -m app.cli reset-password <username>
"""

import argparse
import getpass
import sys

from app.database import db_session, init_db
from app.security import encrypt_secret_value, generate_recovery_key, hash_password, normalize_recovery_key


def cmd_list_users() -> int:
    init_db()
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, username, display_name, role, created_at FROM users ORDER BY id ASC"
        ).fetchall()
    if not rows:
        print("Пользователей пока нет.")
        return 0
    for r in rows:
        print(f"#{r['id']}  @{r['username']}  ({r['display_name']})  [{r['role']}]  создан {r['created_at']}")
    return 0


def cmd_reset_password(username: str, password: str | None) -> int:
    init_db()
    if not password:
        password = getpass.getpass(f"Новый пароль для @{username} (минимум 6 символов): ")
        confirm = getpass.getpass("Повторите пароль: ")
        if password != confirm:
            print("Ошибка: пароли не совпадают.", file=sys.stderr)
            return 1
    if len(password) < 6:
        print("Ошибка: пароль должен быть не короче 6 символов.", file=sys.stderr)
        return 1

    new_hash = hash_password(password)
    new_recovery = generate_recovery_key()
    new_recovery_hash = hash_password(normalize_recovery_key(new_recovery))
    new_recovery_enc = encrypt_secret_value(new_recovery)

    with db_session() as conn:
        res = conn.execute(
            "UPDATE users SET password_hash = ?, recovery_hash = ?, recovery_key_enc = ? WHERE username = ? COLLATE NOCASE",
            (new_hash, new_recovery_hash, new_recovery_enc, username.strip()),
        )
        if res.rowcount == 0:
            print(f"Пользователь @{username} не найден.", file=sys.stderr)
            return 1

    print(f"Пароль для @{username} успешно обновлён.")
    print(f"Новый код восстановления: {new_recovery}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Shiori VPS Admin CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list-users", help="Показать список всех пользователей")

    rp = sub.add_parser("reset-password", help="Сбросить пароль пользователя")
    rp.add_argument("username", help="Логин пользователя")
    rp.add_argument("--password", default=None, help="Новый пароль (если не указан — запросит безопасно)")

    args = parser.parse_args()
    if args.command == "list-users":
        return cmd_list_users()
    if args.command == "reset-password":
        return cmd_reset_password(args.username, args.password)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
