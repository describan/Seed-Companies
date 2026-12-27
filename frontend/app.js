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

const CATEGORY_MAX_PRICE_SC = {
  Medicine: 500,
  Food: 500,
  Plants: 500,
  Farming: 500,
  Cooking: 500,
  "Food Processing": 500,
  "Water Treatment": 500,
  Delivery: 1000,
  Wood: 5000,
  Stone: 5000,
  Ores: 5000,
  "Fire Safety": 5000,
  Masonry: 5000,
  Carpentry: 5000,
  "Stone Processing": 5000,
  Chemistry: 5000,
  Glassworking: 5000,
  Building: 10000,
  Tailoring: 10000,
  Electronics: 50000,
  Metalworking: 98000,
  Machines: 5000000,
};

function validatePriceInput(priceText, category) {
  if (!priceText) return null;
  if (/-\s*\d/.test(priceText)) return "Price cannot be negative.";
  const maxAllowed = CATEGORY_MAX_PRICE_SC[category] || 5000;
  const matches = String(priceText).replace(/,/g, ".").match(/\d+(?:\.\d+)?/g);
  if (!matches) return null;
  for (const m of matches) {
    const val = Number(m);
    if (val <= 0) return "Price must be greater than 0 SC.";
    if (val > maxAllowed) {
      return `Price exceeds the maximum allowed limit for ${category} (${maxAllowed.toLocaleString("en-US")} SC).`;
    }
  }
  return null;
}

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
  chartBars: {
    low: [],
    high: [],
    demandLow: [],
    demandHigh: [],
  },
  donutSlices: {
    offered: [],
    demanded: [],
  },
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
// MATERIAL PRICES & DEMAND BAR CHARTS (CANVAS)
// ============================================================================
const CHART_CONFIGS = [
  {
    key: "low",
    canvas: document.getElementById("priceChartLowCanvas"),
    tooltip: document.getElementById("chartTooltipLow"),
  },
  {
    key: "high",
    canvas: document.getElementById("priceChartHighCanvas"),
    tooltip: document.getElementById("chartTooltipHigh"),
  },
  {
    key: "demandLow",
    canvas: document.getElementById("demandChartLowCanvas"),
    tooltip: document.getElementById("chartTooltipDemandLow"),
  },
  {
    key: "demandHigh",
    canvas: document.getElementById("demandChartHighCanvas"),
    tooltip: document.getElementById("chartTooltipDemandHigh"),
  },
];

function formatCompactSC(val) {
  if (val >= 1000000) return `${(val / 1000000).toFixed(1).replace(/\.0$/, "")}M SC`;
  if (val >= 10000) return `${Math.round(val / 1000)}k SC`;
  return `${Math.round(val).toLocaleString("en-US")} SC`;
}

function renderBarChart(cfg, items, emptyTitle, emptySub) {
  const canvas = cfg.canvas;
  const ctx = canvas.getContext("2d");
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const w = rect.width;
  const h = rect.height;
  ctx.clearRect(0, 0, w, h);
  state.chartBars[cfg.key] = [];

  const sliced = items.slice(0, 18);
  if (sliced.length === 0) {
    ctx.save();
    ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
    ctx.font = "600 15px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(emptyTitle, w / 2, h / 2 - 10);
    ctx.font = "12.5px Segoe UI, sans-serif";
    ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
    ctx.fillText(emptySub, w / 2, h / 2 + 14);
    ctx.restore();
    return;
  }

  const pad = { top: 28, right: 24, bottom: 64, left: 72 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const maxVal = Math.max(...sliced.map((d) => d.numericPrice)) * 1.15;

  // Horizontal grid lines & Y axis labels (SC)
  const ticks = 4;
  ctx.save();
  ctx.font = "11px Segoe UI, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= ticks; i++) {
    const val = (maxVal / ticks) * i;
    const y = pad.top + plotH - (val / maxVal) * plotH;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.fillText(formatCompactSC(val), pad.left - 8, y);
  }
  ctx.restore();

  const slotW = plotW / sliced.length;
  const barW = Math.min(54, Math.max(18, slotW * 0.62));

  sliced.forEach((item, idx) => {
    const barH = (item.numericPrice / maxVal) * plotH;
    const x = pad.left + idx * slotW + (slotW - barW) / 2;
    const y = pad.top + plotH - barH;

    ctx.save();
    ctx.fillStyle = item.barColor || "#3b82f6";
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#f1f5f9";
    ctx.font = "bold 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(formatCompactSC(item.numericPrice), x + barW / 2, y - 8);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "11px Segoe UI, sans-serif";
    const shortName = item.label.length > 13 ? item.label.slice(0, 12) + "…" : item.label;
    ctx.fillText(shortName, x + barW / 2, pad.top + plotH + 16);

    ctx.fillStyle = "#64748b";
    ctx.font = "10px Segoe UI, sans-serif";
    const shortComp = item.companyName.length > 13 ? item.companyName.slice(0, 12) + "…" : item.companyName;
    ctx.fillText(shortComp, x + barW / 2, pad.top + plotH + 32);
    ctx.restore();

    state.chartBars[cfg.key].push({ x, y, w: barW, h: barH, item });
  });
}

