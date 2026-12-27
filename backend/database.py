"""
Módulo de acceso a la base de datos SQLite.
Se encarga de inicializar las tablas desde schema.sql, cargar datos de ejemplo
la primera vez y exponer funciones limpias para el servidor API.
"""

import hashlib
import os
import secrets
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "database.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def hash_password(password: str, salt: str | None = None) -> str:
    if salt is None:
        salt = secrets.token_hex(8)
    digest = hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()
    return f"{salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt, _ = stored_hash.split("$", 1)
    return hash_password(password, salt) == stored_hash


def init_db() -> None:
    """Crea las tablas si no existen y asegura la cuenta de moderación Master."""
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    with get_connection() as conn:
        conn.executescript(schema_sql)
        ensure_master_user(conn)


def ensure_master_user(conn: sqlite3.Connection) -> None:
    """Crea el usuario administrador 'master' si aún no existe."""
    exists = conn.execute("SELECT id FROM users WHERE username = 'master'").fetchone()
    if not exists:
        conn.execute(
            "INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)",
            ("master", hash_password("poiuytrewq"), "Master (Admin)"),
        )

