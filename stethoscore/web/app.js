"use strict";
/* Stethoscore — interface · criado por José Filipe Pinheiro (kyaputenflipz) */

const S = {
  cfg: null, runs: [], period: null, run: null, view: "overview",
  admin: null, savedUser: "", hasSavedPass: false, themeMQ: window.matchMedia("(prefers-color-scheme: dark)"),
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const T = (k, ...a) => window.I18N.T(k, ...a);
const LOC = () => T("locale");
const PARTICLES = new Set(["de", "da", "do", "dos", "das"]);

/* ------------------------------------------------------------ util */
async function api(path, body, extraHeaders = {}) {
  const opt = { headers: { "X-Token": window.IDE_TOKEN, ...extraHeaders } };
  if (body !== undefined) {
    opt.method = "POST";
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  let data = {};
  try { data = await r.json(); } catch (e) { /* sem corpo */ }
  if (!r.ok) { const er = new Error(data.error || T("err_status", r.status)); er.status = r.status; throw er; }
  return data;
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmt(n, dec = null) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const o = dec === null ? { maximumFractionDigits: 3 } : { minimumFractionDigits: dec, maximumFractionDigits: dec };
  return Number(n).toLocaleString(LOC(), o);
}
function money(n) { return Number(n).toLocaleString(LOC(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }); }
function parseNum(s) {
  s = String(s ?? "").trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function periodLabel(p) { const [y, m] = p.split("-"); return `${T("months")[+m - 1]} ${y}`; }
function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms);
}
function median(a) {
  const v = a.filter(x => x !== null && x !== undefined).sort((x, y) => x - y);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function prettyName(raw) {
  const ov = S.cfg?.name_overrides?.[raw];
  if (ov) return ov;
  return raw.toLowerCase().split(/\s+/).filter(Boolean).map((w, i) => {
    if (i > 0 && PARTICLES.has(w)) return w;
    return w.split("-").map(p => p.charAt(0).toUpperCase() + p.slice(1)).join("-");
  }).join(" ");
}
function initials(name) {
  const parts = name.split(" ").filter(w => !PARTICLES.has(w.toLowerCase()));
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
function shortName(name) {
  const p = name.split(" ").filter(w => !PARTICLES.has(w.toLowerCase()));
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : name;
}

/* ------------------------------------------------------------ cálculo */
function evaluate(ind, h) {
  if (h === null || h === undefined) return { ratio: 0, status: "none" };
  const D = +ind.min_aceit, E = +ind.min_esper, F = +ind.max_esper, G = +ind.max_aceit;
  if (h >= E && h <= F) return { ratio: 1, status: "good" };
  if (h >= D && h < E) return { ratio: E > D ? (h - D) / (E - D) : 1, status: "warn" };
  if (h > F && h <= G) return { ratio: G > F ? (G - h) / (G - F) : 1, status: "warn" };
  return { ratio: 0, status: "bad" };
}
function incentive(ide, max) {
  if (ide < 50) return 0;
  if (ide < 90) return max * (ide - 50) / 40;
  return max * ide / 100;
}
function band(ide) { return ide >= 90 ? "good" : ide >= 50 ? "warn" : "bad"; }

function computeDoctor(doc, run) {
  const manual = run.manual?.[doc.raw_name] || {};
  const items = S.cfg.indicators.map(ind => {
    const row = doc.rows[ind.codigo] || null;
    // valores manuais guardados com o código antigo (ex.: 435 era FL até à versão 1.1.0)
    const manualVal = manual[ind.codigo] ?? manual[String(ind.codigo).replace(/ FX$/, " FL")];
    let value = null, source = "none";
    if (manualVal !== undefined && manualVal !== null) { value = manualVal; source = "manual"; }
    else if (row && row.valor !== null) { value = row.valor; source = "portal"; }
    const ev = evaluate(ind, value);
    const w = +ind.peso || 0;
    return { ind, row, value, source, ratio: ev.ratio, status: ev.status, points: ev.ratio * w, lost: (1 - ev.ratio) * w,
             name: row?.nome || ind.nome.replace(/^\d+\s*-\s*/, "") };
  });
  const ide = items.reduce((s, it) => s + it.points, 0);
  const maxIde = items.reduce((s, it) => s + (+it.ind.peso || 0), 0);
  const counts = { good: 0, warn: 0, bad: 0, none: 0 };
  items.forEach(it => counts[it.status]++);
  const dims = [];
  items.forEach(it => {
    let d = dims.find(x => x.name === it.ind.dimensao);
    if (!d) { d = { name: it.ind.dimensao, pts: 0, max: 0 }; dims.push(d); }
    d.pts += it.points; d.max += +it.ind.peso || 0;
  });
  const missing = items.filter(it => it.ind.manual && it.value === null);
  const missW = missing.reduce((s, it) => s + (+it.ind.peso || 0), 0);
  const ideAdj = maxIde - missW > 0 ? ide / (maxIde - missW) * maxIde : ide;
  return { raw: doc.raw_name, name: prettyName(doc.raw_name), items, ide, maxIde, counts, dims,
           missingCount: missing.length, missW, ideAdj };
}
function computeAll() {
  if (!S.run?.doctors) return [];
  const docs = S.run.doctors.map(d => computeDoctor(d, S.run));
  const sorted = [...docs].sort((a, b) => b.ide - a.ide);
  sorted.forEach((d, i) => d.rank = i + 1);
  const med = {};
  S.cfg.indicators.forEach((ind, k) => { med[ind.codigo] = median(docs.map(d => d.items[k].value)); });
  const usfIde = docs.length ? docs.reduce((s, d) => s + d.ide, 0) / docs.length : 0;
  const usfAdj = docs.length ? docs.reduce((s, d) => s + d.ideAdj, 0) / docs.length : 0;
  const inc = S.cfg.incentives;
  S.usf = { ide: usfIde, ideAdj: usfAdj, median: median(docs.map(x => x.ide)),
            inc: { medicos: incentive(usfIde, inc.medicos), enfermeiros: incentive(usfIde, inc.enfermeiros), administrativos: incentive(usfIde, inc.administrativos) } };
  docs.forEach(d => { d.medians = med; d.n = docs.length; d.medianIde = S.usf.median; d.usfIde = usfIde; d.incentives = S.usf.inc; });
  return docs;
}

/* ------------------------------------------------------------ apresentação de intervalos */
function rangeExpected(ind) {
  const E = +ind.min_esper, F = +ind.max_esper, G = +ind.max_aceit;
  if (F >= G) return `≥ ${fmt(E)}`;
  if (E === 0) return `≤ ${fmt(F)}`;
  return `${fmt(E)} – ${fmt(F)}`;
}
function rangeAccepted(ind) {
  const D = +ind.min_aceit, E = +ind.min_esper, F = +ind.max_esper, G = +ind.max_aceit;
  if (F >= G) return `≥ ${fmt(D)}`;
  if (D === 0 && E === 0) return `≤ ${fmt(G)}`;
  return `${fmt(D)} – ${fmt(G)}`;
}
function niceScale(x) {
  const c = [1, 10, 100, 1000, 10000];
  return c.reduce((b, v) => Math.abs(Math.log10(v) - Math.log10(x)) < Math.abs(Math.log10(b) - Math.log10(x)) ? v : b, 1);
}
const unitN = (n, unit) => `${fmt(n, 0)} ${window.I18N.unit(n, unit)}`;
function gapText(it) {
  const { ind, row, value: h } = it;
  if (h === null || !row || row.num == null || !row.den || it.source === "manual") return "";
  const tip = window.IDE_TIPS[ind.codigo] || {};
  const unit = tip.unit;
  const E = +ind.min_esper, F = +ind.max_esper, G = +ind.max_aceit;
  const frac = row.num / row.den;
  const scale = frac > 0 && h > 0 ? niceScale(h / frac) : (G > 2 ? 100 : 1);
  const isInt = Math.abs(row.num - Math.round(row.num)) < 1e-6;
  if (h < E && unit && unit !== "€" && isInt) {
    const n = Math.ceil(E * row.den / scale - row.num - 1e-9);
    if (n > 0) return T("gap_missing", n, unitN(n, unit), fmt(row.num, 0), fmt(row.den, 0));
  }
  if (h > F && F < G) {
    if (unit === "€") return T("gap_euro", fmt(h - F, 1), fmt((h - F) / h * 100, 0));
    if (unit && isInt) {
      const n = Math.ceil(row.num - F * row.den / scale - 1e-9);
      if (n > 0) return T("gap_above", unitN(n, unit), fmt(row.num, 0), fmt(row.den, 0));
    }
  }
  return "";
}

/* ------------------------------------------------------------ análise descritiva */
function buildAnalysis(d) {
  const real = d.items.filter(it => !(it.ind.manual && it.value === null));
  const strengths = d.items.filter(it => it.status === "good")
    .map(it => ({ it, above: d.medians[it.ind.codigo] !== null && it.value > d.medians[it.ind.codigo] }))
    .sort((a, b) => (+b.it.ind.peso) - (+a.it.ind.peso) || (b.above - a.above)).slice(0, 6);
  const issues = real.filter(it => it.status !== "good").sort((a, b) => b.lost - a.lost);
  const priorities = issues.slice(0, 6);
  const others = issues.slice(6);
  const manualMissing = d.items.filter(it => it.ind.manual && it.value === null);
  const potentialYellow = d.items.filter(it => it.status === "warn").reduce((s, it) => s + it.lost, 0);
  let bandTxt;
  if (d.ide >= 90) bandTxt = T("band_90");
  else if (d.ide >= 50) bandTxt = T("band_50", fmt(90 - d.ide, 1));
  else bandTxt = T("band_0", fmt(50 - d.ide, 1));
  const missW = {};
  manualMissing.forEach(it => { missW[it.ind.dimensao] = (missW[it.ind.dimensao] || 0) + (+it.ind.peso || 0); });
  const weakDims = d.dims.map(x => ({ ...x, avail: x.max - (missW[x.name] || 0) })).filter(x => x.avail > 0 && x.pts < x.avail - 0.05)
    .sort((a, b) => (a.pts / a.avail) - (b.pts / b.avail));
  const summary = [
    T("sum_main", esc(d.name), fmt(d.ide, 1), fmt(d.maxIde, 0), d.rank, d.n, d.ide >= d.usfIde, fmt(Math.abs(d.ide - d.usfIde), 1), fmt(d.usfIde, 1)),
    d.missingCount ? T("sum_missing", d.missingCount, fmt(d.ideAdj, 1)) : "",
    T("sum_counts", d.counts.good, d.counts.warn, d.counts.bad, d.counts.none),
    bandTxt,
    potentialYellow > 0.05 ? T("sum_potential", fmt(potentialYellow, 1)) : "",
    weakDims.length ? T("sum_weakdim", esc(window.I18N.dim(weakDims[0].name)), fmt(weakDims[0].pts, 1), fmt(weakDims[0].avail, 1)) : "",
  ].filter(Boolean);
  return { summary, strengths, priorities, others, manualMissing };
}
function tipsFor(code) {
  if (window.I18N.lang === "en" && window.IDE_TIPS_EN?.[code]) return window.IDE_TIPS_EN[code];
  return window.IDE_TIPS[code]?.tips || [];
}
function analysisHTML(d) {
  const a = buildAnalysis(d);
  const li = (cls, t, m, extra = "") => `<li class="${cls}"><div class="t">${t}</div><div class="m">${m}</div>${extra}</li>`;
  let h = `<div class="an-summary">${a.summary.map(s => `<p>${s}</p>`).join("")}</div>`;
  h += `<h4>${T("h_strengths")}</h4>`;
  h += a.strengths.length ? `<ul class="an-list">${a.strengths.map(({ it, above }) => li("good", esc(it.name),
    T("line_strength", fmt(it.value), rangeExpected(it.ind), fmt(+it.ind.peso), above ? fmt(d.medians[it.ind.codigo]) : ""))).join("")}</ul>`
    : `<p class="muted">${T("no_strengths")}</p>`;
  h += `<h4>${T("h_priorities")}</h4>`;
  if (!a.priorities.length) h += `<p class="muted">${T("all_good")}</p>`;
  else h += `<ul class="an-list">${a.priorities.map(it => {
    const gap = gapText(it);
    const tips = tipsFor(it.ind.codigo).slice(0, 2);
    const st = it.status === "warn" ? T("st_warn") : it.status === "bad" ? T("st_bad") : T("st_none");
    return li(it.status === "none" ? "bad" : it.status, `${esc(it.name)} <span class="muted">· ${T("recover", fmt(it.lost, 2))}</span>`,
      `${T("line_prio", fmt(it.value), st, rangeExpected(it.ind), rangeAccepted(it.ind))}${gap ? `<br><b>${esc(gap)}</b>` : ""}`,
      tips.length ? `<ul>${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : "");
  }).join("")}</ul>`;
  if (a.others.length) {
    h += `<h4>${T("h_others")}</h4><ul class="an-list">${a.others.map(it => li(it.status === "none" ? "bad" : it.status, esc(it.name),
      `${T("line_other", fmt(it.value), rangeExpected(it.ind), T("recover", fmt(it.lost, 2)))}${gapText(it) ? " · " + esc(gapText(it)) : ""}`)).join("")}</ul>`;
  }
  if (a.manualMissing.length) {
    h += `<h4>${T("h_missing")}</h4><ul class="an-list">${a.manualMissing.map(it => li("", esc(it.name),
      T("line_missing", fmt(+it.ind.peso)))).join("")}</ul>`;
  }
  return { html: h, short: a.priorities.length ? T("short_top", a.priorities[0].name) : T("short_good") };
}

/* ------------------------------------------------------------ tema */
function applyTheme() {
  const t = S.cfg?.theme || "auto";
  const dark = t === "dark" || (t === "auto" && S.themeMQ.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const icons = {
    auto: '<path d="M12 3a9 9 0 1 0 0 18z" fill="currentColor"/><circle cx="12" cy="12" r="9"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    dark: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  };
  $("#themeIcon").innerHTML = icons[t];
  $("#btnTheme").title = T("theme_title")[t];
}
async function setTheme(t) {
  S.cfg.theme = t; applyTheme();
  try { await api("/api/theme", { theme: t }); } catch (e) { /* ignora */ }
}

/* ------------------------------------------------------------ meses */
function monthOptions() {
  const out = [];
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  for (let i = 0; i < 24; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() - 1);
  }
  S.runs.forEach(r => { if (!out.includes(r)) out.push(r); });
  return out.sort().reverse();
}
function fillMonthSelect(sel, value) {
  sel.innerHTML = monthOptions().map(p => `<option value="${p}" ${p === value ? "selected" : ""}>${periodLabel(p)}${S.runs.includes(p) ? "  ✓" : ""}</option>`).join("");
}

/* ------------------------------------------------------------ render */
function render() {
  fillMonthSelect($("#monthSelect"), S.period);
  const docs = computeAll();
  $("#btnPdf").disabled = !docs.length;
  $("#runInfo").textContent = S.run?.fetched_at ? T("fetched_at", S.run.fetched_at.split(" ")[0].split("-").reverse().join("/"), S.run.fetched_at.split(" ")[1]) : "";
  renderSidebar(docs);
  if (!docs.length) return renderEmpty();
  if (S.view === "overview") renderOverview(docs);
  else {
    const d = docs.find(x => x.raw === S.view);
    if (d) renderDoctor(d); else { S.view = "overview"; renderOverview(docs); }
  }
}
function renderSidebar(docs) {
  const sb = $("#sidebar");
  if (!docs.length) { sb.innerHTML = `<div class="side-label">${T("doctors")}</div><p class="muted" style="padding:0 10px;font-size:13px">${T("no_data_for", esc(periodLabel(S.period)))}</p>`; return; }
  sb.innerHTML = `
    <button class="side-item ${S.view === "overview" ? "active" : ""}" data-view="overview">
      <span class="avatar"><svg viewBox="0 0 24 24" style="width:15px;height:15px"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></span>
      <span class="nm">${T("overview")}</span></button>
    <div class="side-label">${T("doctors_n", docs.length)}</div>
    ${docs.map(d => `<button class="side-item ${S.view === d.raw ? "active" : ""}" data-view="${esc(d.raw)}">
      <span class="avatar">${esc(initials(d.name))}</span><span class="nm">${esc(d.name)}</span>
      <span class="pill ${band(d.ide)}">${fmt(d.ide, 1)}</span></button>`).join("")}`;
  $$(".side-item", sb).forEach(b => b.onclick = () => { S.view = b.dataset.view; render(); $("#main").scrollTop = 0; });
}
function renderEmpty() {
  $("#main").innerHTML = `
    <div class="card empty">
      <div class="big-icon"><svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></div>
      <h2>${T("empty_title", esc(periodLabel(S.period)))}</h2>
      <p>${T("empty_text")}</p>
      <button class="btn primary" id="emptyFetch">${T("empty_btn", esc(periodLabel(S.period)))}</button>
    </div>`;
  $("#emptyFetch").onclick = openFetch;
}
function ideChartSVG(docs) {
  const rows = [...docs].sort((a, b) => b.ide - a.ide);
  const W = 860, left = 190, right = 64, rowH = 34, barH = 16, top = 26, bottom = 46;
  const H = top + rows.length * rowH + bottom;
  const max = rows[0]?.maxIde || 100;
  const x = v => left + (W - left - right) * Math.max(0, Math.min(v, max)) / max;
  let g = `<g class="grid">${[0, 25, 50, 75, 100].map(v => `<line x1="${x(v)}" x2="${x(v)}" y1="${top - 6}" y2="${H - bottom}"/>`).join("")}</g>`;
  g += `<g class="axis">${[0, 25, 50, 75, 100].filter(v => Math.abs(x(v) - x(S.usf.ide)) > 40 || true).map(v => `<text x="${x(v)}" y="${H - bottom + 16}" text-anchor="middle">${v}</text>`).join("")}</g>`;
  rows.forEach((d, i) => {
    const y = top + i * rowH + (rowH - barH) / 2;
    const w = Math.max(0, x(d.ide) - left);
    const r = Math.min(4, w / 2);
    const path = w > 0 ? `M${left},${y} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${barH - 2 * r} a${r},${r} 0 0 1 -${r},${r} h-${w - r} z` : "";
    const adj = d.missingCount ? `<rect class="bar-adj" x="${left}" y="${y}" width="${Math.max(0, x(d.ideAdj) - left)}" height="${barH}" rx="4"/>` : "";
    const lab = d.missingCount ? Math.max(x(d.ide), x(d.ideAdj)) : x(d.ide);
    g += `<g class="row" data-i="${i}">
      <rect class="hit" x="0" y="${top + i * rowH}" width="${W}" height="${rowH}"/>
      <text class="name" x="${left - 12}" y="${y + barH / 2 + 4.5}" text-anchor="end">${esc(d.name)}</text>
      ${adj}<path class="bar" d="${path}"/>
      <text class="val" x="${lab + 8}" y="${y + barH / 2 + 4.5}">${fmt(d.ide, 1)}</text></g>`;
  });
  const refs = [[50, "50", "ref"], [90, "90", "ref"]];
  refs.forEach(([v, l, c]) => { g += `<line class="${c}" x1="${x(v)}" x2="${x(v)}" y1="${top - 6}" y2="${H - bottom}"/><text class="ref-txt" x="${x(v)}" y="${top - 10}" text-anchor="middle">${l}</text>`; });
  g += `<line class="ref-mean" x1="${x(S.usf.ide)}" x2="${x(S.usf.ide)}" y1="${top - 6}" y2="${H - bottom}"/>
    <text class="ref-txt mean" x="${x(S.usf.ide)}" y="${H - 4}" text-anchor="middle">${T("usf_mean", fmt(S.usf.ide, 1))}</text>`;
  return { svg: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${T("chart_aria")}">${g}</svg>`, rows };
}
function bindChartTips(el, rows) {
  const tip = $("#tip");
  $$("g.row", el).forEach(gr => {
    const d = rows[+gr.dataset.i];
    gr.addEventListener("mousemove", e => {
      tip.innerHTML = `<b>${esc(d.name)}</b>
        <div class="r"><span>IDE</span><span>${fmt(d.ide, 1)}</span></div>
        ${d.missingCount ? `<div class="r"><span>${T("tip_without", d.missingCount)}</span><span>${fmt(d.ideAdj, 1)}</span></div>` : ""}
        <div class="r"><span>${T("tip_diff")}</span><span>${d.ide >= d.usfIde ? "+" : "−"}${fmt(Math.abs(d.ide - d.usfIde), 1)}</span></div>
        <div class="r"><span>${T("tip_rank")}</span><span>${T("rank_of", d.rank, d.n)}</span></div>`;
      tip.classList.remove("hidden");
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.min(window.innerWidth - tw - 12, e.clientX + 14) + "px";
      tip.style.top = Math.min(window.innerHeight - th - 12, e.clientY + 14) + "px";
    });
    gr.addEventListener("mouseleave", () => tip.classList.add("hidden"));
    gr.addEventListener("click", () => { tip.classList.add("hidden"); S.view = d.raw; render(); $("#main").scrollTop = 0; });
  });
}
function renderOverview(docs) {
  const byIde = [...docs].sort((a, b) => b.ide - a.ide);
  const best = byIde[0];
  const n90 = docs.filter(d => d.ide >= 90).length;
  const anyMissing = docs.some(d => d.missingCount);
  const chart = ideChartSVG(docs);
  let h = `<div class="page-head"><div><h1>${T("overview")}</h1><div class="sub">${T("ov_sub", esc(periodLabel(S.period)), docs.length)}</div></div></div>
  <div class="grid kpis">
    <div class="card kpi"><div class="lbl">${T("kpi_usf")} <span class="info-i" title="${esc(T("kpi_usf_info"))}">i</span></div><div class="val">${fmt(S.usf.ide, 1)}</div><div class="hint">${anyMissing ? T("kpi_adj", fmt(S.usf.ideAdj, 1)) : T("kpi_median", fmt(S.usf.median, 1))}</div></div>
    <div class="card kpi"><div class="lbl">${T("kpi_best")}</div><div class="val">${fmt(best.ide, 1)}</div><div class="hint">${esc(best.name)}</div></div>
    <div class="card kpi"><div class="lbl">${T("kpi_n90")}</div><div class="val">${n90}</div><div class="hint">${T("of_n", docs.length)}</div></div>
    <div class="card kpi"><div class="lbl">${T("kpi_comp")}</div><div class="val">${money(S.usf.inc.medicos)}</div><div class="hint">${T("kpi_comp_hint", money(S.usf.inc.enfermeiros), money(S.usf.inc.administrativos))}</div></div>
  </div>
  <div class="card card-pad">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px;flex-wrap:wrap">
      <h3>${T("chart_title")}</h3>
      <div class="chart-legend"><span><i class="bar"></i>${T("leg_ide")}</span>${anyMissing ? `<span><i class="adj"></i>${T("leg_adj")}</span>` : ""}<span><i class="mean"></i>${T("leg_mean")}</span><span><i class="ref"></i>${T("leg_ref")}</span></div>
    </div>
    <div class="chart" id="ideChart">${chart.svg}</div>
  </div>
  <div class="card" style="margin-top:16px"><div class="table-wrap"><table>
    <thead><tr><th>#</th><th>${T("th_doctor")}</th><th class="num">IDE</th><th style="width:24%"></th><th class="num">${T("th_diff")}</th>${anyMissing ? `<th class="num">${T("th_adj")}</th>` : ""}<th>${T("th_inds")}</th></tr></thead>
    <tbody>${byIde.map(d => `<tr class="clickable" data-view="${esc(d.raw)}">
      <td class="muted">${d.rank}</td><td><b>${esc(d.name)}</b></td>
      <td class="num"><span class="pill ${band(d.ide)}">${fmt(d.ide, 1)}</span></td>
      <td><div class="ide-bar"><i class="${band(d.ide)}" style="width:${Math.min(100, d.ide / d.maxIde * 100)}%"></i></div></td>
      <td class="num"><span class="delta ${d.ide >= S.usf.ide ? "pos" : "neg"}">${d.ide >= S.usf.ide ? "+" : "−"}${fmt(Math.abs(d.ide - S.usf.ide), 1)}</span></td>
      ${anyMissing ? `<td class="num muted">${d.missingCount ? fmt(d.ideAdj, 1) : "—"}</td>` : ""}
      <td><span class="counts"><span class="g" title="${T("c_good")}">${d.counts.good}</span><span class="y" title="${T("c_warn")}">${d.counts.warn}</span><span class="r" title="${T("c_bad")}">${d.counts.bad}</span>${d.counts.none ? `<span class="n" title="${T("c_none")}">${d.counts.none}</span>` : ""}</span></td></tr>`).join("")}</tbody>
  </table></div></div>
  <p class="muted" style="font-size:12px;margin:8px 2px 0">${T("comp_note")}</p>
  <div class="card card-pad" style="margin-top:16px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap">
      <h3>${T("map_title")}</h3>
      <div class="legend"><span><i class="g"></i>${T("leg_exp")}</span><span><i class="y"></i>${T("leg_acc")}</span><span><i class="r"></i>${T("leg_out")}</span><span><i class="n"></i>${T("leg_noval")}</span></div>
    </div>
    <div class="table-wrap"><table class="heat"><thead><tr><th>${T("th_indicator")}</th><th class="num">${T("th_weight")}</th><th>${T("th_expected")}</th>
      ${byIde.map(d => `<th class="doc">${esc(shortName(d.name))}</th>`).join("")}<th class="doc">${T("th_median")}</th></tr></thead><tbody>`;
  let lastDim = null;
  S.cfg.indicators.forEach((ind, k) => {
    if (ind.dimensao !== lastDim) { lastDim = ind.dimensao; h += `<tr class="dim-row"><td colspan="${byIde.length + 4}">${esc(window.I18N.dim(ind.dimensao))}</td></tr>`; }
    const nm = byIde[0].items[k].name;
    h += `<tr><td>${codeHTML(ind.codigo, false)}<span class="ind-name">${esc(nm)}</span>${ind.manual ? `<span class="tag-manual">${T("tag_manual")}</span>` : ""}</td>
      <td class="num">${fmt(+ind.peso)}</td><td class="range">${rangeExpected(ind)}</td>
      ${byIde.map(d => { const it = d.items[k]; return `<td class="cell ${it.status}">${it.value === null ? "—" : fmt(it.value, it.value >= 100 ? 0 : it.value >= 10 ? 1 : 2)}</td>`; }).join("")}
      <td class="cell none">${fmt(docs[0].medians[ind.codigo], 1)}</td></tr>`;
  });
  h += `</tbody></table></div></div>`;
  $("#main").innerHTML = h;
  $$("tr.clickable").forEach(r => r.onclick = () => { S.view = r.dataset.view; render(); $("#main").scrollTop = 0; });
  bindChartTips($("#ideChart"), chart.rows);
}

