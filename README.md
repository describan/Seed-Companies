# Red de Empresas — Mapa de Nodos, Productos y Servicios

Aplicación web sencilla para gestionar un ecosistema de empresas de un juego, sus productos/servicios y su mapa visual de nodos.

## Estructura del proyecto

```text
Seed company/
├── backend/
│   ├── schema.sql      # Esquema relacional SQLite (users, companies, products, company_nodes, company_links)
│   ├── database.py     # Conexión SQLite, hash de contraseñas y datos iniciales de ejemplo
│   └── server.py       # Servidor HTTP + API REST (sin dependencias externas)
├── frontend/
│   ├── index.html      # Interfaz principal (Mapa + Directorio + Portal de usuario)
│   ├── styles.css      # Estilos oscuros modernos y responsive
│   └── app.js          # Lógica del mapa en Canvas, búsqueda instantánea y portal
└── iniciar.bat         # Lanzador rápido para Windows
```

## Cómo funciona la base de datos

El archivo `backend/schema.sql` define 5 tablas conectadas entre sí:

1. **`users`**: Los jugadores (`username`, `password_hash`, `display_name`).
2. **`companies`**: Cada empresa pertenece a un usuario (`user_id -> users.id`).
3. **`products`**: Productos y servicios de cada empresa (`company_id -> companies.id`), indicando si **lo proveen** (`disponible`), es **bajo pedido** (`bajo_pedido`) o **pueden proveerlo** (`potencial`).
4. **`company_nodes`**: Posición (`pos_x`, `pos_y`), color y tamaño de cada empresa en el mapa (`company_id -> companies.id`).
5. **`company_links`**: Conexiones comerciales o logísticas entre nodos de empresas.

## Cómo ejecutarlo

### Opción 1: Con servidor y base de datos SQLite real (Recomendado)
1. Asegúrate de tener **Python 3** instalado (sin librerías extra).
2. Haz doble clic en `iniciar.bat` o ejecuta en terminal:
   ```powershell
   python backend/server.py
   ```
3. Abre `http://127.0.0.1:8000` en tu navegador.

### Opción 2: Vista rápida sin instalar nada
Puedes abrir directamente `frontend/index.html` en tu navegador. Funcionará en **Modo Demo Local** (guardando los cambios en `localStorage` de tu navegador) para que puedas probar el mapa, el buscador y el portal al instante.

## Moneda y tarifas
- Moneda oficial del juego: **SC**.
- Rutas de delivery / transporte: expresadas en **SC/km**.

La base de datos inicia completamente vacía para que cada jugador cree su usuario y registre su propia empresa.

