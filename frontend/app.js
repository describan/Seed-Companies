/**
 * Red de Empresas — Frontend interactivo
 * - Mapa de nodos en Canvas con zoom, arrastre y búsqueda instantánea.
 * - Conexión automática a la API REST (/api/*) si el servidor Python está activo,
 *   o modo demo local en localStorage si se abre sin servidor.
 */

const AVAILABILITY_LABEL = {
  disponible: "Available",
  bajo_pedido: "On request",
  potencial: "Can provide",
};

// ============================================================================
// ESTADO GLOBAL
// ============================================================================
const state = {
  companies: [],
  links: [],
  user: null,
  token: localStorage.getItem("auth_token") || null,
  demoMode: false,

  // Búsqueda y filtros
  query: "",
  filter: "all", // all | producto | servicio | disponible | potencial
  selectedCompanyId: null,
  editingCompanyId: null, // null = creando nueva

  // Cámara del mapa (mundo -> pantalla)
  camX: 0,
  camY: 0,
  zoom: 1,
  draggingMap: false,
  draggingNodeId: null,
  dragMoved: false,
  lastMouseX: 0,
  lastMouseY: 0,
};

// ============================================================================
// CLIENTE API (con fallback transparente a modo demo local)
// ============================================================================
const DEMO_STORAGE_KEY = "seed_company_demo_db_v2";

function getInitialDemoDB() {
  return {
    users: [],
    companies: [],
    links: [],
    nextId: 1,
  };
}

function loadDemoDB() {
  const raw = localStorage.getItem(DEMO_STORAGE_KEY);
  if (raw) return JSON.parse(raw);
  const initial = getInitialDemoDB();
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

function saveDemoDB(db) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
}

async function apiRequest(path, options = {}) {
  if (state.demoMode) {
    return handleDemoRequest(path, options);
  }
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function handleDemoRequest(path, options = {}) {
  const db = loadDemoDB();
  const method = (options.method || "GET").toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};

  if (path === "/api/map" && method === "GET") {
    return { companies: db.companies, links: db.links };
  }
  if (path === "/api/auth/login" && method === "POST") {
    const u = db.users.find((x) => x.username === body.username?.trim().toLowerCase() && x.password === body.password);
    if (!u) throw new Error("Invalid username or password");
    return { token: `demo-${u.id}`, user: { id: u.id, username: u.username, display_name: u.display_name } };
  }
  if (path === "/api/auth/register" && method === "POST") {
    const uname = body.username?.trim().toLowerCase();
    if (!uname || db.users.some((x) => x.username === uname)) throw new Error("Username already exists or is invalid");
    const u = { id: ++db.nextId, username: uname, password: body.password, display_name: body.display_name || uname };
    db.users.push(u);
    saveDemoDB(db);
    return { token: `demo-${u.id}`, user: { id: u.id, username: u.username, display_name: u.display_name } };
  }
  if (path === "/api/auth/me" && method === "GET") {
    const uid = Number((state.token || "").replace("demo-", ""));
    const u = db.users.find((x) => x.id === uid);
    if (!u) throw new Error("Not authenticated");
    return { user: { id: u.id, username: u.username, display_name: u.display_name } };
  }
  if (path === "/api/companies" && method === "POST") {
    const newComp = {
      id: ++db.nextId,
      user_id: state.user.id,
      name: body.name,
      sector: body.sector || "General",
      description: body.description || "",
      contact_info: body.contact_info || "",
      owner_username: state.user.username,
      owner_name: state.user.display_name,
      node: { pos_x: body.pos_x || 0, pos_y: body.pos_y || 0, color: body.color || "#3b82f6", radius: 34 },
      products: [],
    };
    db.companies.push(newComp);
    saveDemoDB(db);
    return { id: newComp.id };
  }
  if (path.startsWith("/api/companies/") && method === "PUT") {
    const cid = Number(path.split("/").pop());
    const comp = db.companies.find((c) => c.id === cid);
    if (comp) {
      comp.name = body.name;
      comp.sector = body.sector;
      comp.description = body.description;
      comp.contact_info = body.contact_info;
      if (body.color) comp.node.color = body.color;
      saveDemoDB(db);
    }
    return { ok: true };
  }
  if (path.startsWith("/api/companies/") && method === "DELETE") {
    const cid = Number(path.split("/").pop());
    db.companies = db.companies.filter((c) => c.id !== cid);
    db.links = db.links.filter((l) => l.source_company_id !== cid && l.target_company_id !== cid);
    saveDemoDB(db);
    return { ok: true };
  }
  if (path === "/api/products" && method === "POST") {
    const comp = db.companies.find((c) => c.id === Number(body.company_id));
    const prod = { id: ++db.nextId, ...body };
    comp?.products.push(prod);
    saveDemoDB(db);
    return { id: prod.id };
  }
  if (path.startsWith("/api/products/") && method === "DELETE") {
    const pid = Number(path.split("/").pop());
    db.companies.forEach((c) => {
      c.products = c.products.filter((p) => p.id !== pid);
    });
    saveDemoDB(db);
    return { ok: true };
  }
  if (path.startsWith("/api/nodes/") && method === "PUT") {
    const cid = Number(path.split("/").pop());
    const comp = db.companies.find((c) => c.id === cid);
    if (comp) {
      comp.node.pos_x = body.pos_x;
      comp.node.pos_y = body.pos_y;
      saveDemoDB(db);
    }
    return { ok: true };
  }
  if (path === "/api/links" && method === "POST") {
    const link = { id: ++db.nextId, ...body };
    db.links.push(link);
    saveDemoDB(db);
    return { id: link.id };
  }
  if (path.startsWith("/api/links/") && method === "DELETE") {
    const lid = Number(path.split("/").pop());
    db.links = db.links.filter((l) => l.id !== lid);
    saveDemoDB(db);
    return { ok: true };
  }
  return { ok: true };
}