function ringSVG(d) {
  const r = 52, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, d.ide / (d.maxIde || 100)));
  return `<div class="ring"><svg viewBox="0 0 128 128"><circle class="track" cx="64" cy="64" r="${r}"/>
    <circle class="${band(d.ide)}" cx="64" cy="64" r="${r}" stroke-dasharray="${c * p} ${c}" stroke-linecap="round"/></svg>
    <div class="lbl"><div><b>${fmt(d.ide, 1)}</b><span>${T("ring_lbl", fmt(d.maxIde, 0))}</span></div></div></div>`;
}
function doctorHeroHTML(d) {
  const adj = d.missingCount ? `<div class="adj-note"><i class="info-i" title="${esc(T("adj_info"))}">i</i> ${T("adj_note", d.missingCount, fmt(d.ideAdj, 1))}</div>` : "";
  const diff = d.ide - d.usfIde;
  return `<div class="card card-pad doc-hero">
    <div class="ring-wrap">${ringSVG(d)}${adj}</div>
    <div class="dims">${d.dims.map(x => `<div class="dim"><span>${esc(window.I18N.dim(x.name))}</span><div class="bar"><i style="width:${x.max ? x.pts / x.max * 100 : 0}%"></i></div><span class="pts">${fmt(x.pts, 1)} / ${fmt(x.max, 1)}</span></div>`).join("")}</div>
    <div class="incent usf-box">
      <div class="row"><span>${T("usf_ide")}</span><b>${fmt(d.usfIde, 1)} <span class="delta ${diff >= 0 ? "pos" : "neg"}" style="font-size:12px">(${diff >= 0 ? "+" : "−"}${fmt(Math.abs(diff), 1)})</span></b></div>
      <div class="ttl">${T("comp_title")}</div>
      <div class="row"><span>${T("prof_medicos")}</span><b>${money(d.incentives.medicos)}</b></div>
      <div class="row"><span>${T("prof_enfermeiros")}</span><b>${money(d.incentives.enfermeiros)}</b></div>
      <div class="row"><span>${T("prof_administrativos")}</span><b>${money(d.incentives.administrativos)}</b></div>
    </div></div>`;
}
/* Ficha do indicador no BI-CSP: o número do meio do código é o id (2013.095.01 → 95) */
const BI_URL = "https://sdm.min-saude.pt/bi.aspx?id=";
function biId(code) {
  const m = /^\d{4}\.(\d{1,4})\.\d{2}/.exec(String(code || ""));
  return m ? parseInt(m[1], 10) : null;
}
function codeHTML(code, printable) {
  const id = biId(code);
  if (!id) return `<span class="ind-code">${esc(code)}</span>`;
  if (printable) return `<a class="ind-code" href="${BI_URL}${id}">${esc(code)}</a>`;
  return `<a class="ind-code bi-link" href="#" data-bi="${id}" title="${esc(T("bi_open"))}">${esc(code)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`;
}
function indicatorTableHTML(d, printable) {
  let h = `<table><thead><tr><th>${T("th_indicator")}</th><th class="num">${T("th_result")}</th><th>${T("th_expected")}</th><th>${T("th_acceptable")}</th><th class="num">${T("th_score")}</th><th class="num">${T("th_weight")}</th><th class="num">${T("th_points")}</th></tr></thead><tbody>`;
  let lastDim = null;
  d.items.forEach((it, k) => {
    if (it.ind.dimensao !== lastDim) {
      lastDim = it.ind.dimensao;
      const dm = d.dims.find(x => x.name === lastDim);
      h += `<tr class="dim-row"><td colspan="7">${esc(window.I18N.dim(lastDim))}<span class="dim-pts">${fmt(dm.pts, 1)} / ${fmt(dm.max, 1)} ${T("pts")}</span></td></tr>`;
    }
    let res;
    if (it.ind.manual && !printable) {
      res = `<input class="manual-input" data-k="${k}" value="${it.source === "manual" ? esc(String(it.value).replace(".", ",")) : ""}" placeholder="${it.value === null ? T("ph_enter") : esc(fmt(it.value))}">`;
      if (it.value !== null) res += ` <span class="chip ${it.status}" style="min-width:0">●</span>`;
    } else {
      res = `<span class="chip ${it.status}">${it.value === null ? T("no_value") : fmt(it.value)}</span>`;
    }
    const sc = it.ratio * 2;
    const unitNote = it.row?.unidade && it.source !== "manual" ? `<span class="unit-note">${esc(T("unit_note", it.row.periodo))}</span>` : "";
    h += `<tr><td>${codeHTML(it.ind.codigo, printable)}<span class="ind-name">${esc(it.name)}</span>${it.ind.manual ? `<span class="tag-manual">${T("tag_manual")}</span>` : ""}${unitNote}</td>
      <td class="num">${res}</td><td class="range">${rangeExpected(it.ind)}</td><td class="range">${rangeAccepted(it.ind)}</td>
      <td class="num"><span class="score-bar"><i style="width:${it.ratio * 100}%"></i></span>${fmt(sc, 2)}</td>
      <td class="num">${fmt(+it.ind.peso)}</td><td class="num"><b>${fmt(it.points, 2)}</b></td></tr>`;
  });
  return h + `</tbody></table>`;
}
function renderDoctor(d) {
  const an = analysisHTML(d);
  $("#main").innerHTML = `
    <div class="page-head"><div><h1>${esc(d.name)}</h1><div class="sub">${T("doc_sub", esc(periodLabel(S.period)), d.rank, d.n, d.counts.good, d.counts.warn, d.counts.bad, d.counts.none)}</div></div>
      <button class="btn" id="pdfOne"><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/></svg>${T("pdf_one")}</button></div>
    ${doctorHeroHTML(d)}
    <details class="card analysis" id="anBox" ${S.analysisOpen ? "open" : ""}>
      <summary><svg class="chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>${T("analysis_title")} <span class="sumtxt">· ${esc(an.short)}</span></summary>
      <div class="analysis-body">${an.html}</div>
    </details>
    <div class="card" style="margin-top:16px"><div class="table-wrap">${indicatorTableHTML(d, false)}</div></div>
    <p class="muted" style="font-size:12px;margin-top:10px">${T("manual_note")}</p>`;
  $("#anBox").addEventListener("toggle", e => { S.analysisOpen = e.target.open; });
  $("#pdfOne").onclick = () => exportPdf([d], false);
  $$(".manual-input").forEach(inp => {
    inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
    inp.addEventListener("change", () => {
      const it = d.items[+inp.dataset.k];
      const v = parseNum(inp.value);
      if (inp.value.trim() && v === null) { toast(T("invalid_value")); return; }
      S.run.manual = S.run.manual || {};
      const m = S.run.manual[d.raw] = S.run.manual[d.raw] || {};
      if (v === null) delete m[it.ind.codigo]; else m[it.ind.codigo] = v;
      saveManual();
      const y = $("#main").scrollTop; render(); $("#main").scrollTop = y;
    });
  });
}
let _saveT;
function saveManual() {
  clearTimeout(_saveT);
  _saveT = setTimeout(() => api("/api/manual", { period: S.period, manual: S.run.manual }).catch(e => toast(T("save_fail", e.message))), 300);
}

