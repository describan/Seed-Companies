"""
Servidor Backend y API REST para la Red de Empresas.
Usa únicamente librerías estándar de Python (http.server + sqlite3 + json),
por lo que no requiere instalar dependencias externas.

Ejecutar con:
    python backend/server.py
Y abrir en el navegador:
    http://localhost:8000
"""

import json
import mimetypes
import re
import secrets
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from database import get_connection, hash_password, init_db, verify_password

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
HOST = "127.0.0.1"
PORT = 8000

# Realistic maximum price caps (in SC) per category to prevent chart-breaking troll prices
CATEGORY_MAX_PRICE_SC: dict[str, float] = {
    "Medicine": 500,
    "Food": 500,
    "Plants": 500,
    "Farming": 500,
    "Cooking": 500,
    "Food Processing": 500,
    "Water Treatment": 500,
    "Delivery": 1000,
    "Wood": 5000,
    "Stone": 5000,
    "Ores": 5000,
    "Fire Safety": 5000,
    "Masonry": 5000,
    "Carpentry": 5000,
    "Stone Processing": 5000,
    "Chemistry": 5000,
    "Glassworking": 5000,
    "Building": 10000,
    "Tailoring": 10000,
    "Electronics": 50000,
    "Metalworking": 98000,
    "Machines": 5000000,
}
DEFAULT_MAX_PRICE_SC = 5000


def validate_price_for_category(price_text: str, category: str) -> str | None:
    """Returns an English error message if the numeric price exceeds the category cap."""
    if not price_text:
        return None
    if "-" in price_text and re.search(r"-\s*\d", price_text):
        return "Price cannot be negative"
    max_allowed = CATEGORY_MAX_PRICE_SC.get(category, DEFAULT_MAX_PRICE_SC)
    numbers = re.findall(r"\d+(?:[.,]\d+)?", price_text)
    for raw in numbers:
        val = float(raw.replace(",", "."))
        if val <= 0:
            return "Price must be greater than 0 SC"
        if val > max_allowed:
            return f"Price exceeds the maximum allowed limit for {category} ({int(max_allowed):,} SC)"
    return None


