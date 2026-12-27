/**
 * Company Network — Frontend
 * - Interactive Material Prices Bar Chart (SC)
 * - Offered Materials List (with Company & Category filters)
 * - Demanded Materials List
 * - Player Portal to manage Companies, Offerings, and Material Demands
 */

const AVAILABILITY_LABEL = {
  disponible: "Available",
  bajo_pedido: "On request",
  potencial: "Can provide",
};

const URGENCY_LABEL = {
  low: "Low urgency",
  normal: "Normal",
  high: "High urgency",
};

// ============================================================================
// GLOBAL STATE
// ============================================================================
const state = {
  companies: [],
  demands: [],
  user: null,
  token: localStorage.getItem("auth_token") || null,
  demoMode: false,

  // Search & filters
  query: "",
  filter: "all", // all | producto | servicio | disponible | potencial
  selectedCompanyFilter: "all",
  selectedCategoryFilter: "all",
  selectedCompanyId: null,
  editingCompanyId: null,

  // Chart bar hitboxes for hover tooltip
  chartBars: [],
};

// ============================================================================
// API CLIENT (with Local Demo Mode fallback when opened as file://)
// ============================================================================
const DEMO_STORAGE_KEY = "seed_company_demo_db_v3";

function getInitialDemoDB() {
  return {
    users: [
      { id: 1, username: "master", password: "poiuytrewq", display_name: "Master (Admin)", is_admin: true },
    ],
    companies: [],
    demands: [],
    nextId: 2,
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
    return { companies: db.companies, demands: db.demands || [] };
  }
  if (path === "/api/auth/login" && method === "POST") {
    const u = db.users.find((x) => x.username === body.username?.trim().toLowerCase() && x.password === body.password);
    if (!u) throw new Error("Invalid username or password");
    return {
      token: `demo-${u.id}`,
      user: { id: u.id, username: u.username, display_name: u.display_name, is_admin: u.username === "master" },
    };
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
    return { user: { id: u.id, username: u.username, display_name: u.display_name, is_admin: u.username === "master" } };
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
      node: { pos_x: 0, pos_y: 0, color: body.color || "#3b82f6", radius: 34 },
      products: [],
      demands: [],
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
    db.demands = (db.demands || []).filter((d) => d.company_id !== cid);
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
  if (path === "/api/demands" && method === "POST") {
    const comp = db.companies.find((c) => c.id === Number(body.company_id));
    const dem = { id: ++db.nextId, ...body, company_name: comp?.name || "Company" };
    db.demands = db.demands || [];
    db.demands.unshift(dem);
    if (comp) {
      comp.demands = comp.demands || [];
      comp.demands.unshift(dem);
    }
    saveDemoDB(db);
    return { id: dem.id };
  }
  if (path.startsWith("/api/demands/") && method === "DELETE") {
    const did = Number(path.split("/").pop());
    db.demands = (db.demands || []).filter((d) => d.id !== did);
    db.companies.forEach((c) => {
      c.demands = (c.demands || []).filter((d) => d.id !== did);
    });
    saveDemoDB(db);
    return { ok: true };
  }
  return { ok: true };
}

// ============================================================================
// FILTERING & PRICE PARSING
// ============================================================================
function parseNumericPrice(priceStr) {
  if (!priceStr) return null;
  const match = String(priceStr).replace(/,/g, ".").match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function getFilteredOfferings() {
  const q = state.query.trim().toLowerCase();
  const f = state.filter;
  const compFilter = state.selectedCompanyFilter;
  const catFilter = state.selectedCategoryFilter;

  const items = [];
  for (const c of state.companies) {
    if (compFilter !== "all" && String(c.id) !== compFilter) continue;
    for (const p of c.products) {
      if (f === "producto" && p.type !== "producto") continue;
      if (f === "servicio" && p.type !== "servicio") continue;
      if (f === "disponible" && p.availability !== "disponible") continue;
      if (f === "potencial" && p.availability !== "potencial") continue;
      if (catFilter !== "all" && p.category !== catFilter) continue;

      if (q) {
        const hay = `${p.name} ${p.category} ${p.description} ${c.name} ${c.sector}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      items.push({ ...p, company: c });
    }
  }
  return items;
}

function getFilteredDemands() {
  const q = state.query.trim().toLowerCase();
  const compFilter = state.selectedCompanyFilter;
  const catFilter = state.selectedCategoryFilter;
  const byId = new Map(state.companies.map((c) => [c.id, c]));

  return state.demands
    .filter((d) => {
      if (compFilter !== "all" && String(d.company_id) !== compFilter) return false;
      if (catFilter !== "all" && d.category !== catFilter) return false;
      if (q) {
        const hay = `${d.material_name} ${d.category} ${d.notes} ${d.company_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((d) => ({ ...d, company: byId.get(d.company_id) }));
}

function updateCompanyFilterDropdown() {
  const select = document.getElementById("filterCompanySelect");
  const current = select.value || "all";
  select.innerHTML =
    `<option value="all">All Companies</option>` +
    state.companies.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  if ([...select.options].some((o) => o.value === current)) {
    select.value = current;
  } else {
    state.selectedCompanyFilter = "all";
  }
}

// ============================================================================
// MATERIAL PRICES BAR CHART (CANVAS)
// ============================================================================
const chartCanvas = document.getElementById("priceChartCanvas");
const chartCtx = chartCanvas.getContext("2d");
const chartTooltip = document.getElementById("chartTooltip");

function drawPriceChart() {
  const rect = chartCanvas.parentElement.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = window.devicePixelRatio || 1;
  chartCanvas.width = rect.width * dpr;
  chartCanvas.height = rect.height * dpr;
  chartCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const w = rect.width;
  const h = rect.height;
  chartCtx.clearRect(0, 0, w, h);
  state.chartBars = [];

  const priced = getFilteredOfferings()
    .map((item) => ({ ...item, numericPrice: parseNumericPrice(item.price_note) }))
    .filter((item) => item.numericPrice !== null && item.numericPrice > 0)
    .slice(0, 18);

  if (priced.length === 0) {
    chartCtx.save();
    chartCtx.fillStyle = "rgba(148, 163, 184, 0.85)";
    chartCtx.font = "600 15px Segoe UI, sans-serif";
    chartCtx.textAlign = "center";
    const msg =
      state.companies.length === 0
        ? "No companies or material prices yet."
        : "No priced materials match the current filter.";
    chartCtx.fillText(msg, w / 2, h / 2 - 10);
    chartCtx.font = "12.5px Segoe UI, sans-serif";
    chartCtx.fillStyle = "rgba(148, 163, 184, 0.65)";
    chartCtx.fillText(
      "Sign in via «Sign In / My Company» to add offerings with prices in SC or SC/km.",
      w / 2,
      h / 2 + 14
    );
    chartCtx.restore();
    return;
  }

  const pad = { top: 28, right: 24, bottom: 64, left: 64 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const maxVal = Math.max(...priced.map((d) => d.numericPrice)) * 1.15;

  // Horizontal grid lines & Y axis labels (SC)
  const ticks = 4;
  chartCtx.save();
  chartCtx.font = "11px Segoe UI, sans-serif";
  chartCtx.textAlign = "right";
  chartCtx.textBaseline = "middle";
  for (let i = 0; i <= ticks; i++) {
    const val = (maxVal / ticks) * i;
    const y = pad.top + plotH - (val / maxVal) * plotH;
    chartCtx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    chartCtx.beginPath();
    chartCtx.moveTo(pad.left, y);
    chartCtx.lineTo(w - pad.right, y);
    chartCtx.stroke();

    chartCtx.fillStyle = "#94a3b8";
    chartCtx.fillText(`${Math.round(val)} SC`, pad.left - 8, y);
  }
  chartCtx.restore();

  // Bars
  const slotW = plotW / priced.length;
  const barW = Math.min(54, Math.max(18, slotW * 0.62));

  priced.forEach((item, idx) => {
    const barH = (item.numericPrice / maxVal) * plotH;
    const x = pad.left + idx * slotW + (slotW - barW) / 2;
    const y = pad.top + plotH - barH;

    chartCtx.save();
    chartCtx.fillStyle = item.company.node?.color || "#3b82f6";
    chartCtx.beginPath();
    chartCtx.roundRect(x, y, barW, barH, [6, 6, 0, 0]);
    chartCtx.fill();

    // Price label above bar
    chartCtx.fillStyle = "#f1f5f9";
    chartCtx.font = "bold 11px Segoe UI, sans-serif";
    chartCtx.textAlign = "center";
    chartCtx.fillText(`${item.numericPrice} SC`, x + barW / 2, y - 8);

    // Material name below X axis
    chartCtx.fillStyle = "#cbd5e1";
    chartCtx.font = "11px Segoe UI, sans-serif";
    const shortName = item.name.length > 13 ? item.name.slice(0, 12) + "…" : item.name;
    chartCtx.fillText(shortName, x + barW / 2, pad.top + plotH + 16);

    // Company name below material
    chartCtx.fillStyle = "#64748b";
    chartCtx.font = "10px Segoe UI, sans-serif";
    const shortComp = item.company.name.length > 13 ? item.company.name.slice(0, 12) + "…" : item.company.name;
    chartCtx.fillText(shortComp, x + barW / 2, pad.top + plotH + 32);
    chartCtx.restore();

    state.chartBars.push({ x, y, w: barW, h: barH, item });
  });
}

chartCanvas.addEventListener("mousemove", (e) => {
  const rect = chartCanvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const hit = state.chartBars.find((b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);

  if (!hit) {
    chartTooltip.classList.add("hidden");
    chartCanvas.style.cursor = "default";
    return;
  }

  const it = hit.item;
  chartCanvas.style.cursor = "pointer";
  chartTooltip.innerHTML = `
    <strong>${escapeHtml(it.name)}</strong><br/>
    🏢 ${escapeHtml(it.company.name)} · ${escapeHtml(it.category)}<br/>
    💰 ${escapeHtml(it.price_note)} · ${AVAILABILITY_LABEL[it.availability]}
  `;
  chartTooltip.style.left = `${Math.min(rect.width - 210, mx + 12)}px`;
  chartTooltip.style.top = `${Math.max(8, my - 46)}px`;
  chartTooltip.classList.remove("hidden");
});

chartCanvas.addEventListener("mouseleave", () => chartTooltip.classList.add("hidden"));
chartCanvas.addEventListener("click", (e) => {
  const rect = chartCanvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const hit = state.chartBars.find((b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
  if (hit) openCompanyDrawer(hit.item.company.id);
});

// ============================================================================
// RENDER MARKET LISTS, KPIs & DIRECTORY
// ============================================================================
function renderMarket() {
  const offerings = getFilteredOfferings();
  const demands = getFilteredDemands();

  // KPIs
  document.getElementById("statCompanies").textContent = state.companies.length;
  document.getElementById("statProducts").textContent = state.companies.reduce((a, c) => a + c.products.length, 0);
  document.getElementById("statDemands").textContent = state.demands.length;

  const numericPrices = offerings.map((o) => parseNumericPrice(o.price_note)).filter((n) => n !== null && n > 0);
  document.getElementById("statAvgPrice").textContent = numericPrices.length
    ? `${Math.round(numericPrices.reduce((a, b) => a + b, 0) / numericPrices.length)} SC`
    : "—";

  // Offered list
  const isAdmin = Boolean(state.user && (state.user.is_admin || state.user.username === "master"));
  document.getElementById("offeredCountBadge").textContent = offerings.length;
  const offeredEl = document.getElementById("offeredList");
  if (offerings.length === 0) {
    offeredEl.innerHTML = `<p style="color:var(--muted);font-size:13px">No offered materials match your filters.</p>`;
  } else {
    offeredEl.innerHTML = offerings
      .map(
        (p) => `
      <div class="market-row">
        <div class="market-row-main">
          <div class="market-row-title">
            <span>${p.type === "servicio" ? "🛠️" : "📦"} ${escapeHtml(p.name)}</span>
            <span class="badge ${p.availability}">${AVAILABILITY_LABEL[p.availability]}</span>
          </div>
          <div class="market-row-meta">
            ${escapeHtml(p.category)}${p.description ? " · " + escapeHtml(p.description) : ""}
          </div>
        </div>
        <div class="market-row-right">
          ${p.price_note ? `<span class="price-tag">${escapeHtml(p.price_note)}</span>` : ""}
          <button class="company-pill" onclick="openCompanyDrawer(${p.company.id})">
            <span class="dot" style="background:${p.company.node?.color || "#3b82f6"}"></span>
            ${escapeHtml(p.company.name)}
          </button>
          ${isAdmin ? `<button class="danger-btn small" onclick="adminDeleteProduct(${p.id}, '${escapeHtml(p.name).replace(/'/g, "\\'")}')">Delete</button>` : ""}
        </div>
      </div>`
      )
      .join("");
  }

  // Demanded list
  document.getElementById("demandedCountBadge").textContent = demands.length;
  const demandedEl = document.getElementById("demandedList");
  if (demands.length === 0) {
    demandedEl.innerHTML = `<p style="color:var(--muted);font-size:13px">No material demands posted yet.</p>`;
  } else {
    demandedEl.innerHTML = demands
      .map(
        (d) => `
      <div class="market-row">
        <div class="market-row-main">
          <div class="market-row-title">
            <span>📢 ${escapeHtml(d.material_name)}</span>
            <span class="badge urgency-${d.urgency}">${URGENCY_LABEL[d.urgency] || d.urgency}</span>
          </div>
          <div class="market-row-meta">
            ${escapeHtml(d.category)}
            ${d.quantity ? " · Qty: " + escapeHtml(d.quantity) : ""}
            ${d.notes ? " · " + escapeHtml(d.notes) : ""}
          </div>
        </div>
        <div class="market-row-right">
          ${d.max_price ? `<span class="price-tag">Max ${escapeHtml(d.max_price)}</span>` : ""}
          <button class="company-pill" onclick="openCompanyDrawer(${d.company_id})">
            <span class="dot" style="background:${d.company?.node?.color || "#f59e0b"}"></span>
            ${escapeHtml(d.company_name || d.company?.name || "Company")}
          </button>
          ${isAdmin ? `<button class="danger-btn small" onclick="adminDeleteDemand(${d.id}, '${escapeHtml(d.material_name).replace(/'/g, "\\'")}')">Delete</button>` : ""}
        </div>
      </div>`
      )
      .join("");
  }

  drawPriceChart();
}

function renderDirectory() {
  const grid = document.getElementById("directoryGrid");
  const q = state.query.trim().toLowerCase();
  const list = state.companies.filter((c) => {
    if (!q) return true;
    const prodText = c.products.map((p) => `${p.name} ${p.category}`).join(" ");
    const demText = (c.demands || []).map((d) => `${d.material_name} ${d.category}`).join(" ");
    return `${c.name} ${c.sector} ${c.owner_name} ${prodText} ${demText}`.toLowerCase().includes(q);
  });

  if (list.length === 0) {
    grid.innerHTML = `<p style="color: var(--muted)">No companies found matching your criteria.</p>`;
    return;
  }

  grid.innerHTML = list
    .map((c) => {
      const tags = c.products
        .slice(0, 5)
        .map((p) => `<span class="badge ${p.availability}">${escapeHtml(p.name)}</span>`)
        .join("");
      const demCount = (c.demands || []).length;
      return `
        <div class="dir-card" onclick="openCompanyDrawer(${c.id})">
          <div class="dir-card-head">
            <span class="company-dot" style="background:${c.node?.color || "#3b82f6"}"></span>
            <div>
              <strong>${escapeHtml(c.name)}</strong>
              <div class="sector-tag">${escapeHtml(c.sector)} · 👤 ${escapeHtml(c.owner_name)}</div>
            </div>
          </div>
          <p class="dir-card-desc">${escapeHtml(c.description || "No description")}</p>
          <div class="dir-tags">
            ${tags || '<span class="sector-tag">No offerings yet</span>'}
            ${demCount ? `<span class="badge urgency-normal">📢 ${demCount} demand(s)</span>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

// ============================================================================
// COMPANY DETAIL DRAWER
// ============================================================================
window.openCompanyDrawer = function (companyId) {
  const comp = state.companies.find((c) => c.id === companyId);
  if (!comp) return;
  state.selectedCompanyId = companyId;

  document.getElementById("drawerColorDot").style.background = comp.node?.color || "#3b82f6";
  document.getElementById("drawerName").textContent = comp.name;
  document.getElementById("drawerSector").textContent = comp.sector;
  document.getElementById("drawerOwner").textContent = comp.owner_name;
  document.getElementById("drawerContact").textContent = comp.contact_info || "Not specified";
  document.getElementById("drawerDesc").textContent = comp.description || "No description available.";

  const prodEl = document.getElementById("drawerProducts");
  if (comp.products.length === 0) {
    prodEl.innerHTML = `<p style="color:var(--muted);font-size:13px">This company has not listed any offerings yet.</p>`;
  } else {
    prodEl.innerHTML = comp.products
      .map(
        (p) => `
      <div class="product-item">
        <div class="product-top">
          <span class="product-name">${p.type === "servicio" ? "🛠️" : "📦"} ${escapeHtml(p.name)}</span>
          <span class="badge ${p.availability}">${AVAILABILITY_LABEL[p.availability]}</span>
        </div>
        <div class="product-meta">
          ${escapeHtml(p.category)} ${p.price_note ? "· 💰 " + escapeHtml(p.price_note) : ""}
          ${p.description ? "<br>" + escapeHtml(p.description) : ""}
        </div>
      </div>`
      )
      .join("");
  }

  const demEl = document.getElementById("drawerDemands");
  const compDemands = comp.demands || state.demands.filter((d) => d.company_id === comp.id);
  if (compDemands.length === 0) {
    demEl.innerHTML = `<p style="color:var(--muted);font-size:13px">No material demands posted.</p>`;
  } else {
    demEl.innerHTML = compDemands
      .map(
        (d) => `
      <div class="product-item">
        <div class="product-top">
          <span class="product-name">📢 ${escapeHtml(d.material_name)}</span>
          <span class="badge urgency-${d.urgency}">${URGENCY_LABEL[d.urgency] || d.urgency}</span>
        </div>
        <div class="product-meta">
          ${escapeHtml(d.category)}
          ${d.quantity ? " · Qty: " + escapeHtml(d.quantity) : ""}
          ${d.max_price ? " · Max: " + escapeHtml(d.max_price) : ""}
          ${d.notes ? "<br>" + escapeHtml(d.notes) : ""}
        </div>
      </div>`
      )
      .join("");
  }

  document.getElementById("detailDrawer").classList.remove("hidden");
};

document.getElementById("closeDrawerBtn").onclick = () => {
  state.selectedCompanyId = null;
  document.getElementById("detailDrawer").classList.add("hidden");
};

// ============================================================================
// PLAYER PORTAL (SIGN IN, REGISTER, COMPANY, OFFERINGS & DEMANDS)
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
    renderMarket();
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
  renderMarket();
};

function updatePortalButton() {
  if (!state.user) {
    document.getElementById("portalBtnText").textContent = "Sign In / My Company";
    return;
  }
  const isAdmin = state.user.is_admin || state.user.username === "master";
  document.getElementById("portalBtnText").textContent = isAdmin
    ? `🛡️ ${state.user.display_name}`
    : state.user.display_name;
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
  const demMgr = document.getElementById("demandsManager");
  const delBtn = document.getElementById("btnDeleteCompany");

  if (!comp) {
    document.getElementById("compName").value = "";
    document.getElementById("compSector").value = "";
    document.getElementById("compContact").value = "";
    document.getElementById("compColor").value = "#3b82f6";
    document.getElementById("compDesc").value = "";
    prodMgr.classList.add("hidden");
    demMgr.classList.add("hidden");
    delBtn.classList.add("hidden");
    return;
  }

  document.getElementById("compName").value = comp.name;
  document.getElementById("compSector").value = comp.sector;
  document.getElementById("compContact").value = comp.contact_info;
  document.getElementById("compColor").value = comp.node?.color || "#3b82f6";
  document.getElementById("compDesc").value = comp.description;
  prodMgr.classList.remove("hidden");
  demMgr.classList.remove("hidden");
  delBtn.classList.remove("hidden");

  // My offerings list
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
    : `<p style="color:var(--muted);font-size:12px">No offerings added yet.</p>`;

  // My demands list
  const myDemands = state.demands.filter((d) => d.company_id === comp.id);
  const demListEl = document.getElementById("myDemandsList");
  demListEl.innerHTML = myDemands.length
    ? myDemands
        .map(
          (d) => `
      <div class="my-item-row">
        <span>
          <strong>${escapeHtml(d.material_name)}</strong>
          <span class="badge urgency-${d.urgency}">${URGENCY_LABEL[d.urgency] || d.urgency}</span>
          <small style="color:var(--muted)">(${escapeHtml(d.category)}${d.quantity ? " · " + escapeHtml(d.quantity) : ""}${d.max_price ? " · Max " + escapeHtml(d.max_price) : ""})</small>
        </span>
        <button class="danger-btn small" onclick="deleteDemand(${d.id})">Delete</button>
      </div>`
        )
        .join("")
    : `<p style="color:var(--muted);font-size:12px">No material demands posted yet.</p>`;
}

document.getElementById("companyForm").onsubmit = async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById("compName").value,
    sector: document.getElementById("compSector").value || "General",
    contact_info: document.getElementById("compContact").value,
    color: document.getElementById("compColor").value,
    description: document.getElementById("compDesc").value,
  };

  try {
    if (state.editingCompanyId) {
      await apiRequest(`/api/companies/${state.editingCompanyId}`, { method: "PUT", body: JSON.stringify(payload) });
    } else {
      const res = await apiRequest("/api/companies", { method: "POST", body: JSON.stringify(payload) });
      state.editingCompanyId = res.id;
    }
    await loadMarketData();
    renderPortal();
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("btnDeleteCompany").onclick = async () => {
  if (!state.editingCompanyId || !confirm("Are you sure you want to delete this company, its offerings, and its demands?")) return;
  await apiRequest(`/api/companies/${state.editingCompanyId}`, { method: "DELETE" });
  state.editingCompanyId = null;
  await loadMarketData();
  renderPortal();
};

document.getElementById("productForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!state.editingCompanyId) return;
  const payload = {
    company_id: state.editingCompanyId,
    name: document.getElementById("prodName").value,
    type: document.getElementById("prodType").value,
    category: document.getElementById("prodCategory").value,
    availability: document.getElementById("prodAvail").value,
    price_note: document.getElementById("prodPrice").value,
    description: document.getElementById("prodDesc").value,
  };
  await apiRequest("/api/products", { method: "POST", body: JSON.stringify(payload) });
  e.target.reset();
  await loadMarketData();
  renderPortal();
};

window.deleteProduct = async (id) => {
  await apiRequest(`/api/products/${id}`, { method: "DELETE" });
  await loadMarketData();
  renderPortal();
};

document.getElementById("demandForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!state.editingCompanyId) return;
  const payload = {
    company_id: state.editingCompanyId,
    material_name: document.getElementById("demName").value,
    category: document.getElementById("demCategory").value,
    quantity: document.getElementById("demQty").value,
    max_price: document.getElementById("demMaxPrice").value,
    urgency: document.getElementById("demUrgency").value,
    notes: document.getElementById("demNotes").value,
  };
  await apiRequest("/api/demands", { method: "POST", body: JSON.stringify(payload) });
  e.target.reset();
  await loadMarketData();
  renderPortal();
};

window.deleteDemand = async (id) => {
  await apiRequest(`/api/demands/${id}`, { method: "DELETE" });
  await loadMarketData();
  renderPortal();
};

window.adminDeleteProduct = async (id, name) => {
  if (!confirm(`Delete offering "${name}"?`)) return;
  await apiRequest(`/api/products/${id}`, { method: "DELETE" });
  await loadMarketData();
};

window.adminDeleteDemand = async (id, name) => {
  if (!confirm(`Delete demand "${name}"?`)) return;
  await apiRequest(`/api/demands/${id}`, { method: "DELETE" });
  await loadMarketData();
};

// ============================================================================
// SEARCH, FILTERS & VIEW TOGGLES
// ============================================================================
const searchInput = document.getElementById("searchInput");
const clearBtn = document.getElementById("clearSearchBtn");

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  clearBtn.classList.toggle("hidden", !state.query);
  renderMarket();
  renderDirectory();
});

clearBtn.onclick = () => {
  searchInput.value = "";
  state.query = "";
  clearBtn.classList.add("hidden");
  renderMarket();
  renderDirectory();
};

document.querySelectorAll(".pill").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.filter = btn.dataset.filter;
    renderMarket();
  };
});

document.getElementById("filterCompanySelect").onchange = (e) => {
  state.selectedCompanyFilter = e.target.value;
  renderMarket();
};

document.getElementById("filterCategorySelect").onchange = (e) => {
  state.selectedCategoryFilter = e.target.value;
  renderMarket();
};

document.getElementById("btnViewMarket").onclick = () => {
  document.getElementById("btnViewMarket").classList.add("active");
  document.getElementById("btnViewList").classList.remove("active");
  document.getElementById("marketView").classList.remove("hidden");
  document.getElementById("listView").classList.add("hidden");
  drawPriceChart();
};

document.getElementById("btnViewList").onclick = () => {
  document.getElementById("btnViewList").classList.add("active");
  document.getElementById("btnViewMarket").classList.remove("active");
  document.getElementById("listView").classList.remove("hidden");
  document.getElementById("marketView").classList.add("hidden");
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
// BOOTSTRAP
// ============================================================================
async function loadMarketData() {
  const data = await apiRequest("/api/map");
  state.companies = data.companies || [];
  state.demands = data.demands || [];
  updateCompanyFilterDropdown();
  renderMarket();
  renderDirectory();
}

async function init() {
  const badge = document.getElementById("modeBadge");
  try {
    if (window.location.protocol === "file:") {
      throw new Error("Local file mode");
    }
    await loadMarketData();
    badge.textContent = "● SQLite database connected";
    badge.classList.add("online");
  } catch {
    state.demoMode = true;
    badge.textContent = "● Local Demo Mode (run server.py for SQLite)";
    badge.classList.add("demo");
    await loadMarketData();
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
}

window.addEventListener("resize", drawPriceChart);
init();