/* ------------------------------------------------------------ PDF */
let _pdfCss = null;
async function buildPdfHtml(list, includeCover) {
  const all = computeAll();
  if (!_pdfCss) _pdfCss = await (await fetch("/static/app.css")).text();
  const css = _pdfCss;
  const now = new Date();
  const stamp = `${now.toLocaleDateString(LOC())} ${now.toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit" })}`;
  const ranked = [...all].sort((a, b) => b.ide - a.ide);
  let body = "";
  if (includeCover) {
    body += `<section class="cover"><h1>${T("pdf_title")}</h1><div class="sub">${T("pdf_sub", esc(periodLabel(S.period)), stamp)}</div>
      <div class="grid kpis" style="margin-top:16px">
        <div class="card kpi"><div class="lbl">${T("pdf_kpi_usf")}</div><div class="val">${fmt(S.usf.ide, 1)}</div><div class="hint">${T("kpi_median", fmt(S.usf.median, 1))}</div></div>
        ${["medicos", "enfermeiros", "administrativos"].map(k => `<div class="card kpi"><div class="lbl">${T("per_month", T("prof_" + k))}</div><div class="val">${money(S.usf.inc[k])}</div><div class="hint">${T("max_x", money(S.cfg.incentives[k]))}</div></div>`).join("")}
      </div>
      <div class="card card-pad chart" style="margin-top:12px"><h3 style="margin-bottom:6px">${T("chart_title")}</h3>${ideChartSVG(all).svg}</div>
      <table style="margin-top:14px"><thead><tr><th>#</th><th>${T("th_doctor")}</th><th class="num">IDE</th><th class="num">${T("th_diff")}</th><th class="num">${T("th_adj")}</th><th>${T("th_inds")}</th></tr></thead><tbody>
      ${ranked.map(d => `<tr><td>${d.rank}</td><td><b>${esc(d.name)}</b></td><td class="num"><span class="pill ${band(d.ide)}">${fmt(d.ide, 1)}</span></td>
        <td class="num">${d.ide >= S.usf.ide ? "+" : "−"}${fmt(Math.abs(d.ide - S.usf.ide), 1)}</td><td class="num">${d.missingCount ? fmt(d.ideAdj, 1) : "—"}</td>
        <td><span class="counts"><span class="g">${d.counts.good}</span><span class="y">${d.counts.warn}</span><span class="r">${d.counts.bad}</span>${d.counts.none ? `<span class="n">${d.counts.none}</span>` : ""}</span></td></tr>`).join("")}
      </tbody></table>
      <p class="muted" style="margin-top:12px">${T("pdf_note")}</p></section>`;
  }
  list.forEach((d, i) => {
    const pb = includeCover || i > 0 ? "pb" : "";
    body += `<section class="doc ${pb}">
      <div class="page-head"><div><h1>${esc(d.name)}</h1><div class="sub">${T("pdf_doc_sub", esc(periodLabel(S.period)), d.rank, d.n, stamp)}</div></div></div>
      ${doctorHeroHTML(d)}
      <div class="card card-pad" style="margin-top:12px"><h3>${T("analysis_title")}</h3>${analysisHTML(d).html}</div>
      <div class="card pb-soft" style="margin-top:12px">${indicatorTableHTML(d, true)}</div></section>`;
  });
  return `<!DOCTYPE html><html lang="${window.I18N.lang === "en" ? "en" : "pt-PT"}" data-theme="light"><head><meta charset="utf-8"><title>IDE ${S.period}</title>
      <style>${css}
      @page { size: A4; margin: 11mm 10mm; }
      html, body { height: auto; background: #fff; }
      body { font-size: 11px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .card { box-shadow: none; break-inside: auto; }
      th { position: static; }
      tr, .an-list li, .dim { break-inside: avoid; }
      .pb { break-before: page; }
      .page-head { margin-bottom: 10px; } .page-head h1 { font-size: 20px; }
      .doc-hero { grid-template-columns: auto 1fr auto !important; gap: 18px; padding: 12px 14px; }
      .incent { grid-column: auto !important; }
      .ind-code { display: inline; margin-right: 6px; font-size: 9px; }
      .score-bar { width: 30px; }
      .tag-manual { font-size: 8px; padding: 0 4px; }
      .an-list > li { padding: 6px 9px; } .an-list ul { margin-top: 3px; font-size: 11px; } .an-list .m { font-size: 11px; }
      .an-summary p { margin: 4px 0; }
      td { padding: 3px 7px; } .dim-row td { padding: 4px 7px; font-size: 11px; }
      .ring, .ring svg { width: 104px; height: 104px; } .ring .lbl b { font-size: 24px; }
      .dim { grid-template-columns: 150px 1fr 64px; font-size: 11px; }
      .incent { min-width: 170px; } .incent .row { padding: 5px 9px; }
      th { padding: 5px 7px; } .chip { min-width: 58px; padding: 0 6px; }
      .an-list li { padding: 7px 10px; } .analysis-body h4, .card h3 + .an-summary { margin-top: 10px; }
      .card-pad h4 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
      .cover h1 { font-size: 26px; } .cover .sub { color: var(--muted); }
      .cover .kpis { grid-template-columns: repeat(4, 1fr); } .cover .kpi .val { font-size: 20px; }
      .chart .name { font-size: 12px; }
      </style></head><body>${body}</body></html>`;
}
function pdfName(list, includeCover) {
  if (includeCover && list.length === 0) return `IDE ${S.period} - ${T("fn_overview")}.pdf`;
  if (list.length === 1 && !includeCover) return `IDE ${S.period} - ${list[0].name}.pdf`;
  const n = computeAll().length;
  if (list.length === n) return `IDE ${S.period} - ${T("fn_all")}.pdf`;
  return `IDE ${S.period} - ${T("fn_n", list.length)}.pdf`;
}
/* Plano B: se o Edge não conseguir criar o PDF sozinho, abre a janela de impressão
   (destino "Guardar como PDF") com o mesmo relatório. */