// ============================================================================
// LÓGICA DE BÚSQUEDA Y FILTRADO
// ============================================================================
function getMatchingProducts(company) {
  const q = state.query.trim().toLowerCase();
  const f = state.filter;

  return company.products.filter((p) => {
    if (f === "producto" && p.type !== "producto") return false;
    if (f === "servicio" && p.type !== "servicio") return false;
    if (f === "disponible" && p.availability !== "disponible") return false;
    if (f === "potencial" && p.availability !== "potencial") return false;

    if (!q) return true;
    const text = `${p.name} ${p.category} ${p.description} ${company.name} ${company.sector}`.toLowerCase();
    return text.includes(q);
  });
}

function isCompanyMatched(company) {
  const q = state.query.trim().toLowerCase();
  const matchedProds = getMatchingProducts(company);
  if (state.filter === "all" && !q) return true;
  if (matchedProds.length > 0) return true;
  if (q && state.filter === "all") {
    return `${company.name} ${company.sector} ${company.owner_name}`.toLowerCase().includes(q);
  }
  return false;
}

// ============================================================================
// RENDERIZADO DEL MAPA DE NODOS (CANVAS)
// ============================================================================
const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMap();
}

function worldToScreen(wx, wy) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (wx - state.camX) * state.zoom + rect.width / 2,
    y: (wy - state.camY) * state.zoom + rect.height / 2,
  };
}

function screenToWorld(sx, sy) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (sx - rect.width / 2) / state.zoom + state.camX,
    y: (sy - rect.height / 2) / state.zoom + state.camY,
  };
}