class AppHandler(BaseHTTPRequestHandler):
    """Manejador de peticiones HTTP: sirve el frontend y los endpoints /api/*."""

    def log_message(self, format: str, *args) -> None:
        print(f"[API] {self.address_string()} - {format % args}")

    # ------------------------------------------------------------------
    # Utilidades de respuesta y lectura de JSON
    # ------------------------------------------------------------------
    def send_json(self, status: int, payload: dict | list) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def get_current_user(self, conn: sqlite3.Connection) -> sqlite3.Row | None:
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        token = auth.removeprefix("Bearer ").strip()
        if not token:
            return None
        return conn.execute(
            """
            SELECT u.id, u.username, u.display_name
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()

    @staticmethod
    def is_master(user: sqlite3.Row | dict | None) -> bool:
        return bool(user and user["username"] == "master")

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.end_headers()

    # ------------------------------------------------------------------
    # Rutas GET
    # ------------------------------------------------------------------
    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/map":
            return self.handle_get_map()
        if path == "/api/auth/me":
            return self.handle_me()

        # Servir archivos estáticos del frontend
        self.serve_static(path)

    def serve_static(self, path: str) -> None:
        if path == "/":
            path = "/index.html"
        rel = path.lstrip("/")
        target = (FRONTEND_DIR / rel).resolve()

        if not str(target).startswith(str(FRONTEND_DIR.resolve())) or not target.is_file():
            self.send_error(404, "File not found")
            return

        mime, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_get_map(self) -> None:
        with get_connection() as conn:
            companies_rows = conn.execute(
                """
                SELECT c.id, c.user_id, c.name, c.sector, c.description, c.contact_info,
                       u.username AS owner_username, u.display_name AS owner_name,
                       n.pos_x, n.pos_y, n.color, n.radius
                FROM companies c
                JOIN users u ON u.id = c.user_id
                LEFT JOIN company_nodes n ON n.company_id = c.id
                ORDER BY c.id ASC
                """
            ).fetchall()

            products_rows = conn.execute(
                """
                SELECT id, company_id, name, type, category, availability, price_note, description
                FROM products
                ORDER BY id ASC
                """
            ).fetchall()

            demands_rows = conn.execute(
                """
                SELECT d.id, d.company_id, d.material_name, d.category, d.quantity, d.max_price, d.urgency, d.notes,
                       c.name AS company_name
                FROM demands d
                JOIN companies c ON c.id = d.company_id
                ORDER BY d.id DESC
                """
            ).fetchall()

        products_by_company: dict[int, list[dict]] = {}
        for p in products_rows:
            products_by_company.setdefault(p["company_id"], []).append(dict(p))

        demands_by_company: dict[int, list[dict]] = {}
        for d in demands_rows:
            demands_by_company.setdefault(d["company_id"], []).append(dict(d))

        companies = []
        for c in companies_rows:
            companies.append(
                {
                    "id": c["id"],
                    "user_id": c["user_id"],
                    "name": c["name"],
                    "sector": c["sector"],
                    "description": c["description"],
                    "contact_info": c["contact_info"],
                    "owner_username": c["owner_username"],
                    "owner_name": c["owner_name"],
                    "node": {
                        "pos_x": c["pos_x"] if c["pos_x"] is not None else 0.0,
                        "pos_y": c["pos_y"] if c["pos_y"] is not None else 0.0,
                        "color": c["color"] or "#3b82f6",
                        "radius": c["radius"] or 34,
                    },
                    "products": products_by_company.get(c["id"], []),
                    "demands": demands_by_company.get(c["id"], []),
                }
            )

        demands = [dict(d) for d in demands_rows]
        self.send_json(200, {"companies": companies, "demands": demands})

    def handle_me(self) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Not authenticated"})
            user_dict = dict(user)
            user_dict["is_admin"] = self.is_master(user)
            return self.send_json(200, {"user": user_dict})

    # ------------------------------------------------------------------
    # Rutas POST
    # ------------------------------------------------------------------
    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self.read_json()
        except json.JSONDecodeError:
            return self.send_json(400, {"error": "Invalid JSON"})

        if path == "/api/auth/register":
            return self.handle_register(body)
        if path == "/api/auth/login":
            return self.handle_login(body)
        if path == "/api/auth/logout":
            return self.handle_logout()
        if path == "/api/companies":
            return self.handle_create_company(body)
        if path == "/api/products":
            return self.handle_create_product(body)
        if path == "/api/demands":
            return self.handle_create_demand(body)
        if path == "/api/links":
            return self.handle_create_link(body)

        self.send_json(404, {"error": "Ruta no encontrada"})

    def handle_register(self, body: dict) -> None:
        username = (body.get("username") or "").strip().lower()
        password = body.get("password") or ""
        display_name = (body.get("display_name") or username).strip()

        if len(username) < 2 or len(password) < 3:
            return self.send_json(400, {"error": "Username (min 2 chars) and password (min 3) required"})

        with get_connection() as conn:
            try:
                cur = conn.execute(
                    "INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)",
                    (username, hash_password(password), display_name),
                )
            except sqlite3.IntegrityError:
                return self.send_json(409, {"error": "Username already exists"})

            user_id = cur.lastrowid
            token = secrets.token_hex(24)
            conn.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user_id))
            user = {"id": user_id, "username": username, "display_name": display_name}

        self.send_json(201, {"token": token, "user": user})

    def handle_login(self, body: dict) -> None:
        username = (body.get("username") or "").strip().lower()
        password = body.get("password") or ""

        with get_connection() as conn:
            user = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
            if not user or not verify_password(password, user["password_hash"]):
                return self.send_json(401, {"error": "Invalid username or password"})

            token = secrets.token_hex(24)
            conn.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user["id"]))
            user_data = {
                "id": user["id"],
                "username": user["username"],
                "display_name": user["display_name"],
                "is_admin": self.is_master(user),
            }

        self.send_json(200, {"token": token, "user": user_data})

    def handle_logout(self) -> None:
        auth = self.headers.get("Authorization", "")
        token = auth.removeprefix("Bearer ").strip()
        if token:
            with get_connection() as conn:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        self.send_json(200, {"ok": True})

    def handle_create_company(self, body: dict) -> None:
        name = (body.get("name") or "").strip()
        sector = (body.get("sector") or "General").strip()
        description = (body.get("description") or "").strip()
        contact_info = (body.get("contact_info") or "").strip()
        color = (body.get("color") or "#3b82f6").strip()
        pos_x = float(body.get("pos_x", 0))
        pos_y = float(body.get("pos_y", 0))

        if not name:
            return self.send_json(400, {"error": "Company name is required"})

        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Please sign in"})

            try:
                cur = conn.execute(
                    """
                    INSERT INTO companies (user_id, name, sector, description, contact_info)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (user["id"], name, sector, description, contact_info),
                )
            except sqlite3.IntegrityError:
                return self.send_json(409, {"error": "A company with that name already exists"})

            company_id = cur.lastrowid
            conn.execute(
                """
                INSERT INTO company_nodes (company_id, pos_x, pos_y, color, radius)
                VALUES (?, ?, ?, ?, 34)
                """,
                (company_id, pos_x, pos_y, color),
            )

        self.send_json(201, {"id": company_id})

    def handle_create_product(self, body: dict) -> None:
        company_id = body.get("company_id")
        name = (body.get("name") or "").strip()
        ptype = body.get("type", "producto")
        category = (body.get("category") or "General").strip()
        availability = body.get("availability", "disponible")
        price_note = (body.get("price_note") or "").strip()
        description = (body.get("description") or "").strip()

        if not company_id or not name:
            return self.send_json(400, {"error": "Missing company or product/service name"})

        price_err = validate_price_for_category(price_note, category)
        if price_err:
            return self.send_json(400, {"error": price_err})

        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Please sign in"})

            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (company_id,)).fetchone()
            if not comp or comp["user_id"] != user["id"]:
                return self.send_json(403, {"error": "You do not have permission for this company"})

            cur = conn.execute(
                """
                INSERT INTO products (company_id, name, type, category, availability, price_note, description)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (company_id, name, ptype, category, availability, price_note, description),
            )
            product_id = cur.lastrowid

        self.send_json(201, {"id": product_id})

    def handle_create_demand(self, body: dict) -> None:
        company_id = body.get("company_id")
        material_name = (body.get("material_name") or "").strip()
        category = (body.get("category") or "Medicine").strip()
        quantity = (body.get("quantity") or "").strip()
        max_price = (body.get("max_price") or "").strip()
        urgency = body.get("urgency", "normal")
        notes = (body.get("notes") or "").strip()

        if not company_id or not material_name:
            return self.send_json(400, {"error": "Missing company or material name"})

        price_err = validate_price_for_category(max_price, category)
        if price_err:
            return self.send_json(400, {"error": price_err})

        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Please sign in"})

            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (company_id,)).fetchone()
            if not comp or comp["user_id"] != user["id"]:
                return self.send_json(403, {"error": "You do not have permission for this company"})

            cur = conn.execute(
                """
                INSERT INTO demands (company_id, material_name, category, quantity, max_price, urgency, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (company_id, material_name, category, quantity, max_price, urgency, notes),
            )
            demand_id = cur.lastrowid

        self.send_json(201, {"id": demand_id})

    def handle_create_link(self, body: dict) -> None:
        src = body.get("source_company_id")
        dst = body.get("target_company_id")
        relation = (body.get("relation_type") or "socio").strip()

        if not src or not dst or src == dst:
            return self.send_json(400, {"error": "Invalid source or target company"})

        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Please sign in"})

            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (src,)).fetchone()
            if not comp or comp["user_id"] != user["id"]:
                return self.send_json(403, {"error": "You can only link from your own company"})

            try:
                cur = conn.execute(
                    """
                    INSERT INTO company_links (source_company_id, target_company_id, relation_type)
                    VALUES (?, ?, ?)
                    """,
                    (src, dst, relation),
                )
            except sqlite3.IntegrityError:
                return self.send_json(409, {"error": "Connection already exists"})

        self.send_json(201, {"id": cur.lastrowid})

    # ------------------------------------------------------------------
    # Rutas PUT
    # ------------------------------------------------------------------
    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self.read_json()
        except json.JSONDecodeError:
            return self.send_json(400, {"error": "Invalid JSON"})

        parts = [p for p in path.split("/") if p]
        if len(parts) == 3 and parts[0] == "api" and parts[2].isdigit():
            entity_id = int(parts[2])
            if parts[1] == "companies":
                return self.handle_update_company(entity_id, body)
            if parts[1] == "products":
                return self.handle_update_product(entity_id, body)
            if parts[1] == "nodes":
                return self.handle_update_node(entity_id, body)

        self.send_json(404, {"error": "Ruta no encontrada"})

    def handle_update_company(self, company_id: int, body: dict) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (company_id,)).fetchone()
            if not comp or comp["user_id"] != user["id"]:
                return self.send_json(403, {"error": "No tienes permiso sobre esa empresa"})

            conn.execute(
                """
                UPDATE companies
                SET name = ?, sector = ?, description = ?, contact_info = ?
                WHERE id = ?
                """,
                (
                    (body.get("name") or "").strip(),
                    (body.get("sector") or "General").strip(),
                    (body.get("description") or "").strip(),
                    (body.get("contact_info") or "").strip(),
                    company_id,
                ),
            )
            if "color" in body:
                conn.execute(
                    "UPDATE company_nodes SET color = ? WHERE company_id = ?",
                    (body["color"], company_id),
                )
        self.send_json(200, {"ok": True})

    def handle_update_product(self, product_id: int, body: dict) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            row = conn.execute(
                """
                SELECT c.user_id
                FROM products p
                JOIN companies c ON c.id = p.company_id
                WHERE p.id = ?
                """,
                (product_id,),
            ).fetchone()
            if not row or row["user_id"] != user["id"]:
                return self.send_json(403, {"error": "No tienes permiso sobre este producto"})

            category = (body.get("category") or "General").strip()
            price_note = (body.get("price_note") or "").strip()
            price_err = validate_price_for_category(price_note, category)
            if price_err:
                return self.send_json(400, {"error": price_err})

            conn.execute(
                """
                UPDATE products
                SET name = ?, type = ?, category = ?, availability = ?, price_note = ?, description = ?
                WHERE id = ?
                """,
                (
                    (body.get("name") or "").strip(),
                    body.get("type", "producto"),
                    category,
                    body.get("availability", "disponible"),
                    price_note,
                    (body.get("description") or "").strip(),
                    product_id,
                ),
            )
        self.send_json(200, {"ok": True})

    def handle_update_node(self, company_id: int, body: dict) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (company_id,)).fetchone()
            if not comp or comp["user_id"] != user["id"]:
                return self.send_json(403, {"error": "Solo puedes mover el nodo de tu empresa"})

            pos_x = float(body.get("pos_x", 0))
            pos_y = float(body.get("pos_y", 0))
            conn.execute(
                "UPDATE company_nodes SET pos_x = ?, pos_y = ? WHERE company_id = ?",
                (pos_x, pos_y, company_id),
            )
        self.send_json(200, {"ok": True})

    # ------------------------------------------------------------------
    # Rutas DELETE
    # ------------------------------------------------------------------
    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        parts = [p for p in path.split("/") if p]
        if len(parts) == 3 and parts[0] == "api" and parts[2].isdigit():
            entity_id = int(parts[2])
            if parts[1] == "companies":
                return self.handle_delete_company(entity_id)
            if parts[1] == "products":
                return self.handle_delete_product(entity_id)
            if parts[1] == "demands":
                return self.handle_delete_demand(entity_id)
            if parts[1] == "links":
                return self.handle_delete_link(entity_id)

        self.send_json(404, {"error": "Ruta no encontrada"})

    def handle_delete_company(self, company_id: int) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            comp = conn.execute("SELECT user_id FROM companies WHERE id = ?", (company_id,)).fetchone()
            if not comp or (comp["user_id"] != user["id"] and not self.is_master(user)):
                return self.send_json(403, {"error": "Permission denied"})
            conn.execute("DELETE FROM companies WHERE id = ?", (company_id,))
        self.send_json(200, {"ok": True})

    def handle_delete_product(self, product_id: int) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            row = conn.execute(
                """
                SELECT c.user_id FROM products p
                JOIN companies c ON c.id = p.company_id
                WHERE p.id = ?
                """,
                (product_id,),
            ).fetchone()
            if not row or (row["user_id"] != user["id"] and not self.is_master(user)):
                return self.send_json(403, {"error": "Permission denied"})
            conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        self.send_json(200, {"ok": True})

    def handle_delete_demand(self, demand_id: int) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Please sign in"})
            row = conn.execute(
                """
                SELECT c.user_id FROM demands d
                JOIN companies c ON c.id = d.company_id
                WHERE d.id = ?
                """,
                (demand_id,),
            ).fetchone()
            if not row or (row["user_id"] != user["id"] and not self.is_master(user)):
                return self.send_json(403, {"error": "Permission denied"})
            conn.execute("DELETE FROM demands WHERE id = ?", (demand_id,))
        self.send_json(200, {"ok": True})

    def handle_delete_link(self, link_id: int) -> None:
        with get_connection() as conn:
            user = self.get_current_user(conn)
            if not user:
                return self.send_json(401, {"error": "Debes iniciar sesión"})
            row = conn.execute(
                """
                SELECT c.user_id FROM company_links l
                JOIN companies c ON c.id = l.source_company_id
                WHERE l.id = ?
                """,
                (link_id,),
            ).fetchone()
            if not row or (row["user_id"] != user["id"] and not self.is_master(user)):
                return self.send_json(403, {"error": "Permission denied"})
            conn.execute("DELETE FROM company_links WHERE id = ?", (link_id,))
        self.send_json(200, {"ok": True})


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    print(f"Server running at http://{HOST}:{PORT}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        server.server_close()


if __name__ == "__main__":
    main()