function printFallback(html) {
  document.getElementById("printFrame")?.remove();
  const f = document.createElement("iframe");
  f.id = "printFrame";
  f.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0";
  f.onload = () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast(T("t_pdf_err", e.message), 6000); } }, 400);
  f.srcdoc = html;
  document.body.appendChild(f);
  toast(T("t_print_fallback"), 9000);
}
/* Um único PDF (pergunta onde guardar) */
async function exportPdf(list, includeCover) {
  toast(T("t_pdf_prep"), 60000);
  try {
    const html = await buildPdfHtml(list, includeCover);
    const r = await api("/api/pdf", { html, filename: pdfName(list, includeCover) });
    if (r.engine_failed) return printFallback(html);
    if (r.cancelled) toast(T("t_cancel"));
    else toast(T("t_pdf_saved", r.path), 5000);
  } catch (e) {
    toast(T("t_pdf_err", e.message), 6000);
  }
}
/* Um PDF por médico (pergunta a pasta) */
async function exportPdfMulti(list, includeCover) {
  toast(T("t_multi_prep"), 120000);
  try {
    const files = [];
    if (includeCover) files.push({ html: await buildPdfHtml([], true), filename: pdfName([], true) });
    for (const d of list) files.push({ html: await buildPdfHtml([d], false), filename: `IDE ${S.period} - ${d.name}.pdf` });
    const r = await api("/api/pdf_multi", { files });
    if (r.engine_failed) return printFallback(await buildPdfHtml(list, includeCover));
    if (r.cancelled) toast(T("t_cancel"));
    else toast(T("t_multi_saved", r.count, r.path), 6000);
  } catch (e) {
    toast(T("t_multi_err", e.message), 6000);
  }
}
/* Escolher o que exportar */
function openExportDialog() {
  const docs = [...computeAll()].sort((a, b) => b.ide - a.ide);
  if (!docs.length) return;
  const body = $("#exportBody");
  body.innerHTML = `
    <h2>${T("exp_title")}</h2>
    <p class="muted" style="margin:0">${T("exp_text", esc(periodLabel(S.period)))}</p>
    <label class="check exp-item"><input type="checkbox" id="expCover" checked> <b>${T("exp_cover")}</b> <span class="muted">${T("exp_cover_hint")}</span></label>
    <div class="exp-head"><span class="muted">${T("doctors")}</span><span><a href="#" id="expAll">${T("exp_all")}</a> · <a href="#" id="expNone">${T("exp_none")}</a></span></div>
    <div class="exp-list">${docs.map(d => `<label class="check exp-item"><input type="checkbox" data-doc="${esc(d.raw)}" checked> ${esc(d.name)} <span class="pill ${band(d.ide)}" style="margin-left:auto">${fmt(d.ide, 1)}</span></label>`).join("")}</div>
    <div class="exp-mode">
      <label class="check"><input type="radio" name="expMode" value="one" checked> ${T("exp_one")}</label>
      <label class="check"><input type="radio" name="expMode" value="many"> ${T("exp_many")}</label>
    </div>
    <p id="expErr" class="error hidden"></p>
    <div class="dlg-actions"><button class="btn" id="expCancel">${T("cancel")}</button><button class="btn primary" id="expGo">${T("exp_go")}</button></div>`;
  const setAll = v => $$("[data-doc]", body).forEach(c => c.checked = v);
  $("#expAll").onclick = e => { e.preventDefault(); setAll(true); };
  $("#expNone").onclick = e => { e.preventDefault(); setAll(false); };
  $("#expCancel").onclick = () => $("#dlgExport").close();
  $("#expGo").onclick = () => {
    const sel = $$("[data-doc]:checked", body).map(c => docs.find(d => d.raw === c.dataset.doc));
    const cover = $("#expCover").checked;
    const many = body.querySelector('input[name="expMode"]:checked').value === "many";
    if (!sel.length && !cover) { const e = $("#expErr"); e.textContent = T("exp_err"); e.classList.remove("hidden"); return; }
    $("#dlgExport").close();
    if (many) exportPdfMulti(sel, cover); else exportPdf(sel, cover);
  };
  $("#dlgExport").showModal();
}