function drawMap() {
  const rect = canvas.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  ctx.clearRect(0, 0, w, h);

  // 1. Cuadrícula de fondo suave
  drawGrid(w, h);

  const hasFilterOrSearch = state.query.trim() !== "" || state.filter !== "all";
  const byId = new Map(state.companies.map((c) => [c.id, c]));

  // 2. Dibujar conexiones entre empresas
  for (const link of state.links) {
    const src = byId.get(link.source_company_id);
    const dst = byId.get(link.target_company_id);
    if (!src || !dst) continue;

    const p1 = worldToScreen(src.node.pos_x, src.node.pos_y);
    const p2 = worldToScreen(dst.node.pos_x, dst.node.pos_y);

    const active = !hasFilterOrSearch || (isCompanyMatched(src) && isCompanyMatched(dst));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.strokeStyle = active ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.1)";
    ctx.lineWidth = active ? 2 : 1;
    ctx.setLineDash([6, 4]);
    ctx.stroke();

    // Etiqueta de relación en el centro
    if (active && state.zoom > 0.6) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
      ctx.textAlign = "center";
      ctx.fillText(link.relation_type, mx, my - 5);
    }
    ctx.restore();
  }

  // 3. Dibujar nodos de empresas
  let matchCount = 0;
  for (const comp of state.companies) {
    const matched = isCompanyMatched(comp);
    if (matched) matchCount++;

    const pos = worldToScreen(comp.node.pos_x, comp.node.pos_y);
    const r = (comp.node.radius || 34) * state.zoom;
    const isSelected = comp.id === state.selectedCompanyId;
    const isMine = state.user && comp.user_id === state.user.id;
    const alpha = hasFilterOrSearch && !matched ? 0.22 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Halo de coincidencia o selección
    if ((hasFilterOrSearch && matched) || isSelected) {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 8, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "rgba(59, 130, 246, 0.3)" : "rgba(16, 185, 129, 0.22)";
      ctx.fill();
    }

    // Círculo principal del nodo
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = comp.node.color || "#3b82f6";
    ctx.fill();
    ctx.lineWidth = isSelected ? 3 : isMine ? 2.5 : 1.5;
    ctx.strokeStyle = isSelected ? "#ffffff" : isMine ? "#fde047" : "rgba(255,255,255,0.35)";
    ctx.stroke();

    // Iniciales dentro del nodo
    const initials = comp.name
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("");
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.max(11, Math.round(14 * state.zoom))}px Segoe UI, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, pos.x, pos.y);

    // Badge con nº de productos
    const badgeR = Math.max(9, 11 * state.zoom);
    const bx = pos.x + r * 0.72;
    const by = pos.y - r * 0.72;
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = `bold ${Math.max(9, Math.round(10 * state.zoom))}px Segoe UI, sans-serif`;
    ctx.fillText(String(comp.products.length), bx, by + 0.5);

    // Nombre de la empresa debajo
    ctx.fillStyle = "#f1f5f9";
    ctx.font = `600 ${Math.max(11, Math.round(13 * state.zoom))}px Segoe UI, sans-serif`;
    ctx.fillText(comp.name, pos.x, pos.y + r + 15);

    // Etiqueta rápida del producto encontrado al buscar
    if (hasFilterOrSearch && matched) {
      const mProds = getMatchingProducts(comp).slice(0, 2);
      mProds.forEach((mp, idx) => {
        const label = `${mp.name} · ${AVAILABILITY_LABEL[mp.availability]}`;
        const py = pos.y + r + 33 + idx * 18;
        const padX = 8;
        ctx.font = "11px Segoe UI, sans-serif";
        const tw = ctx.measureText(label).width;
        ctx.fillStyle =
          mp.availability === "disponible"
            ? "rgba(16, 185, 129, 0.22)"
            : mp.availability === "potencial"
            ? "rgba(245, 158, 11, 0.22)"
            : "rgba(59, 130, 246, 0.22)";
        roundRect(ctx, pos.x - tw / 2 - padX, py - 8, tw + padX * 2, 16, 8);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(label, pos.x, py);
      });
    }

    ctx.restore();
  }

  // Actualizar estadísticas
  document.getElementById("statCompanies").textContent = state.companies.length;
  document.getElementById("statProducts").textContent = state.companies.reduce((acc, c) => acc + c.products.length, 0);
  document.getElementById("statMatches").textContent = matchCount;

  // Guide message when database is empty
  if (state.companies.length === 0) {
    ctx.save();
    ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
    ctx.font = "600 16px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("The database is currently empty.", w / 2, h / 2 - 12);
    ctx.font = "13px Segoe UI, sans-serif";
    ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
    ctx.fillText("Click «Sign In / My Company» in the top-right corner to create your account and first company.", w / 2, h / 2 + 14);
    ctx.restore();
  }
}

function drawGrid(w, h) {
  const step = 60 * state.zoom;
  if (step < 15) return;
  const offsetX = ((-state.camX * state.zoom + w / 2) % step + step) % step;
  const offsetY = ((-state.camY * state.zoom + h / 2) % step + step) % step;

  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offsetX; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = offsetY; y < h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  ctx.restore();
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function findNodeAtScreen(sx, sy) {
  for (let i = state.companies.length - 1; i >= 0; i--) {
    const c = state.companies[i];
    const p = worldToScreen(c.node.pos_x, c.node.pos_y);
    const r = (c.node.radius || 34) * state.zoom;
    const dist = Math.hypot(sx - p.x, sy - p.y);
    if (dist <= r + 4) return c;
  }
  return null;
}

// ============================================================================
// INTERACCIÓN CON EL MAPA (PAN, ZOOM, CLIC, ARRASTRE DE NODO PROPIO)
// ============================================================================
canvas.addEventListener("mousedown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  state.lastMouseX = sx;
  state.lastMouseY = sy;
  state.dragMoved = false;

  const hit = findNodeAtScreen(sx, sy);
  if (hit && state.user && hit.user_id === state.user.id) {
    state.draggingNodeId = hit.id;
  } else {
    state.draggingMap = true;
  }
});