function drawAllCharts() {
  const offerings = getFilteredOfferings()
    .map((o) => ({
      ...o,
      numericPrice: parseNumericPrice(o.price_note),
      label: o.name,
      companyName: o.company.name,
      companyId: o.company.id,
      barColor: o.company.node?.color || "#3b82f6",
      badgeText: AVAILABILITY_LABEL[o.availability],
      priceDisplay: o.price_note,
    }))
    .filter((o) => o.numericPrice !== null && o.numericPrice > 0);

  const lowOfferings = offerings.filter((o) => o.numericPrice < 20000);
  const highOfferings = offerings.filter((o) => o.numericPrice >= 20000);

  const demands = getFilteredDemands()
    .map((d) => ({
      ...d,
      numericPrice: parseNumericPrice(d.max_price),
      label: d.material_name,
      companyName: d.company_name || d.company?.name || "Company",
      companyId: d.company_id,
      barColor: d.company?.node?.color || "#f59e0b",
      badgeText: URGENCY_LABEL[d.urgency] || d.urgency,
      priceDisplay: `Max ${d.max_price}`,
    }))
    .filter((d) => d.numericPrice !== null && d.numericPrice > 0);

  const lowDemands = demands.filter((d) => d.numericPrice < 20000);
  const highDemands = demands.filter((d) => d.numericPrice >= 20000);

  renderBarChart(
    CHART_CONFIGS[0],
    lowOfferings,
    "No standard-priced offerings (< 20,000 SC) match.",
    "Add offerings below 20,000 SC via «Sign In / My Company»."
  );
  renderBarChart(
    CHART_CONFIGS[1],
    highOfferings,
    "No high-value offerings (≥ 20,000 SC) match.",
    "High-ticket offerings (Electronics, Metalworking, Machines) appear here."
  );
  renderBarChart(
    CHART_CONFIGS[2],
    lowDemands,
    "No standard-priced demands (< 20,000 SC) match.",
    "Post material demands below 20,000 SC via «Sign In / My Company»."
  );
  renderBarChart(
    CHART_CONFIGS[3],
    highDemands,
    "No high-value demands (≥ 20,000 SC) match.",
    "High-ticket material demands (20,000 SC and above) appear here."
  );

  drawAllDonuts();
}

// ============================================================================
// DONUT CHARTS (MOST OFFERED & MOST DEMANDED ITEMS)
// ============================================================================
const DONUT_PALETTE = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#64748b",
];

const DONUT_CONFIGS = [
  {
    key: "offered",
    canvas: document.getElementById("donutOfferedCanvas"),
    tooltip: document.getElementById("donutTooltipOffered"),
    legend: document.getElementById("donutLegendOffered"),
  },
  {
    key: "demanded",
    canvas: document.getElementById("donutDemandedCanvas"),
    tooltip: document.getElementById("donutTooltipDemanded"),
    legend: document.getElementById("donutLegendDemanded"),
  },
];

function aggregateTopItems(names) {
  const counts = new Map();
  const displayNames = new Map();
  for (const raw of names) {
    const clean = (raw || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!displayNames.has(key)) displayNames.set(key, clean);
  }
  const sorted = [...counts.entries()]
    .map(([k, count]) => ({ label: displayNames.get(k), count }))
    .sort((a, b) => b.count - a.count);

  if (sorted.length <= 7) return sorted;
  const top = sorted.slice(0, 7);
  const otherCount = sorted.slice(7).reduce((acc, x) => acc + x.count, 0);
  top.push({ label: "Other", count: otherCount });
  return top;
}