/* ------------------------------------------------------------ obter dados */
function openFetch() {
  const dlg = $("#dlgFetch");
  fillMonthSelect($("#fMonth"), S.period);
  $("#fUser").value = S.savedUser || "";
  $("#fPass").value = "";
  $("#savedPassNote").classList.toggle("hidden", !S.hasSavedPass);
  $("#fRemember").checked = S.hasSavedPass;
  $("#fetchError").classList.add("hidden");
  $("#fMonth").onchange = () => { const r = $("input[name=fMode][value=single]"); if (r) r.checked = true; };
  dlg.showModal();
  ($("#fUser").value ? $("#fPass") : $("#fUser")).focus();
}
async function startFetch(e) {
  e.preventDefault();
  const user = $("#fUser").value.trim(), password = $("#fPass").value, period = $("#fMonth").value;
  const mode = ($("input[name=fMode]:checked")?.value) || "auto";
  const err = $("#fetchError");
  if (!user || (!password && !S.hasSavedPass)) { err.textContent = T("need_login"); err.classList.remove("hidden"); return; }
  try {
    await api("/api/fetch", { user, password, period, mode, remember: $("#fRemember").checked, use_saved: !password && S.hasSavedPass });
  } catch (ex) { err.textContent = ex.message; err.classList.remove("hidden"); return; }
  S.savedUser = user; S.hasSavedPass = $("#fRemember").checked && (S.hasSavedPass || !!password);
  $("#dlgFetch").close();
  showProgress(period, mode);
}
function summaryHTML(list) {
  return (list || []).map(x => {
    const txt = x.status === "changed" ? T("st_changed", x.n) : x.status === "gave_up" ? T("st_gave_up", x.n)
      : x.status === "limit" ? T("st_limit", x.n) : x.status === "error" ? T("st_error", x.kind) : T("st_" + x.status);
    const lbl = ["gave_up", "limit", "year_start"].includes(x.status) ? "" : esc(periodLabel(x.period));
    return `<li><b>${lbl}</b><span class="st-${esc(x.status)}">${esc(txt)}</span></li>`;
  }).join("");
}
function showProgress(period, mode) {
  const dlg = $("#dlgProgress");
  const auto = mode === "auto";
  $("#progTitle").textContent = auto ? T("prog_auto") : T("prog_title", periodLabel(period));
  $("#progMsg").textContent = T("preparing");
  $("#progError").className = "error hidden";
  $("#progWarn").classList.add("hidden");
  $("#progSummary").classList.add("hidden"); $("#progSummary").innerHTML = "";
  $("#progClose").classList.add("hidden"); $("#progStop").classList.remove("hidden"); $("#progStop").disabled = false;
  $(".progress").classList.add("indet");
  $("#progBar").style.width = "0";
  if (!dlg.open) dlg.showModal();
  const poll = async () => {
    let st;
    try { st = await api("/api/progress"); } catch (e) { return setTimeout(poll, 1500); }
    const prefix = st.mode === "auto" && st.period_now ? periodLabel(st.period_now) + " · " : "";
    $("#progMsg").textContent = prefix + (st.msg || "");
    if (st.total) { $(".progress").classList.remove("indet"); $("#progBar").style.width = `${Math.round(st.done / st.total * 100)}%`; }
    if (st.running) return setTimeout(poll, 700);
    // terminou
    $("#progStop").classList.add("hidden"); $("#progClose").classList.remove("hidden");
    $(".progress").classList.remove("indet");
    await refreshState();
    if (st.latest) await loadPeriod(st.latest);
    if (st.summary?.length) { $("#progSummary").innerHTML = summaryHTML(st.summary); $("#progSummary").classList.remove("hidden"); }
    if (st.error) {
      $("#progTitle").textContent = st.summary?.some(x => x.status === "new" || x.status === "changed") ? T("prog_partial") : T("prog_fail");
      $("#progError").textContent = st.error;
      $("#progError").className = "error";
      $("#progMsg").textContent = "";
      return;
    }
    if (st.cancelled) { $("#progTitle").textContent = T("prog_stopped"); $("#progMsg").textContent = ""; return; }
    $("#progBar").style.width = "100%";
    if (st.avisos?.length) {
      $("#progWarn").textContent = st.avisos.join("\n"); $("#progWarn").classList.remove("hidden");
    }
    if (st.mode === "auto" || st.avisos?.length) {
      $("#progTitle").textContent = st.avisos?.length ? T("prog_warn") : T("prog_done");
      $("#progMsg").textContent = "";
      return;
    }
    dlg.close();
    toast(T("t_updated", periodLabel(period)));
  };
  poll();
}