window.addEventListener("mousemove", (e) => {
  if (!state.draggingMap && !state.draggingNodeId) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const dx = sx - state.lastMouseX;
  const dy = sy - state.lastMouseY;
  if (Math.hypot(dx, dy) > 2) state.dragMoved = true;

  if (state.draggingNodeId) {
    const comp = state.companies.find((c) => c.id === state.draggingNodeId);
    if (comp) {
      comp.node.pos_x += dx / state.zoom;
      comp.node.pos_y += dy / state.zoom;
      drawMap();
    }
  } else if (state.draggingMap) {
    state.camX -= dx / state.zoom;
    state.camY -= dy / state.zoom;
    drawMap();
  }

  state.lastMouseX = sx;
  state.lastMouseY = sy;
});

window.addEventListener("mouseup", async (e) => {
  if (state.draggingNodeId && state.dragMoved) {
    const comp = state.companies.find((c) => c.id === state.draggingNodeId);
    if (comp) {
      await apiRequest(`/api/nodes/${comp.id}`, {
        method: "PUT",
        body: JSON.stringify({ pos_x: Math.round(comp.node.pos_x), pos_y: Math.round(comp.node.pos_y) }),
      }).catch(console.error);
    }
  }

  if (!state.dragMoved && (state.draggingMap || state.draggingNodeId)) {
    const rect = canvas.getBoundingClientRect();
    const hit = findNodeAtScreen(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      openCompanyDrawer(hit.id);
    }
  }

  state.draggingMap = false;
  state.draggingNodeId = null;
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    state.zoom = Math.min(2.5, Math.max(0.35, state.zoom * factor));
    drawMap();
  },
  { passive: false }
);

document.getElementById("btnZoomIn").onclick = () => {
  state.zoom = Math.min(2.5, state.zoom * 1.18);
  drawMap();
};
document.getElementById("btnZoomOut").onclick = () => {
  state.zoom = Math.max(0.35, state.zoom * 0.85);
  drawMap();
};
document.getElementById("btnCenter").onclick = () => {
  state.camX = 0;
  state.camY = 0;
  state.zoom = 1;
  drawMap();
};

// ============================================================================
// VISTA DIRECTORIO Y FICHA LATERAL
// ============================================================================
function renderDirectory() {
  const grid = document.getElementById("directoryGrid");
  const list = state.companies.filter(isCompanyMatched);

  if (list.length === 0) {
    grid.innerHTML = `<p style="color: var(--muted)">No companies found matching your criteria.</p>`;
    return;
  }

  grid.innerHTML = list
    .map((c) => {
      const prods = getMatchingProducts(c);
      const tags = (prods.length ? prods : c.products)
        .slice(0, 6)
        .map((p) => `<span class="badge ${p.availability}">${escapeHtml(p.name)}</span>`)
        .join("");
      return `
        <div class="dir-card" onclick="openCompanyDrawer(${c.id})">
          <div class="dir-card-head">
            <span class="company-dot" style="background:${c.node.color}"></span>
            <div>
              <strong>${escapeHtml(c.name)}</strong>
              <div class="sector-tag">${escapeHtml(c.sector)} · 👤 ${escapeHtml(c.owner_name)}</div>
            </div>
          </div>
          <p class="dir-card-desc">${escapeHtml(c.description || "No description")}</p>
          <div class="dir-tags">${tags || '<span class="sector-tag">No products yet</span>'}</div>
        </div>
      `;
    })
    .join("");
}

