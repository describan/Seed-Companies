-- ============================================================================
-- Esquema de Base de Datos: Red de Empresas (Mapa de Nodos y Productos)
-- Motor: SQLite 3
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. USUARIOS: Cada jugador que accede al portal para gestionar su empresa
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    display_name  TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Sesiones simples para mantener al usuario conectado en el portal
CREATE TABLE IF NOT EXISTS sessions (
    token       TEXT    PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 2. EMPRESAS: Relacionadas con su usuario propietario (1 usuario -> 1 o más empresas)
CREATE TABLE IF NOT EXISTS companies (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    name         TEXT    NOT NULL UNIQUE,
    sector       TEXT    NOT NULL DEFAULT 'General',
    description  TEXT    NOT NULL DEFAULT '',
    contact_info TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 3. PRODUCTOS Y SERVICIOS: Lo que cada empresa provee o puede proveer
CREATE TABLE IF NOT EXISTS products (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id   INTEGER NOT NULL,
    name         TEXT    NOT NULL,
    type         TEXT    NOT NULL CHECK (type IN ('producto', 'servicio')),
    category     TEXT    NOT NULL DEFAULT 'General',
    -- 'disponible' = lo provee ahora | 'bajo_pedido' = bajo pedido | 'potencial' = puede proveerlo
    availability TEXT    NOT NULL DEFAULT 'disponible' CHECK (availability IN ('disponible', 'bajo_pedido', 'potencial')),
    price_note   TEXT    NOT NULL DEFAULT '',
    description  TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

-- 4. NODOS DEL MAPA: Posición visual y estilo de cada empresa en el gran mapa
CREATE TABLE IF NOT EXISTS company_nodes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL UNIQUE,
    pos_x      REAL    NOT NULL DEFAULT 0.0,
    pos_y      REAL    NOT NULL DEFAULT 0.0,
    color      TEXT    NOT NULL DEFAULT '#3b82f6',
    radius     INTEGER NOT NULL DEFAULT 34,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

-- 5. DEMANDA DE MATERIALES: Lo que cada empresa necesita comprar/conseguir
CREATE TABLE IF NOT EXISTS demands (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id    INTEGER NOT NULL,
    material_name TEXT    NOT NULL,
    category      TEXT    NOT NULL DEFAULT 'Medicine',
    quantity      TEXT    NOT NULL DEFAULT '',
    max_price     TEXT    NOT NULL DEFAULT '',
    urgency       TEXT    NOT NULL DEFAULT 'normal' CHECK (urgency IN ('low', 'normal', 'high')),
    notes         TEXT    NOT NULL DEFAULT '',
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

-- Índices para acelerar las búsquedas de productos y empresas
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_company ON products(company_id);
CREATE INDEX IF NOT EXISTS idx_demands_company ON demands(company_id);
CREATE INDEX IF NOT EXISTS idx_companies_user ON companies(user_id);