/* ------------------------------------------------------------ definições (admin) */
function openSettings() {
  const body = $("#settingsBody");
  if (!S.admin) {
    body.innerHTML = `<h2>${T("settings")}</h2><p class="muted">${T("protected")}</p>
      <form id="admForm" style="display:grid;gap:12px;max-width:340px">
        <label class="field"><span>${T("user")}</span><input id="admUser" value="admin" autocomplete="off"></label>
        <label class="field"><span>${T("password")}</span><input id="admPass" type="password" autocomplete="off"></label>
        <p id="admErr" class="error hidden"></p>
        <div class="dlg-actions" style="justify-content:flex-start"><button class="btn primary" type="submit">${T("enter")}</button><button class="btn" type="button" id="admCancel">${T("cancel")}</button></div>
      </form>
      <hr style="border:0;border-top:1px solid var(--border);margin:8px 0">
      <h3>${T("appearance")}</h3>${themeOptsHTML()}${langOptsHTML()}`;
    $("#dlgSettings").showModal();
    $("#admPass").focus();
    bindThemeOpts(); bindLangOpts();
    $("#admCancel").onclick = () => $("#dlgSettings").close();
    $("#admForm").onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await api("/api/admin/login", { user: $("#admUser").value.trim(), password: $("#admPass").value });
        S.admin = r.session; openSettings();
      } catch (ex) { $("#admErr").textContent = ex.message; $("#admErr").classList.remove("hidden"); }
    };
    return;
  }
  const draft = JSON.parse(JSON.stringify(publicCfg(S.cfg)));
  let tab = "ind";
  const doctorNames = (S.run?.doctors || []).map(d => d.raw_name);
  const draw = () => {
    const tabs = ["ind", "inc", "names", "pdf", "sec"].map(k => [k, T("tabs")[k]]);
    let h = `<div style="display:flex;justify-content:space-between;align-items:center"><h2>${T("settings")}</h2><span class="muted" style="font-size:12px">${esc(T("created_by", window.IDE_VERSION, window.IDE_AUTHOR))}</span></div>
      <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${tab === k ? "active" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>`;
    if (tab === "ind") {
      const tot = draft.indicators.reduce((s, i) => s + (+i.peso || 0), 0);
      h += `<p class="muted" style="margin:0">${T("ind_help", fmt(tot, 1))}</p>
      <div class="settings-scroll"><table><thead><tr><th>${T("th_code")}</th><th>${T("th_desig")}</th><th>${T("th_dim")}</th><th class="num">${T("th_minacc")}</th><th class="num">${T("th_minexp")}</th><th class="num">${T("th_maxexp")}</th><th class="num">${T("th_maxacc")}</th><th class="num">${T("th_weight")}</th><th>${T("th_manual")}</th><th></th></tr></thead><tbody>
      ${draft.indicators.map((i, k) => `<tr data-k="${k}">
        <td><input class="wide" data-f="codigo" value="${esc(i.codigo)}" style="width:118px"></td>
        <td><input class="wide" data-f="nome" value="${esc(i.nome)}" style="min-width:230px"></td>
        <td><input class="wide" data-f="dimensao" value="${esc(i.dimensao)}" style="width:128px"></td>
        ${["min_aceit", "min_esper", "max_esper", "max_aceit", "peso"].map(f => `<td class="num"><input data-f="${f}" data-num="1" value="${esc(String(i[f]).replace(".", ","))}"></td>`).join("")}
        <td style="text-align:center"><input type="checkbox" data-f="manual" ${i.manual ? "checked" : ""}></td>
        <td><button class="icon-btn" data-del="${k}" title="${T("remove")}"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button></td></tr>`).join("")}
      </tbody></table></div>
      <div style="display:flex;gap:8px"><button class="btn small" id="addInd">${T("add_ind")}</button><button class="btn small danger" id="resetInd">${T("reset_ind")}</button></div>`;
    } else if (tab === "inc") {
      h += `<p class="muted" style="margin:0">${T("inc_help")}</p>
      <div class="form-grid">${["medicos", "enfermeiros", "administrativos"].map(k => [k, T("prof_" + k)]).map(([k, l]) =>
        `<label class="field"><span>${T("eur_month", l)}</span><input data-inc="${k}" value="${esc(String(draft.incentives[k]).replace(".", ","))}"></label>`).join("")}</div>`;
    } else if (tab === "names") {
      h += `<p class="muted" style="margin:0">${T("names_help")}</p>`;
      if (!doctorNames.length) h += `<p class="muted">${T("names_need")}</p>`;
      else h += `<div class="settings-scroll"><table><thead><tr><th>${T("th_in_mimuf")}</th><th>${T("th_display")}</th></tr></thead><tbody>
        ${doctorNames.map(n => `<tr><td>${esc(n)}</td><td><input class="wide" data-name="${esc(n)}" value="${esc(draft.name_overrides[n] || "")}" placeholder="${esc(prettyNameRaw(n))}"></td></tr>`).join("")}</tbody></table></div>`;
    } else if (tab === "pdf") {
      h += `<label class="field"><span>${T("pdf_dir")}</span>
        <div style="display:flex;gap:8px"><input id="pdfDir" value="${esc(draft.pdf_dir)}" style="flex:1"><button class="btn" id="pickDir" type="button">${T("choose")}</button><button class="btn" id="openDir" type="button">${T("open")}</button></div></label>
        <h3 style="margin-top:8px">${T("theme")}</h3>${themeOptsHTML()}${langOptsHTML()}`;
    } else if (tab === "sec") {
      h += `<p class="muted" style="margin:0">${T("sec_help")}</p>
        <div class="form-grid"><label class="field"><span>${T("new_pw")}</span><input id="newPw" type="password"></label>
        <label class="field"><span>${T("repeat")}</span><input id="newPw2" type="password"></label></div>
        <p class="muted" style="font-size:12px">${T("data_at", esc(S.dataDir || ""))}</p>`;
    }
    h += `<p id="setErr" class="error hidden"></p><div class="dlg-actions"><button class="btn" id="setCancel">${T("close")}</button><button class="btn primary" id="setSave">${T("save")}</button></div>`;
    body.innerHTML = h;
    // eventos
    $$(".tab", body).forEach(b => b.onclick = () => { collect(); tab = b.dataset.tab; draw(); });
    $$("[data-del]", body).forEach(b => b.onclick = () => { collect(); draft.indicators.splice(+b.dataset.del, 1); draw(); });
    $("#addInd")?.addEventListener("click", () => { collect(); draft.indicators.push({ codigo: "", nome: "", dimensao: draft.indicators.at(-1)?.dimensao || "", min_aceit: 0, min_esper: 0, max_esper: 100, max_aceit: 100, peso: 0, manual: false }); draw(); $(".settings-scroll", body).scrollTop = 1e6; });
    $("#resetInd")?.addEventListener("click", async () => {
      if (!confirm(T("confirm_reset"))) return;
      try { const r = await api("/api/admin/reset_indicators", {}, { "X-Admin": S.admin }); draft.indicators = r.config.indicators; S.cfg = r.config; draw(); render(); toast(T("t_reset")); }
      catch (e) { showErr(e.message); }
    });
    $("#pickDir")?.addEventListener("click", async () => {
      const r = await api("/api/choose_folder", {});
      if (r.ok && r.path) { $("#pdfDir").value = r.path; } else if (!r.ok) toast(T("t_type_path"));
    });
    $("#openDir")?.addEventListener("click", () => api("/api/open_pdf_dir", {}));
    bindThemeOpts(); bindLangOpts();
    $("#setCancel").onclick = () => $("#dlgSettings").close();
    $("#setSave").onclick = save;
  };
  const showErr = m => { const e = $("#setErr"); e.textContent = m; e.classList.remove("hidden"); };
  function collect() {
    $$("tr[data-k]", body).forEach(tr => {
      const i = draft.indicators[+tr.dataset.k];
      $$("[data-f]", tr).forEach(inp => {
        const f = inp.dataset.f;
        if (f === "manual") i.manual = inp.checked;
        else if (inp.dataset.num) { const v = parseNum(inp.value); i[f] = v === null ? 0 : v; }
        else i[f] = inp.value.trim();
      });
    });
    $$("[data-inc]", body).forEach(inp => { const v = parseNum(inp.value); if (v !== null) draft.incentives[inp.dataset.inc] = v; });
    $$("[data-name]", body).forEach(inp => { const v = inp.value.trim(); if (v) draft.name_overrides[inp.dataset.name] = v; else delete draft.name_overrides[inp.dataset.name]; });
    if ($("#pdfDir")) draft.pdf_dir = $("#pdfDir").value.trim();
  }
  async function save() {
    collect();
    const payload = { indicators: draft.indicators, incentives: draft.incentives, name_overrides: draft.name_overrides, pdf_dir: draft.pdf_dir };
    const bad = draft.indicators.find(i => !i.codigo || +i.min_aceit > +i.min_esper || +i.min_esper > +i.max_esper || +i.max_esper > +i.max_aceit);
    if (bad) return showErr(T("bad_ind", bad.codigo || T("no_code")));
    if ($("#newPw")?.value) {
      if ($("#newPw").value !== $("#newPw2").value) return showErr(T("pw_mismatch"));
      payload.new_password = $("#newPw").value;
    }
    try {
      const r = await api("/api/admin/save", payload, { "X-Admin": S.admin });
      S.cfg = { ...S.cfg, ...r.config };
      render(); toast(T("t_saved"));
      if (payload.new_password) { $("#newPw").value = ""; $("#newPw2").value = ""; }
    } catch (e) {
      if (e.status === 401) { S.admin = null; openSettings(); toast(e.message); } else showErr(e.message);
    }
  }
  draw();
  if (!$("#dlgSettings").open) $("#dlgSettings").showModal();
}
function publicCfg(cfg) { return { indicators: cfg.indicators, incentives: cfg.incentives, name_overrides: cfg.name_overrides || {}, pdf_dir: cfg.pdf_dir, theme: cfg.theme, lang: cfg.lang }; }
function prettyNameRaw(raw) { const ov = S.cfg.name_overrides; S.cfg.name_overrides = {}; const n = prettyName(raw); S.cfg.name_overrides = ov; return n; }
function themeOptsHTML() {
  const t = S.cfg.theme;
  return `<div class="theme-opts">${["auto", "light", "dark"].map(k => [k, T("theme_opt")[k]]).map(([k, l]) =>
    `<button type="button" class="theme-opt ${t === k ? "active" : ""}" data-theme-opt="${k}">${l}</button>`).join("")}</div>`;
}
function langOptsHTML() {
  const l = S.cfg.lang || "pt";
  return `<h3 style="margin-top:10px">${T("language")}</h3><div class="theme-opts">${[["pt", "Português (Portugal)"], ["en", "English"]].map(([k, n]) =>
    `<button type="button" class="theme-opt ${l === k ? "active" : ""}" data-lang-opt="${k}">${n}</button>`).join("")}</div>`;
}
function bindLangOpts() {
  $$("[data-lang-opt]").forEach(b => b.onclick = async () => {
    S.cfg.lang = b.dataset.langOpt;
    window.I18N.set(S.cfg.lang); window.I18N.applyStatic();
    try { await api("/api/lang", { lang: S.cfg.lang }); } catch (e) { /* ignora */ }
    applyTheme(); render(); openSettings();
  });
}
function bindThemeOpts() {
  $$("[data-theme-opt]").forEach(b => b.onclick = async () => {
    await setTheme(b.dataset.themeOpt);
    $$("[data-theme-opt]").forEach(x => x.classList.toggle("active", x.dataset.themeOpt === S.cfg.theme));
  });
}