window.openCompanyDrawer = function (companyId) {
  const comp = state.companies.find((c) => c.id === companyId);
  if (!comp) return;
  state.selectedCompanyId = companyId;
  drawMap();

  document.getElementById("drawerColorDot").style.background = comp.node.color;
  document.getElementById("drawerName").textContent = comp.name;
  document.getElementById("drawerSector").textContent = comp.sector;
  document.getElementById("drawerOwner").textContent = comp.owner_name;
  document.getElementById("drawerContact").textContent = comp.contact_info || "Not specified";
  document.getElementById("drawerDesc").textContent = comp.description || "No description available.";

  const q = state.query.trim().toLowerCase();
  const prodEl = document.getElementById("drawerProducts");
  if (comp.products.length === 0) {
    prodEl.innerHTML = `<p style="color:var(--muted);font-size:13px">This company has not listed any products or services yet.</p>`;
  } else {
    prodEl.innerHTML = comp.products
      .map((p) => {
        const isHit = q && `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q);
        return `
          <div class="product-item ${isHit ? "matched" : ""}">
            <div class="product-top">
              <span class="product-name">${p.type === "servicio" ? "🛠️" : "📦"} ${escapeHtml(p.name)}</span>
              <span class="badge ${p.availability}">${AVAILABILITY_LABEL[p.availability]}</span>
            </div>
            <div class="product-meta">
              ${escapeHtml(p.category)} ${p.price_note ? "· 💰 " + escapeHtml(p.price_note) : ""}
              ${p.description ? "<br>" + escapeHtml(p.description) : ""}
            </div>
          </div>
        `;
      })
      .join("");
  }

  const linksEl = document.getElementById("drawerLinks");
  const related = state.links.filter((l) => l.source_company_id === comp.id || l.target_company_id === comp.id);
  if (related.length === 0) {
    linksEl.innerHTML = `<p style="color:var(--muted);font-size:13px">No connections registered.</p>`;
  } else {
    linksEl.innerHTML = related
      .map((l) => {
        const otherId = l.source_company_id === comp.id ? l.target_company_id : l.source_company_id;
        const other = state.companies.find((c) => c.id === otherId);
        if (!other) return "";
        return `
          <div class="link-chip" onclick="openCompanyDrawer(${other.id})">
            <span>🏢 ${escapeHtml(other.name)}</span>
            <span style="color:var(--muted)">${escapeHtml(l.relation_type)}</span>
          </div>
        `;
      })
      .join("");
  }

  document.getElementById("detailDrawer").classList.remove("hidden");
};

document.getElementById("closeDrawerBtn").onclick = () => {
  state.selectedCompanyId = null;
  document.getElementById("detailDrawer").classList.add("hidden");
  drawMap();
};

// ============================================================================
// PORTAL DE USUARIO (LOGIN, REGISTRO, GESTIÓN DE EMPRESA Y PRODUCTOS)
// ============================================================================
let authMode = "login";
const portalModal = document.getElementById("portalModal");

document.getElementById("btnPortal").onclick = () => {
  portalModal.classList.remove("hidden");
  renderPortal();
};
document.getElementById("closeModalBtn").onclick = () => portalModal.classList.add("hidden");

document.getElementById("tabLogin").onclick = () => switchAuthTab("login");
document.getElementById("tabRegister").onclick = () => switchAuthTab("register");

function switchAuthTab(mode) {
  authMode = mode;
  document.getElementById("tabLogin").classList.toggle("active", mode === "login");
  document.getElementById("tabRegister").classList.toggle("active", mode === "register");
  document.getElementById("displayNameField").classList.toggle("hidden", mode === "login");
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Sign In" : "Create Account";
  document.getElementById("authError").classList.add("hidden");
}

document.getElementById("authForm").onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("authError");
  errEl.classList.add("hidden");

  const payload = {
    username: document.getElementById("authUsername").value,
    password: document.getElementById("authPassword").value,
    display_name: document.getElementById("authDisplayName").value,
  };

  try {
    const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
    const res = await apiRequest(endpoint, { method: "POST", body: JSON.stringify(payload) });
    state.token = res.token;
    state.user = res.user;
    localStorage.setItem("auth_token", res.token);
    updatePortalButton();
    renderPortal();
    drawMap();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
};

document.getElementById("btnLogout").onclick = async () => {
  await apiRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
  state.token = null;
  state.user = null;
  localStorage.removeItem("auth_token");
  updatePortalButton();
  renderPortal();
  drawMap();
};

function updatePortalButton() {
  document.getElementById("portalBtnText").textContent = state.user ? state.user.display_name : "Sign In / My Company";
}

function renderPortal() {
  const authSec = document.getElementById("authSection");
  const dashSec = document.getElementById("dashboardSection");

  if (!state.user) {
    authSec.classList.remove("hidden");
    dashSec.classList.add("hidden");
    document.getElementById("modalTitle").textContent = "Player Portal";
    return;
  }

  authSec.classList.add("hidden");
  dashSec.classList.remove("hidden");
  document.getElementById("modalTitle").textContent = "My Company & Catalog";
  document.getElementById("loggedUserName").textContent = state.user.display_name;

  const myCompanies = state.companies.filter((c) => c.user_id === state.user.id);
  const select = document.getElementById("myCompanySelect");
  select.innerHTML = myCompanies.length
    ? myCompanies.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("")
    : `<option value="">-- Create your first company --</option>`;

  if (myCompanies.length > 0 && !myCompanies.some((c) => c.id === state.editingCompanyId)) {
    state.editingCompanyId = myCompanies[0].id;
  } else if (myCompanies.length === 0) {
    state.editingCompanyId = null;
  }

  if (state.editingCompanyId) select.value = String(state.editingCompanyId);
  loadCompanyIntoForm(state.editingCompanyId);
}

document.getElementById("myCompanySelect").onchange = (e) => {
  state.editingCompanyId = e.target.value ? Number(e.target.value) : null;
  loadCompanyIntoForm(state.editingCompanyId);
};

document.getElementById("btnNewCompany").onclick = () => {
  state.editingCompanyId = null;
  loadCompanyIntoForm(null);
};

function loadCompanyIntoForm(companyId) {
  const comp = state.companies.find((c) => c.id === companyId);
  const prodMgr = document.getElementById("productsManager");
  const linkMgr = document.getElementById("linksManager");
  const delBtn = document.getElementById("btnDeleteCompany");

  if (!comp) {
    document.getElementById("compName").value = "";
    document.getElementById("compSector").value = "";
    document.getElementById("compContact").value = "";
    document.getElementById("compColor").value = "#3b82f6";
    document.getElementById("compDesc").value = "";
    prodMgr.classList.add("hidden");
    linkMgr.classList.add("hidden");
    delBtn.classList.add("hidden");
    return;
  }

  document.getElementById("compName").value = comp.name;
  document.getElementById("compSector").value = comp.sector;
  document.getElementById("compContact").value = comp.contact_info;
  document.getElementById("compColor").value = comp.node.color;
  document.getElementById("compDesc").value = comp.description;
  prodMgr.classList.remove("hidden");
  linkMgr.classList.remove("hidden");
  delBtn.classList.remove("hidden");

  // Lista de productos propios
  const listEl = document.getElementById("myProductsList");
  listEl.innerHTML = comp.products.length
    ? comp.products
        .map(
          (p) => `
      <div class="my-item-row">
        <span>
          <strong>${escapeHtml(p.name)}</strong>
          <span class="badge ${p.availability}">${AVAILABILITY_LABEL[p.availability]}</span>
          <small style="color:var(--muted)">(${p.type === "servicio" ? "Service" : "Product"} · ${escapeHtml(p.category)} · ${escapeHtml(p.price_note || "no price")})</small>
        </span>
        <button class="danger-btn small" onclick="deleteProduct(${p.id})">Delete</button>
      </div>`
        )
        .join("")
    : `<p style="color:var(--muted);font-size:12px">No products added yet.</p>`;

  // Selector de empresas para conectar
  const others = state.companies.filter((c) => c.id !== comp.id);
  document.getElementById("linkTargetSelect").innerHTML = others
    .map((o) => `<option value="${o.id}">${escapeHtml(o.name)}</option>`)
    .join("");

  const myLinks = state.links.filter((l) => l.source_company_id === comp.id);
  document.getElementById("myLinksList").innerHTML = myLinks
    .map((l) => {
      const target = state.companies.find((c) => c.id === l.target_company_id);
      return `
        <div class="my-item-row">
          <span>🔗 ${escapeHtml(target?.name || "Company")} (${escapeHtml(l.relation_type)})</span>
          <button class="danger-btn small" onclick="deleteLink(${l.id})">Remove</button>
        </div>`;
    })
    .join("");
}

document.getElementById("companyForm").onsubmit = async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById("compName").value,
    sector: document.getElementById("compSector").value || "General",
    contact_info: document.getElementById("compContact").value,
    color: document.getElementById("compColor").value,
    description: document.getElementById("compDesc").value,
    pos_x: Math.round((Math.random() - 0.5) * 320),
    pos_y: Math.round((Math.random() - 0.5) * 240),
  };

  try {
    if (state.editingCompanyId) {
      await apiRequest(`/api/companies/${state.editingCompanyId}`, { method: "PUT", body: JSON.stringify(payload) });
    } else {
      const res = await apiRequest("/api/companies", { method: "POST", body: JSON.stringify(payload) });
      state.editingCompanyId = res.id;
    }
    await loadMapData();
    renderPortal();
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("btnDeleteCompany").onclick = async () => {
  if (!state.editingCompanyId || !confirm("Are you sure you want to delete this company and its products?")) return;
  await apiRequest(`/api/companies/${state.editingCompanyId}`, { method: "DELETE" });
  state.editingCompanyId = null;
  await loadMapData();
  renderPortal();
};

document.getElementById("productForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!state.editingCompanyId) return;
  const payload = {
    company_id: state.editingCompanyId,
    name: document.getElementById("prodName").value,
    type: document.getElementById("prodType").value,
    category: document.getElementById("prodCategory").value || "General",
    availability: document.getElementById("prodAvail").value,
    price_note: document.getElementById("prodPrice").value,
    description: document.getElementById("prodDesc").value,
  };
  await apiRequest("/api/products", { method: "POST", body: JSON.stringify(payload) });
  e.target.reset();
  await loadMapData();
  renderPortal();
};

window.deleteProduct = async (id) => {
  await apiRequest(`/api/products/${id}`, { method: "DELETE" });
  await loadMapData();
  renderPortal();
};

document.getElementById("linkForm").onsubmit = async (e) => {
  e.preventDefault();
  const targetId = Number(document.getElementById("linkTargetSelect").value);
  if (!state.editingCompanyId || !targetId) return;
  try {
    await apiRequest("/api/links", {
      method: "POST",
      body: JSON.stringify({
        source_company_id: state.editingCompanyId,
        target_company_id: targetId,
        relation_type: document.getElementById("linkRelation").value || "socio",
      }),
    });
    await loadMapData();
    renderPortal();
  } catch (err) {
    alert(err.message);
  }
};

window.deleteLink = async (id) => {
  await apiRequest(`/api/links/${id}`, { method: "DELETE" });
  await loadMapData();
  renderPortal();
};

// ============================================================================
// CONTROLES DE BÚSQUEDA Y VISTAS
// ============================================================================
const searchInput = document.getElementById("searchInput");
const clearBtn = document.getElementById("clearSearchBtn");

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  clearBtn.classList.toggle("hidden", !state.query);
  drawMap();
  renderDirectory();
});

clearBtn.onclick = () => {
  searchInput.value = "";
  state.query = "";
  clearBtn.classList.add("hidden");
  drawMap();
  renderDirectory();
};

document.querySelectorAll(".pill").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.filter = btn.dataset.filter;
    drawMap();
    renderDirectory();
  };
});

document.getElementById("btnViewMap").onclick = () => {
  document.getElementById("btnViewMap").classList.add("active");
  document.getElementById("btnViewList").classList.remove("active");
  document.getElementById("mapView").classList.remove("hidden");
  document.getElementById("listView").classList.add("hidden");
  resizeCanvas();
};

document.getElementById("btnViewList").onclick = () => {
  document.getElementById("btnViewList").classList.add("active");
  document.getElementById("btnViewMap").classList.remove("active");
  document.getElementById("listView").classList.remove("hidden");
  document.getElementById("mapView").classList.add("hidden");
  renderDirectory();
};

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ============================================================================
// ARRANQUE INICIAL
// ============================================================================
async function loadMapData() {
  const data = await apiRequest("/api/map");
  state.companies = data.companies || [];
  state.links = data.links || [];
  drawMap();
  renderDirectory();
}

async function init() {
  const badge = document.getElementById("modeBadge");
  try {
    if (window.location.protocol === "file:") {
      throw new Error("Modo archivo local");
    }
    await loadMapData();
    badge.textContent = "● SQLite database connected";
    badge.classList.add("online");
  } catch {
    state.demoMode = true;
    badge.textContent = "● Local Demo Mode (run server.py for SQLite)";
    badge.classList.add("demo");
    await loadMapData();
  }

  if (state.token) {
    try {
      const me = await apiRequest("/api/auth/me");
      state.user = me.user;
    } catch {
      state.token = null;
      localStorage.removeItem("auth_token");
    }
  }
  updatePortalButton();
  resizeCanvas();
}

window.addEventListener("resize", resizeCanvas);
init();