function renderDonut(cfg, slices, emptyMsg) {
  const canvas = cfg.canvas;
  const ctx = canvas.getContext("2d");
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const w = rect.width;
  const h = rect.height;
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(w, h) / 2 - 8;
  const innerR = outerR * 0.56;

  ctx.clearRect(0, 0, w, h);
  state.donutSlices[cfg.key] = [];

  const total = slices.reduce((acc, s) => acc + s.count, 0);
  if (total === 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
    ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
    ctx.fill();
    ctx.fillStyle = "rgba(148, 163, 184, 0.75)";
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("No data", cx, cy);
    ctx.restore();
    cfg.legend.innerHTML = `<p style="color:var(--muted);font-size:12.5px">${emptyMsg}</p>`;
    return;
  }

  let angle = -Math.PI / 2;
  slices.forEach((s, idx) => {
    const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
    const sweep = (s.count / total) * Math.PI * 2;
    const endAngle = angle + sweep;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, angle, endAngle);
    ctx.arc(cx, cy, innerR, endAngle, angle, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "#0b1120";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    state.donutSlices[cfg.key].push({
      startAngle: angle,
      endAngle,
      cx,
      cy,
      innerR,
      outerR,
      label: s.label,
      count: s.count,
      pct: Math.round((s.count / total) * 100),
    });

    angle = endAngle;
  });

  // Center total label
  ctx.save();
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "bold 20px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(total), cx, cy - 7);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px Segoe UI, sans-serif";
  ctx.fillText("listings", cx, cy + 12);
  ctx.restore();

  cfg.legend.innerHTML = slices
    .map((s, idx) => {
      const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
      const pct = Math.round((s.count / total) * 100);
      return `
        <div class="donut-legend-item">
          <div class="donut-legend-left">
            <span class="dot" style="background:${color}"></span>
            <span class="donut-legend-label">${escapeHtml(s.label)}</span>
          </div>
          <span class="donut-legend-val">${s.count} (${pct}%)</span>
        </div>`;
    })
    .join("");
}

function drawAllDonuts() {
  const offeredSlices = aggregateTopItems(getFilteredOfferings().map((o) => o.name));
  const demandedSlices = aggregateTopItems(getFilteredDemands().map((d) => d.material_name));

  renderDonut(DONUT_CONFIGS[0], offeredSlices, "No offered items match the current filters.");
  renderDonut(DONUT_CONFIGS[1], demandedSlices, "No demanded items match the current filters.");
}

DONUT_CONFIGS.forEach((cfg) => {
  cfg.canvas.addEventListener("mousemove", (e) => {
    const rect = cfg.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const slices = state.donutSlices[cfg.key];
    if (!slices.length) return;

    const { cx, cy, innerR, outerR } = slices[0];
    const dist = Math.hypot(mx - cx, my - cy);
    if (dist < innerR || dist > outerR) {
      cfg.tooltip.classList.add("hidden");
      return;
    }

    let ang = Math.atan2(my - cy, mx - cx);
    if (ang < -Math.PI / 2) ang += Math.PI * 2;
    const hit = slices.find((s) => ang >= s.startAngle && ang <= s.endAngle);
    if (!hit) {
      cfg.tooltip.classList.add("hidden");
      return;
    }

    cfg.tooltip.innerHTML = `<strong>${escapeHtml(hit.label)}</strong><br/>${hit.count} listings (${hit.pct}%)`;
    cfg.tooltip.style.left = `${Math.min(rect.width - 140, mx + 10)}px`;
    cfg.tooltip.style.top = `${Math.max(6, my - 38)}px`;
    cfg.tooltip.classList.remove("hidden");
  });

  cfg.canvas.addEventListener("mouseleave", () => cfg.tooltip.classList.add("hidden"));
});