/* ------------------------------------------------------------ carregamento */
async function refreshState() {
  const st = await api("/api/state");
  S.cfg = st.config; S.runs = st.runs; S.savedUser = st.saved_user; S.hasSavedPass = st.has_saved_pass; S.dataDir = st.data_dir;
  return st;
}
async function loadPeriod(p) {
  S.period = p;
  const r = await api("/api/run/" + p);
  S.run = r && r.doctors ? r : null;
  if (S.view !== "overview" && !(S.run?.doctors || []).some(d => d.raw_name === S.view)) S.view = "overview";
  render();
}

/* ------------------------------------------------------------ atualizações (GitHub) */
async function checkUpdate(manual) {
  let r;
  try { r = await api("/api/update/check" + (manual ? "?force=1" : "")); } catch (e) { if (manual) toast(T("upd_err_check"), 6000); return; }
  S.update = r;
  if (r.available) {
    $("#btnUpdateTxt").textContent = T("upd_btn", r.latest);
    $("#btnUpdate").classList.remove("hidden");
    if (manual) openUpdate();
  } else if (manual) {
    toast(r.error ? T("upd_err_check") : T("upd_none", window.IDE_VERSION), 6000);
  }
}
function openUpdate() {
  const r = S.update; if (!r) return;
  $("#updText").textContent = T("upd_text", window.IDE_VERSION, r.latest);
  $("#updNotes").textContent = r.notes || "";
  $("#updNotesWrap").classList.toggle("hidden", !r.notes);
  $("#updMsg").classList.add("hidden"); $("#updErr").classList.add("hidden");
  $("#updGo").disabled = false; $("#updLater").disabled = false;
  $("#dlgUpdate").showModal();
}
async function applyUpdate() {
  $("#updGo").disabled = true; $("#updLater").disabled = true;
  $("#updErr").classList.add("hidden");
  $("#updMsg").textContent = T("upd_dl"); $("#updMsg").classList.remove("hidden");
  let r;
  try { r = await api("/api/update/apply", {}); }
  catch (e) { r = { ok: false, error: e.message }; }
  if (!r.ok) {
    $("#updMsg").classList.add("hidden");
    const err = r.uptodate ? T("upd_none", window.IDE_VERSION) : (r.error || "") + (r.page || S.update?.page ? "\n" + T("upd_manual", r.page || S.update.page) : "");
    $("#updErr").textContent = err; $("#updErr").style.whiteSpace = "pre-line"; $("#updErr").classList.remove("hidden");
    $("#updLater").disabled = false;
    return;
  }
  $("#updMsg").textContent = T("upd_restart");
  // a versão nova arranca no mesmo endereço; quando responder, recarrega-se a página
  const started = Date.now();
  await new Promise(res => setTimeout(res, 2500));
  const tryReload = async () => {
    try {
      const x = await fetch("/api/state", { headers: { "X-Token": window.IDE_TOKEN }, cache: "no-store" });
      if (x.ok) { const j = await x.json(); if (j.version && j.version !== window.IDE_VERSION) return location.reload(); }
    } catch (e) {}
    if (Date.now() - started < 150000) setTimeout(tryReload, 1000);
    else { $("#updMsg").classList.add("hidden"); $("#updErr").textContent = T("upd_manual", S.update?.page || ""); $("#updErr").classList.remove("hidden"); $("#updLater").disabled = false; }
  };
  tryReload();
}