CHART_CONFIGS.forEach((cfg) => {
  cfg.canvas.addEventListener("mousemove", (e) => {
    const rect = cfg.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = state.chartBars[cfg.key].find((b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);

    if (!hit) {
      cfg.tooltip.classList.add("hidden");
      cfg.canvas.style.cursor = "default";
      return;
    }

    const it = hit.item;
    cfg.canvas.style.cursor = "pointer";
    cfg.tooltip.innerHTML = `
      <strong>${escapeHtml(it.label)}</strong><br/>
      🏢 ${escapeHtml(it.companyName)} · ${escapeHtml(it.category)}<br/>
      💰 ${escapeHtml(it.priceDisplay)} · ${it.badgeText}
    `;
    cfg.tooltip.style.left = `${Math.min(rect.width - 210, mx + 12)}px`;
    cfg.tooltip.style.top = `${Math.max(8, my - 46)}px`;
    cfg.tooltip.classList.remove("hidden");
  });

  cfg.canvas.addEventListener("mouseleave", () => cfg.tooltip.classList.add("hidden"));
  cfg.canvas.addEventListener("click", (e) => {
    const rect = cfg.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = state.chartBars[cfg.key].find((b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
    if (hit && hit.item.companyId) openCompanyDrawer(hit.item.companyId);
  });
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

  document.getElementById("demandedList").innerHTML = demands.length ? demands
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
    .join("") : `<p style="color:var(--muted);font-size:13px">No material demands posted yet.</p>`;

  drawAllCharts();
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

function formatPriceWithUnit(rawNumber, category) {
  const trimmed = String(rawNumber || "").trim();
  if (!trimmed) return "";
  const unit = category === "Delivery" ? "SC/km" : "SC";
  return `${trimmed} ${unit}`;
}

function updateStepperMeta(catSelectId, inputId, hintId, unitId) {
  const cat = document.getElementById(catSelectId).value;
  const maxAllowed = CATEGORY_MAX_PRICE_SC[cat] || 5000;
  const unit = cat === "Delivery" ? "SC/km" : "SC";
  document.getElementById(hintId).textContent = `Max ${maxAllowed.toLocaleString("en-US")} ${unit}`;
  document.getElementById(unitId).textContent = unit;
  document.getElementById(inputId).max = String(maxAllowed);
}

document.getElementById("prodCategory").addEventListener("change", () => {
  updateStepperMeta("prodCategory", "prodPrice", "prodMaxHint", "prodUnitTag");
});
document.getElementById("demCategory").addEventListener("change", () => {
  updateStepperMeta("demCategory", "demMaxPrice", "demMaxHint", "demUnitTag");
});

document.querySelectorAll(".step-btn").forEach((btn) => {
  btn.onclick = () => {
    const input = document.getElementById(btn.dataset.target);
    const delta = Number(btn.dataset.step);
    const maxVal = Number(input.max) || 5000;
    const current = Number(input.value) || 0;
    const next = Math.min(maxVal, Math.max(1, current + delta));
    input.value = String(next);
  };
});

document.getElementById("productForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!state.editingCompanyId) return;
  const category = document.getElementById("prodCategory").value;
  const rawPrice = document.getElementById("prodPrice").value;
  const priceNote = formatPriceWithUnit(rawPrice, category);
  const priceErr = validatePriceInput(priceNote, category);
  if (priceErr) {
    alert(priceErr);
    return;
  }
  const payload = {
    company_id: state.editingCompanyId,
    name: document.getElementById("prodName").value,
    type: document.getElementById("prodType").value,
    category,
    availability: document.getElementById("prodAvail").value,
    price_note: priceNote,
    description: document.getElementById("prodDesc").value,
  };
  try {
    await apiRequest("/api/products", { method: "POST", body: JSON.stringify(payload) });
    e.target.reset();
    updateStepperMeta("prodCategory", "prodPrice", "prodMaxHint", "prodUnitTag");
    await loadMarketData();
    renderPortal();
  } catch (err) {
    alert(err.message);
  }
};

window.deleteProduct = async (id) => {
  await apiRequest(`/api/products/${id}`, { method: "DELETE" });
  await loadMarketData();
  renderPortal();
};

document.getElementById("demandForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!state.editingCompanyId) return;
  const category = document.getElementById("demCategory").value;
  const rawMaxPrice = document.getElementById("demMaxPrice").value;
  const maxPrice = formatPriceWithUnit(rawMaxPrice, category);
  const priceErr = validatePriceInput(maxPrice, category);
  if (priceErr) {
    alert(priceErr);
    return;
  }
  const payload = {
    company_id: state.editingCompanyId,
    material_name: document.getElementById("demName").value,
    category,
    quantity: document.getElementById("demQty").value,
    max_price: maxPrice,
    urgency: document.getElementById("demUrgency").value,
    notes: document.getElementById("demNotes").value,
  };
  try {
    await apiRequest("/api/demands", { method: "POST", body: JSON.stringify(payload) });
    e.target.reset();
    updateStepperMeta("demCategory", "demMaxPrice", "demMaxHint", "demUnitTag");
    await loadMarketData();
    renderPortal();
  } catch (err) {
    alert(err.message);
  }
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
  drawAllCharts();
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
  updateStepperMeta("prodCategory", "prodPrice", "prodMaxHint", "prodUnitTag");
  updateStepperMeta("demCategory", "demMaxPrice", "demMaxHint", "demUnitTag");
}

window.addEventListener("resize", drawAllCharts);
init();