async function init() {
  const st = await refreshState();
  window.I18N.set(S.cfg.lang || "pt"); window.I18N.applyStatic();
  $("#verTxt").textContent = window.IDE_VERSION;
  applyTheme();
  S.themeMQ.addEventListener("change", applyTheme);
  const opts = monthOptions();
  S.period = S.runs[0] || opts[0];
  await loadPeriod(S.period);
  $("#monthSelect").onchange = e => loadPeriod(e.target.value);
  $("#btnFetch").onclick = openFetch;
  $("#fetchForm").addEventListener("submit", startFetch);
  $("#fetchCancel").onclick = () => $("#dlgFetch").close();
  $("#forgetPass").onclick = async e => { e.preventDefault(); await api("/api/forget", {}); S.hasSavedPass = false; $("#savedPassNote").classList.add("hidden"); $("#fRemember").checked = false; toast(T("t_forgot")); };
  $("#progClose").onclick = () => $("#dlgProgress").close();
  $("#progStop").onclick = () => { $("#progStop").disabled = true; api("/api/cancel", {}).catch(() => {}); };
  $("#btnPdf").onclick = openExportDialog;
  $("#btnSettings").onclick = openSettings;
  $("#authorBtn").onclick = () => $("#dlgAuthor").showModal();
  $("#authorClose").onclick = () => $("#dlgAuthor").close();
  $$("[data-social]").forEach(b => b.onclick = () => api("/api/open_link", { key: b.dataset.social }).catch(() => {}));
  $("#btnTheme").onclick = () => setTheme({ auto: "light", light: "dark", dark: "auto" }[S.cfg.theme || "auto"]);
  if (st.job?.running) showProgress(st.job.period, st.job.mode);
  $("#btnUpdate").onclick = openUpdate;
  // código do indicador → ficha no BI-CSP (abre no browser normal)
  document.addEventListener("click", ev => {
    const a = ev.target.closest && ev.target.closest("a[data-bi]");
    if (!a) return;
    ev.preventDefault();
    api("/api/open_bi", { id: +a.dataset.bi }).catch(() => {});
  });
  $("#checkUpd").onclick = () => checkUpdate(true);
  $("#updLater").onclick = () => $("#dlgUpdate").close();
  $("#updGo").onclick = applyUpdate;
  setTimeout(() => checkUpdate(false), 1500);
  // sinal de vida (o programa fecha quando a janela é fechada)
  const ping = () => fetch("/api/ping", { headers: { "X-Token": window.IDE_TOKEN } }).catch(() => {});
  ping(); setInterval(ping, 5000);
  window.addEventListener("pagehide", () => navigator.sendBeacon("/bye?t=" + encodeURIComponent(window.IDE_TOKEN)));
}
init().catch(e => { document.body.innerHTML = `<p style="padding:30px;font-family:sans-serif">${esc(T("init_err", e.message))}</p>`; });
