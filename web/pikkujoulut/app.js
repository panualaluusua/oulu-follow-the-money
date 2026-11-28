// Pikkujoulu-Rashomon: a fictional office-party mystery solved by Relate
// (embedded graph database, WebAssembly, :memory:) in the browser.
// Everything the page shows comes back from db.execute(); the right-hand
// "engine" panel logs every statement, its timings, rows and stats.
import { Graph, forceAtlas2 } from "../vendor/vendor.js";
import init, { RelateDb } from "../vendor/relate/relate.js";
import { STEPS, SUNDAY, QUESTIONS } from "./data.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMs = (v) => (v < 10 ? v.toFixed(2) : v.toFixed(1)).replace(".", ",");

let wasm = null, db = null, queries = 0, netBase = 0, loaded = false, busy = false;

// ---------- engine panel ----------
const KW = /\b(MATCH|OPTIONAL|WHERE|RETURN|WITH|UNWIND|AS|CREATE|MERGE|SET|DELETE|DETACH|ORDER|BY|DESC|ASC|LIMIT|AND|OR|NOT|IN|IS|NULL|CALL|YIELD|DISTINCT|PROFILE|EXPLAIN|all|size|range|collect|count|length|substring|toString|datetime|duration|labels|properties|type|id|nodes|relationships)\b/g;
function highlight(src) {
  const re = /('(?:[^'\\]|\\.)*')|(\$\w+)|(:[A-Za-zÅÄÖåäö_]+)|(\b[A-Za-z_]+\b)|([^'$:A-Za-z_]+|.)/g;
  let out = "", m;
  while ((m = re.exec(src))) {
    if (m[1]) out += `<span class="s">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="p">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="l">${esc(m[3])}</span>`;
    else if (m[4]) out += new RegExp(`^${KW.source}$`).test(m[4]) ? `<span class="k">${m[4]}</span>` : esc(m[4]);
    else out += esc(m[5]);
  }
  return out;
}

function fmtVal(v) {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) {
    if (v.length && v[0] && v[0].kind === "node" && v[1] && v[1].kind === "relationship") return fmtPath(v);
    return `[${v.map(fmtVal).join(", ")}]`;
  }
  if (typeof v === "object") {
    if (v.kind === "node") return `(:${v.labels.join(":")} ${nodeName(v)})`;
    if (v.kind === "relationship") return `[:${v.type}]`;
    return `{${Object.entries(v).map(([k, x]) => `${k}: ${fmtVal(x)}`).join(", ")}}`;
  }
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return v.slice(0, 16).replace("T", " ");
  return String(v);
}
function fmtPath(p) {
  let s = `(${nodeName(p[0])})`;
  for (let i = 1; i < p.length; i += 2) {
    const r = p[i], n = p[i + 1], fwd = r.start_node === p[i - 1].id;
    s += fwd ? `-[:${r.type}]->(${nodeName(n)})` : `<-[:${r.type}]-(${nodeName(n)})`;
  }
  return s;
}
const nodeName = (n) => n.properties.name ?? n.properties.id ?? n.properties.topic ?? n.id;

function summarizeParams(params) {
  if (!params) return "";
  return Object.entries(params).map(([k, v]) =>
    `<span class="p">$${esc(k)}</span> = ${Array.isArray(v) ? `[${v.length} riviä]` : esc(JSON.stringify(v))}`).join(" · ");
}

function statLine(r) {
  const st = r.stats || {}, bits = [];
  for (const [k, lbl] of [["nodes_created", "solmua luotu"], ["relationships_created", "suhdetta luotu"],
    ["nodes_deleted", "solmua poistettu"], ["relationships_deleted", "suhdetta poistettu"], ["properties_set", "ominaisuutta"]])
    if (st[k]) bits.push(`+${st[k]} ${lbl}`.replace("+", k.endsWith("deleted") ? "−" : "+"));
  return bits.join(" · ");
}

function logEntry({ label, cypher, params, r, ms, note }) {
  const log = $("#log");
  for (const old of log.querySelectorAll(".entry.new")) old.classList.remove("new");
  const el = document.createElement("div");
  el.className = "entry new" + (r && r.error ? " err" : "") + (r ? "" : " sys");
  const time = new Date().toLocaleTimeString("fi-FI", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  let html = `<div class="lbl"><span>${esc(label)}</span><span class="tm">${time}</span></div>`;
  if (cypher) html += `<pre class="cy">${highlight(cypher)}</pre>`;
  if (params) html += `<div class="params">${summarizeParams(params)}</div>`;
  if (r && r.error) html += `<div class="stat bad">✗ ${esc(r.error)}</div>`;
  else if (r) {
    const w = statLine(r);
    html += `<div class="stat">✓ <b>${r.rows.length}</b> riviä · <b>${fmtMs(ms)} ms</b>` +
      ` <span class="dim">(jäsennys ${fmtMs(r.parse_ms || 0)} · suunnittelu ${fmtMs(r.plan_ms || 0)} · suoritus ${fmtMs(r.execute_ms || 0)} · plan cache: ${esc(r.plan_cache || "–")})</span>` +
      (w ? `<br><span class="w">${w}</span>` : "") + `</div>`;
    if (r.rows.length && r.columns.length) {
      const cols = r.columns, rows = r.rows.slice(0, 6);
      html += `<div class="tbl"><table><thead><tr>${cols.map((c) => `<th>${esc(c)}<small>${esc((r.columnTypes || [])[cols.indexOf(c)] || "")}</small></th>`).join("")}</tr></thead><tbody>` +
        rows.map((row) => `<tr>${cols.map((c) => `<td>${esc(fmtVal(row[c]))}</td>`).join("")}</tr>`).join("") +
        `</tbody></table>${r.rows.length > 6 ? `<div class="dim">… ja ${r.rows.length - 6} riviä lisää</div>` : ""}</div>`;
    }
    if (/^\s*(MATCH|OPTIONAL)/i.test(cypher || "")) html += `<button class="linkbtn prof">Näytä suoritussuunnitelma (PROFILE)</button><div class="plan"></div>`;
  }
  if (note) html += `<div class="note2">${note}</div>`;
  el.innerHTML = html;
  const pb = el.querySelector(".prof");
  if (pb) pb.onclick = () => {
    if (!db) { el.querySelector(".plan").textContent = "Kanta on tuhottu, suunnitelmaa ei voi enää ajaa."; return; }
    const pr = run(`PROFILE ${cypher}`, params);
    el.querySelector(".plan").innerHTML = pr.plan ? `<pre>${esc(planTree(pr.plan.root))}</pre>` : esc(pr.error || "ei suunnitelmaa");
    pb.remove();
  };
  log.prepend(el);
  ticker({ label, cypher, r, ms });
  while (log.children.length > 40) log.lastChild.remove();
  return el;
}

// The small always-visible strip at the bottom of the graph: the last statement Relate ran.
function ticker({ label, cypher, r, ms }) {
  const t = $("#tick");
  if (!t) return;
  const line = (cypher || label).split("\n")[0];
  t.querySelector(".tq").innerHTML = cypher ? highlight(line.length > 70 ? line.slice(0, 69) + "…" : line) : esc(label);
  t.querySelector(".tr").textContent = r ? (r.error ? "virhe" : `${r.rows.length} riviä · ${fmtMs(ms)} ms`) : "";
  t.classList.remove("blink"); void t.offsetWidth; t.classList.add("blink");
}

// Light snowfall behind the graph (skipped when the user prefers reduced motion).
function snow() {
  const cv = $("#snow");
  if (!cv || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = cv.getContext("2d");
  const flakes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, v: 0.0004 + Math.random() * 0.0009, w: Math.random() * 6 }));
  const tick = (now) => {
    const w = (cv.width = cv.clientWidth), h = (cv.height = cv.clientHeight);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (const f of flakes) {
      f.y += f.v; if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      const x = f.x * w + Math.sin(now / 1400 + f.w) * 8;
      ctx.beginPath(); ctx.arc(x, f.y * h, f.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function planTree(node, depth = 0) {
  const a = node.actual || {};
  let s = `${"  ".repeat(depth)}${depth ? "└─ " : ""}${node.operator}${node.details ? `  ${node.details}` : ""}` +
    `   rows=${a.rows ?? "?"} db_hits=${a.db_hits ?? 0} ${a.time_ms != null ? a.time_ms.toFixed(2) + " ms" : ""}\n`;
  for (const c of node.children || []) s += planTree(c, depth + 1);
  return s;
}

// The one door to the database. Every call counts; non-silent calls are logged.
function run(cypher, params) {
  queries++;
  $("#m-q").textContent = queries;
  const t0 = performance.now();
  const r = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null));
  r._ms = performance.now() - t0;
  return r;
}
function exec(label, cypher, params, note) {
  const r = run(cypher, params);
  logEntry({ label, cypher, params, r, ms: r._ms, note });
  const st = r.stats || {};
  if (st.nodes_created || st.nodes_deleted || st.relationships_created || st.relationships_deleted || st.properties_set) sync();
  meters();
  return r;
}

function meters() {
  $("#m-mem").textContent = wasm ? `${(wasm.memory.buffer.byteLength / 1048576).toFixed(0)} Mt` : "–";
  const net = performance.getEntriesByType("resource").length - netBase;
  $("#m-net").textContent = net;
  $("#m-net").parentElement.classList.toggle("bad", net > 0);
  const tc = $("#tick-n"); if (tc) tc.textContent = `${$("#m-nodes").textContent} solmua`;
  const tn = $("#tick-net"); if (tn) { tn.textContent = `${net} verkkopyyntöä`; tn.classList.toggle("bad", net > 0); }
}
new PerformanceObserver(() => meters()).observe({ type: "resource", buffered: false });

// ---------- graph view (drawn from query results, never from data.js) ----------
// Hand-rolled SVG so every node can carry an icon, glow and animate.
const graph = new Graph({ multi: true });
const STYLE = {
  Person: { c: "#4fd1c5", r: 26 }, Place: { c: "#9f7aea", r: 21 }, Item: { c: "#ff5a5f", r: 22 },
  Evidence: { c: "#f6ad55", r: 13 }, Message: { c: "#9ae66e", r: 11 }, Claim: { c: "#cbd5e0", r: 12 },
};
const NAMES = { Person: "henkilö", Place: "paikka", Item: "esine", Evidence: "todiste", Message: "viesti", Claim: "väite" };
const ICON = { kulunvalvonta: "🪪", palokunta: "🚒", kuitti: "🧾", taksikuitti: "🚕", kuva: "📸", video: "🎥", havainto: "👀", narikkalappu: "🎫", viesti: "📢" };
const SMALL = new Set(["Evidence", "Message", "Claim"]); // captioned only when highlighted
const SVGNS = "http://www.w3.org/2000/svg";
let hl = null, syncLogged = false, W = 900, H = 560;
const px = {}; // node key -> {x, y} in stage pixels
const el = {}; // node key -> <g>
const eel = {}; // edge key -> {path, label}

const klo = (t) => (t ? String(t).slice(11, 16) : "");
function labelFor(label, p) {
  if (label === "Evidence") return `${p.kind} ${klo(p.t)}`;
  if (label === "Message") return `“${p.text.length > 24 ? p.text.slice(0, 23) + "…" : p.text}”`;
  if (label === "Claim") return `“lähdin ${klo(p.left_at)}”`;
  if (label === "Person") return p.name;
  return p.name || p.id || label;
}
function iconFor(label, p) {
  if (p.icon) return p.icon;
  if (label === "Evidence") return ICON[p.kind] || "🔎";
  if (label === "Message") return "💬";
  if (label === "Claim") return "🗯️";
  return "•";
}
const mk = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function sync() {
  const qn = "MATCH (n) RETURN id(n) AS id, labels(n)[0] AS label, properties(n) AS props";
  const qr = "MATCH (a)-[r]->(b) RETURN id(r) AS id, id(a) AS s, id(b) AS t, type(r) AS type";
  const ns = run(qn), rs = run(qr);
  if (!syncLogged && ns.rows.length) {
    syncLogged = true;
    logEntry({ label: "Piirretään graafi kannasta", cypher: `${qn};\n${qr}`, r: { ...ns, rows: [], columns: [] }, ms: ns._ms + rs._ms,
      note: `${ns.rows.length} solmua ja ${rs.rows.length} suhdetta haettu Relatesta. Nämä kaksi kyselyä ajetaan jokaisen kirjoituksen jälkeen.` });
  }
  $("#m-nodes").textContent = ns.rows.length;
  $("#m-rels").textContent = rs.rows.length;
  const keep = new Set(ns.rows.map((r) => `n${r.id}`));
  graph.forEachNode((k) => { if (!keep.has(k)) { graph.dropNode(k); el[k]?.remove(); delete el[k]; delete px[k]; } });
  const fresh = [];
  for (const { id, label, props } of ns.rows) {
    const k = `n${id}`;
    if (graph.hasNode(k)) { graph.mergeNodeAttributes(k, { props }); continue; }
    const a = Math.random() * Math.PI * 2;
    graph.addNode(k, { nodeType: label, props, size: STYLE[label]?.r || 10, x: Math.cos(a) * 50, y: Math.sin(a) * 50 });
    fresh.push(k);
  }
  const keepE = new Set(rs.rows.map((r) => `r${r.id}`));
  graph.forEachEdge((k) => { if (!keepE.has(k)) { graph.dropEdge(k); eel[k]?.path.remove(); eel[k]?.label.remove(); delete eel[k]; } });
  for (const { id, s, t, type } of rs.rows) {
    const k = `r${id}`;
    if (!graph.hasEdge(k) && graph.hasNode(`n${s}`) && graph.hasNode(`n${t}`)) graph.addEdgeWithKey(k, `n${s}`, `n${t}`, { relType: type });
  }
  for (const k of fresh) {
    const nb = graph.neighbors(k).find((n) => !fresh.includes(n));
    if (nb) { const c = graph.getNodeAttributes(nb); graph.mergeNodeAttributes(k, { x: c.x + (Math.random() - 0.5) * 20, y: c.y + (Math.random() - 0.5) * 20 }); }
  }
  $("#empty").hidden = graph.order > 0;
  draw(fresh);
}

function draw(fresh = []) {
  const svg = $("#stage-svg");
  const gE = $("#g-edges"), gN = $("#g-nodes"), gL = $("#g-elabels");
  for (const k of fresh) {
    const a = graph.getNodeAttributes(k), st = STYLE[a.nodeType] || { c: "#999", r: 10 };
    const g = mk("g", { class: `node t-${a.nodeType}`, "data-k": k }, gN);
    g.style.setProperty("--c", st.c);
    const inner = mk("g", { class: "pop" }, g);
    mk("circle", { class: "halo", r: st.r + 9 }, inner);
    mk("circle", { class: "disc", r: st.r }, inner);
    const ic = mk("text", { class: "ico", "font-size": Math.round(st.r * 1.05), dy: "0.36em" }, inner);
    ic.textContent = iconFor(a.nodeType, a.props);
    const lb = mk("text", { class: "lbl", y: st.r + 15 }, inner);
    lb.textContent = labelFor(a.nodeType, a.props);
    g.addEventListener("click", (ev) => { ev.stopPropagation(); inspect(k); });
    g.addEventListener("mouseenter", () => tip(k));
    g.addEventListener("mouseleave", () => tip(null));
    el[k] = g;
  }
  graph.forEachEdge((k, a) => {
    if (eel[k]) return;
    const path = mk("path", { class: "edge", "data-k": k }, gE);
    const label = mk("text", { class: "elbl" }, gL);
    label.textContent = a.relType;
    eel[k] = { path, label };
  });
  svg.classList.toggle("has", graph.order > 0);
  relayout();
}

// Force layout in graph units, then fit to the stage and push overlapping discs apart.
let anim = 0;
function relayout() {
  if (!graph.order) return;
  const sv = $("#stage-svg");
  W = sv.clientWidth; H = sv.clientHeight;
  $("#stage-svg").setAttribute("viewBox", `0 0 ${W} ${H}`);
  forceAtlas2.assign(graph, { iterations: 150, settings: { gravity: 0.8, scalingRatio: 30, slowDown: 4, barnesHutOptimize: false, adjustSizes: false } });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  graph.forEachNode((k, a) => { x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x); y0 = Math.min(y0, a.y); y1 = Math.max(y1, a.y); });
  const wide = W > 900, padL = wide ? 400 : 40, padR = wide ? 130 : 40, padTop = wide ? 70 : 40, padBot = wide ? 80 : 40;
  const sx = (W - padL - padR) / Math.max(1, x1 - x0), sy = (H - padTop - padBot) / Math.max(1, y1 - y0);
  const target = {};
  graph.forEachNode((k, a) => (target[k] = { x: padL + (a.x - x0) * sx, y: padTop + (a.y - y0) * sy, r: STYLE[a.nodeType]?.r || 10, w: SMALL.has(a.nodeType) ? 0 : labelFor(a.nodeType, a.props).length * 7 }));
  const keys = Object.keys(target);
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = target[keys[i]], b = target[keys[j]];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, min = a.r + b.r + 26;
      if (d < min) { const m = (min - d) / 2, ux = dx / d, uy = dy / d; a.x -= ux * m; a.y -= uy * m; b.x += ux * m; b.y += uy * m; }
    }
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = target[keys[i]], b = target[keys[j]];
      if (!a.w || !b.w) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dy) < 22 && Math.abs(dx) < (a.w + b.w) / 2) { const m = (22 - Math.abs(dy)) / 2, sgn = dy >= 0 ? 1 : -1; a.y -= sgn * m; b.y += sgn * m; }
    }
    for (const k of keys) { const t = target[k]; t.x = Math.max(padL - 20 + t.r, Math.min(W - t.r - 8, t.x)); t.y = Math.max(t.r + 8, Math.min(H - t.r - 24, t.y)); }
  }
  const from = {};
  for (const k of keys) from[k] = px[k] ? { ...px[k] } : { ...target[k] };
  const id = ++anim, t0 = performance.now(), D = 650;
  const step = (now) => {
    if (id !== anim) return;
    const f = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - f, 3);
    for (const k of keys) px[k] = { x: from[k].x + (target[k].x - from[k].x) * e, y: from[k].y + (target[k].y - from[k].y) * e };
    place();
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function place() {
  for (const [k, g] of Object.entries(el)) if (px[k]) g.setAttribute("transform", `translate(${px[k].x.toFixed(1)},${px[k].y.toFixed(1)})`);
  graph.forEachEdge((k, a, s, t) => {
    const E = eel[k], p = px[s], q = px[t];
    if (!E || !p || !q) return;
    const rs = STYLE[graph.getNodeAttribute(s, "nodeType")]?.r || 10, rt = STYLE[graph.getNodeAttribute(t, "nodeType")]?.r || 10;
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const bend = Math.min(40, d * 0.14), cx = (p.x + q.x) / 2 - uy * bend, cy = (p.y + q.y) / 2 + ux * bend;
    const sx = p.x + ux * (rs + 2), sy = p.y + uy * (rs + 2), ex = q.x - ux * (rt + 7), ey = q.y - uy * (rt + 7);
    E.path.setAttribute("d", `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`);
    E.label.setAttribute("x", ((p.x + q.x) / 2 - uy * bend / 2).toFixed(1));
    E.label.setAttribute("y", ((p.y + q.y) / 2 + ux * bend / 2).toFixed(1));
  });
}
addEventListener("resize", () => { clearTimeout(window.__rl); window.__rl = setTimeout(() => graph.order && relayout(), 150); });

function tip(k) {
  const t = $("#tip");
  if (!k || !px[k]) { t.hidden = true; return; }
  const a = graph.getNodeAttributes(k), p = a.props;
  const body = p.text || (p.role ? `${p.role}` : p.kind ? p.kind : "");
  t.innerHTML = `<b>${esc(iconFor(a.nodeType, p))} ${esc(p.name || labelFor(a.nodeType, p))}</b>` +
    `<small>:${esc(a.nodeType)}${p.t ? ` · ${esc(fmtVal(p.t))}` : ""}</small>${body ? `<span>${esc(body)}</span>` : ""}`;
  t.hidden = false;
  const left = Math.min(W - 250, Math.max(8, px[k].x + 30)), top = Math.max(8, px[k].y - 30);
  t.style.left = `${left}px`; t.style.top = `${top}px`;
}

// Collect node/rel ids that came back in result rows, in the order they appear.
function idsIn(v, out = { n: new Set(), r: new Set() }) {
  if (Array.isArray(v)) v.forEach((x) => idsIn(x, out));
  else if (v && typeof v === "object") {
    if (v.kind === "node") out.n.add(`n${v.id}`);
    else if (v.kind === "relationship") out.r.add(`r${v.id}`);
    else Object.values(v).forEach((x) => idsIn(x, out));
  }
  return out;
}

// Light up the graph in stages: each stage is one step of the reasoning trail.
const STEP_MS = 1100;
function paint(colors, relIds, edgeColor = GOLD, stages = null) {
  clearPaint();
  const svg = $("#stage-svg");
  const edges = new Set([...relIds].filter((k) => eel[k]));
  graph.forEachEdge((k, a, s, t) => { if (colors.has(s) && colors.has(t)) edges.add(k); });
  const when = new Map();
  (stages || [[...colors.keys()]]).forEach((keys, i) => keys.forEach((k) => { if (!when.has(k)) when.set(k, i); }));
  const last = Math.max(0, ...when.values());
  // An edge lights with the later of its two endpoints unless a stage named it.
  for (const k of edges) if (!when.has(k)) {
    const [s, t] = graph.extremities(k);
    when.set(k, Math.max(when.get(s) ?? last, when.get(t) ?? last));
  }
  for (const k of colors.keys()) if (!when.has(k)) when.set(k, last);
  for (const [k, i] of when) {
    const delay = `${i * STEP_MS}ms`;
    if (k.startsWith("n") && el[k] && colors.has(k)) {
      const g = el[k];
      g.style.setProperty("--hc", colors.get(k));
      g.style.setProperty("--d", delay);
      g.classList.add("hl");
      g.parentNode.appendChild(g);
    } else if (k.startsWith("r") && eel[k] && edges.has(k)) {
      const [s, t] = graph.extremities(k), cs = colors.get(s), ct = colors.get(t);
      const c = cs && cs === ct ? cs : edgeColor;
      const E = eel[k];
      E.path.style.setProperty("--hc", c); E.path.style.setProperty("--d", delay);
      E.path.classList.add("hl"); E.path.setAttribute("marker-end", "url(#arrow)");
      E.label.style.setProperty("--d", delay); if (relIds.has(k)) E.label.classList.add("hl");
      E.path.parentNode.appendChild(E.path);
    }
  }
  svg.classList.add("dim");
  hl = { colors, edges };
}
function clearPaint() {
  if (typeof lit !== "undefined") lit.clear();
  $("#stage-svg").classList.remove("dim");
  for (const g of Object.values(el)) g.classList.remove("hl");
  for (const E of Object.values(eel)) { E.path.classList.remove("hl"); E.path.removeAttribute("marker-end"); E.label.classList.remove("hl"); }
  hl = null;
}

const GOLD = "#ffd166", RED = "#ff4d5e", GREEN = "#3ddc84", ORANGE = "#ff9f43";
const nk = (n) => `n${n.id}`, rk = (r) => `r${r.id}`;
const P = (n) => n.properties;
const q = (t) => `<q>${esc(t)}</q>`;
const icoE = (e) => ICON[P(e).kind] || "🔎";

// Each question returns colours for the graph and a hung-over "memory trail":
// one step per hop, built only from what the Relate query returned.
const SOLVERS = {
  q1(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: "En muista mitään. Polkua ei löytynyt." }] };
    const p = row.p, ev = new Map(row.todistesolmut.map((e) => [P(e).id, e]));
    const start = p[0];
    m.set(nk(start), GOLD);
    steps.push({ keys: [nk(start)], cls: "intro", who: "🤕", html: `Okei. Huivi. Viimeksi se oli ${esc(P(start).name)}lla…` });
    const say = ["Eka muistikuva:", "Sitten…", "Ai niin!", "Hetkinen…", "Ja sunnuntaina:"];
    for (let i = 1, h = 0; i < p.length; i += 2, h++) {
      const rel = p[i], from = p[i - 1], to = p[i + 1], e = ev.get(P(rel).ev);
      r.add(rk(rel)); m.set(nk(to), i + 2 >= p.length ? RED : GOLD);
      if (e) m.set(nk(e), ORANGE);
      steps.push({ keys: [rk(rel), nk(to), ...(e ? [nk(e)] : [])], cls: "hop",
        hop: `${klo(P(rel).t)} · −[:HANDED]→`,
        html: `<b>${say[h] || "Sitten…"}</b> ${esc(P(from).name)} → <b>${esc(P(to).name)}</b>` +
          (e ? `<span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` : "") });
    }
    if (row.huivi) m.set(nk(row.huivi), RED);
    steps.push({ keys: row.huivi ? [nk(row.huivi)] : [], cls: "final",
      html: `💡 Huivi on nyt: <b>${esc(row.huivi_nyt)}</b>. ${row["hyppyjä"]} hyppyä, jokainen kuitilla, kuvalla tai viestillä todistettu.` });
    return { m, r, steps, edge: GOLD };
  },
  q2(rows) {
    const m = new Map(), steps = [{ keys: [], cls: "intro", who: "🤕", html: "Kuka muka lähti kotiin ajoissa… tarkistetaan jokaisen tarina kuitteja vasten." }];
    for (const row of rows) {
      const ok = row["pitää_paikkansa"], c = ok ? GREEN : RED;
      m.set(nk(row.p), c); m.set(nk(row.c), c);
      steps.push({ keys: [nk(row.p), nk(row.c)], cls: "hop", hop: "−[:CLAIMS]→",
        html: `<b>${esc(P(row.p).name)}</b> väittää: ${q(P(row.c).text)} <span class="ev">eli lähti ${esc(row["väittää_lähteneensä"])}</span>` });
      if (ok) steps.push({ keys: [], cls: "ok", html: `✅ Ei yhtään havaintoa ${esc(P(row.p).name)}sta yli puoli tuntia myöhemmin. Pitää paikkansa.` });
      else {
        const es = row.ristiriidat;
        es.forEach((e) => m.set(nk(e), RED));
        steps.push({ keys: es.map(nk), cls: "bad", hop: "←[:SHOWS]−",
          html: `<b>…mutta</b> ${es.map((e) => `<span class="ev">${icoE(e)} ${klo(P(e).t)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>`).join("")}❌ Ei pidä paikkaansa.` });
      }
    }
    const liars = rows.filter((x) => !x["pitää_paikkansa"]).map((x) => P(x.p).name);
    steps.push({ keys: [], cls: "final", html: liars.length ? `💡 Kotiinlähdöstä valehtelee: <b>${esc(liars.join(" ja "))}</b>.` : "💡 Kaikki puhuvat totta. Epäilyttävää." });
    return { m, r: new Set(), steps, edge: RED };
  },
  q3(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: "Ei hajuakaan." }] };
    const p = row.p, who = row["lähettäjät"] || [];
    const msg = (n, i) => `${who[i] ? `<b>${esc(P(who[i]).name)}</b>` : "Joku"} (${esc(P(n).channel)}, ${esc(fmtVal(P(n).t))}): ${q(P(n).text)}`;
    m.set(nk(p[0]), GOLD); if (who[0]) m.set(nk(who[0]), GOLD);
    steps.push({ keys: [nk(p[0]), ...(who[0] ? [nk(who[0])] : [])], cls: "intro", who: "🤕", html: `Kenen idea ne jatkot oli… Muistan vain tämän: ${msg(p[0], 0)}` });
    const say = { REPLY_TO: "Se oli vastaus tähän:", INSPIRED_BY: "Mutta se idea tuli tästä:" };
    for (let i = 1, j = 1; i < p.length; i += 2, j++) {
      const rel = p[i], n = p[i + 1], last = i + 2 >= p.length;
      r.add(rk(rel)); m.set(nk(n), last ? RED : GOLD); if (who[j]) m.set(nk(who[j]), last ? RED : GOLD);
      steps.push({ keys: [rk(rel), nk(n), ...(who[j] ? [nk(who[j])] : [])], cls: "hop", hop: `−[:${rel.type}]→`,
        html: `<b>${say[rel.type] || "Ja sitä ennen:"}</b> ${msg(n, j)}` });
    }
    steps.push({ keys: [nk(row.kuka)], cls: "final",
      html: `💡 Juurisyy: <b>${esc(row.juurisyy)}, ${esc(row.rooli)}</b>, ${row["hyppyjä"]} hyppyä taaksepäin. TJ hukkasi huivinsa omilla jatkoillaan.` });
    m.set(nk(row.kuka), RED);
    return { m, r, steps, edge: GOLD };
  },
  q5(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: "Ei hälytyksiä." }] };
    m.set(nk(row.pk), RED); m.set(nk(row.sauna), RED);
    steps.push({ keys: [nk(row.pk), nk(row.sauna)], cls: "intro", html: `Palokunta? Toimistolla?? ${icoE(row.pk)} ${q(P(row.pk).text)}` });
    row.paikalla.forEach((x) => m.set(nk(x), GOLD));
    for (const { e, pl } of row.aikajana) {
      if (e.id === row.pk.id) continue;
      m.set(nk(e), ORANGE); m.set(nk(pl), GOLD);
      steps.push({ keys: [nk(e), nk(pl), ...row.paikalla.map(nk)], cls: "hop", hop: `${klo(P(e).t)} ←[:SHOWS]− · −[:AT]→`,
        html: `<b>${esc(pl.properties.name)}</b><span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` });
    }
    steps.push({ keys: [], cls: "final", html: `💡 Jatkojen jatkot: <b>${row.paikalla.map((x) => esc(P(x).name)).join(" ja ")}</b> karaokesta toimiston saunaan, makkara kiukaalle ja palokunta paikalle. Taksi kirjattiin asiakastapaamiseksi.` });
    return { m, r, steps, edge: ORANGE };
  },
  q4(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: "Ei hajuakaan." }] };
    const { viesti, nimissä, p, h, kenellä } = row, [, rSent, laite, rIn, takki] = p;
    m.set(nk(viesti), GOLD); m.set(nk(nimissä), GOLD);
    steps.push({ keys: [nk(viesti), nk(nimissä)], cls: "intro", html: `Kuka hitto kirjoitti tämän klo ${klo(P(viesti).t)}? Lähettäjänä lukee <b>${esc(P(nimissä).name)}</b>: ${q(P(viesti).text)}` });
    [[rSent, laite, "Viesti lähti laitteesta:"], [rIn, takki, "Ja se laite oli:"]].forEach(([rel, n, txt]) => {
      r.add(rk(rel)); m.set(nk(n), GOLD);
      steps.push({ keys: [rk(rel), nk(n)], cls: "hop", hop: `−[:${rel.type}]→`, html: `<b>${txt}</b> ${esc(P(n).name)}` });
    });
    r.add(rk(h)); m.set(nk(kenellä), RED);
    steps.push({ keys: [rk(h), nk(kenellä)], cls: "bad", hop: `${klo(P(h).t)} −[:HANDED]→`, html: `<b>Mutta takki vaihtoi omistajaa:</b> ${esc(P(nimissä).name)} → <b>${esc(P(kenellä).name)}</b>` });
    if (row.alibi.length) {
      row.alibi.forEach((e) => m.set(nk(e), GREEN)); m.set(nk(nimissä), GREEN);
      steps.push({ keys: [...row.alibi.map(nk), nk(nimissä)], cls: "ok", hop: "←[:SHOWS]−",
        html: `<b>Ja ${esc(P(nimissä).name)} itse?</b> ${row.alibi.map((e) => `<span class="ev">${icoE(e)} ${klo(P(e).t)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>`).join("")}` });
    }
    steps.push({ keys: [], cls: "final", html: `💡 Viestin kirjoitti <b>${esc(row.oikeasti)}</b> ${esc(row.nimellä)}n puhelimella, joka oli lainatun takin taskussa.` });
    return { m, r, steps, edge: GOLD };
  },
};

let trailTimer = [];
function showTrail(title, steps, r) {
  trailTimer.forEach(clearTimeout); trailTimer = [];
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>${esc(title)}</span><button class="x" aria-label="Sulje">×</button></div><ol></ol>` +
    `<p class="proof">Relate · ${r.rows.length} riviä · ${fmtMs(r._ms)} ms · ajettu tässä selaimessa <button class="linkbtn" data-open>näytä Cypher</button></p>`;
  box.querySelector("[data-open]").onclick = openEngine;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); };
  const ol = box.querySelector("ol");
  steps.forEach((s, i) => trailTimer.push(setTimeout(() => {
    const li = document.createElement("li");
    li.className = `st ${s.cls || ""}`;
    li.innerHTML = `${s.hop ? `<code class="hop">${esc(s.hop)}</code>` : ""}<div>${s.html}</div>`;
    ol.appendChild(li);
    ol.scrollTop = ol.scrollHeight;
  }, i * STEP_MS)));
}

// ---------- tasks: remember one hop at a time ----------
// Each press of "Muistele kovemmin!" runs ONE small Cypher query that walks one
// relationship further in the graph. "Ratkaise kerralla" runs the multi-hop query.
const lit = new Map();
function light(colors, rels = []) {
  const svg = $("#stage-svg");
  svg.classList.add("dim");
  for (const [k, c] of colors) {
    lit.set(k, c);
    const g = el[k]; if (!g) continue;
    g.style.setProperty("--hc", c); g.style.setProperty("--d", "0ms");
    g.classList.remove("hl"); void g.getBBox(); g.classList.add("hl");
    g.parentNode.appendChild(g);
  }
  const want = new Set(rels);
  graph.forEachEdge((k, a, s, t) => { if (lit.has(s) && lit.has(t) && colors.has(s) !== colors.has(t) || (colors.has(s) && colors.has(t))) if (lit.has(s) && lit.has(t)) want.add(k); });
  for (const k of want) {
    const E = eel[k]; if (!E || E.path.classList.contains("hl")) continue;
    const [s, t] = graph.extremities(k), cs = lit.get(s), ct = lit.get(t);
    E.path.style.setProperty("--hc", cs && cs === ct ? cs : GOLD); E.path.style.setProperty("--d", "0ms");
    E.path.classList.add("hl"); E.path.setAttribute("marker-end", "url(#arrow)");
    E.label.style.setProperty("--d", "0ms");
    if (rels.includes(k)) E.label.classList.add("hl");
    E.path.parentNode.appendChild(E.path);
  }
}

// A glowing "query cursor" that travels along a relationship: what Relate just walked.
function pulse(k, color = GOLD) {
  const E = eel[k];
  if (!E) return;
  const path = E.path, len = path.getTotalLength();
  const dot = mk("circle", { class: "cursor", r: 7, fill: color }, $("#g-elabels"));
  const t0 = performance.now(), D = 650;
  const f = (now) => {
    const p = Math.min(1, (now - t0) / D), pt = path.getPointAtLength(len * p);
    dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    if (p < 1) requestAnimationFrame(f); else dot.remove();
  };
  requestAnimationFrame(f);
}

const GROANS = ["Nnngh…", "Hetkinen…", "Pää… hajoaa…", "Ai niin!", "Joo joo, nyt muistan…", "Ugh. Kahvia.", "Okei, okei…"];
const groan = (i) => GROANS[i % GROANS.length];

const TASKS = [
  {
    id: "q1", title: "Missä on TJ:n huivi?", icon: "🧣",
    start: { label: "Muistelu: mistä huivi lähti?", cypher: "MATCH (tj:Person {name: 'Tuula'})-[:SHOWS|OWNED_BY]-(x)\nWITH DISTINCT tj\nRETURN tj, datetime('2026-11-27T00:00') AS alkaen" },
    begin(r) {
      const tj = r.rows[0].tj;
      this.s = { cur: tj.id, t: "2026-11-27T00:00", hops: 0 };
      return { colors: new Map([[nk(tj), GOLD]]), html: `Okei. Huivi. Viimeksi se oli ${esc(P(tj).name)}lla, alkuillasta…` };
    },
    nextQuery() {
      return { label: `Muistelu: huivin hyppy ${this.s.hops + 1}`, params: { cur: this.s.cur, t: this.s.t },
        cypher: "MATCH (cur)-[h:HANDED {item: 'huivi'}]->(seuraava)\nWHERE id(cur) = $cur AND h.t > datetime($t)\nMATCH (e:Evidence {id: h.ev})\nRETURN h, seuraava, e ORDER BY h.t LIMIT 1" };
    },
    step(r, i) {
      if (!r.rows.length) return { done: true, cls: "final", html: `💡 Huivin jäljet loppuvat tähän. Se on nyt: <b>${esc(this.s.name || "?")}</b>. ${this.s.hops} hyppyä, jokainen todistettu.` };
      const { h, seuraava, e } = r.rows[0];
      this.s = { cur: seuraava.id, t: P(h).t, hops: this.s.hops + 1, name: P(seuraava).name };
      return { colors: new Map([[nk(seuraava), GOLD], [nk(e), ORANGE]]), rels: [rk(h)], cls: "hop", hop: `${klo(P(h).t)} −[:HANDED]→`,
        html: `<b>${groan(i)}</b> → <b>${esc(P(seuraava).name)}</b><span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` };
    },
  },
  {
    id: "q2", title: "Kuka valehtelee kotiinlähdöstä?", icon: "🕚",
    start: { label: "Muistelu: kuka väitti mitä?", cypher: "MATCH (p:Person)-[:CLAIMS]->(c:Claim {topic: 'kotiinlähtö'})\nRETURN p, c ORDER BY p.name" },
    begin(r) {
      this.s = { list: r.rows, i: 0, phase: "claim", liars: [] };
      return { colors: new Map(), html: `Kolme ihmistä sanoo lähteneensä ajoissa: ${r.rows.map((x) => esc(P(x.p).name)).join(", ")}. Tarkistetaan yksi kerrallaan…` };
    },
    nextQuery() {
      const it = this.s.list[this.s.i];
      if (!it) return null;
      if (this.s.phase === "claim") return { label: `Muistelu: ${P(it.p).name}n väite`, params: { p: it.p.id },
        cypher: "MATCH (p:Person)-[:CLAIMS]->(c:Claim)-[:IN]->(m:Message)\nWHERE id(p) = $p\nRETURN p, c, m.text AS sanoi" };
      return { label: `Muistelu: näkyykö ${P(it.p).name} myöhemmin?`, params: { p: it.p.id, left: P(it.c).left_at },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(p) = $p AND e.t > datetime($left) + duration('PT30M')\nRETURN e ORDER BY e.t" };
    },
    step(r, i) {
      const it = this.s.list[this.s.i];
      if (!it) return { done: true, cls: "final", html: this.s.liars.length ? `💡 Kotiinlähdöstä valehtelee: <b>${esc(this.s.liars.join(" ja "))}</b>.` : "💡 Kaikki puhuvat totta. Epäilyttävää." };
      const name = P(it.p).name;
      if (this.s.phase === "claim") {
        this.s.phase = "check";
        return { colors: new Map([[nk(it.p), GOLD], [nk(it.c), GOLD]]), cls: "hop", hop: "−[:CLAIMS]→",
          html: `<b>${groan(i)}</b> ${esc(name)} väittää: ${q(r.rows[0].sanoi)}` };
      }
      this.s.phase = "claim"; this.s.i++;
      if (!r.rows.length) return { colors: new Map([[nk(it.p), GREEN], [nk(it.c), GREEN]]), cls: "ok", hop: "←[:SHOWS]−",
        html: `✅ Ei yhtään kuvaa tai kuittia ${esc(name)}sta yli puoli tuntia myöhemmin. Pitää paikkansa.` };
      this.s.liars.push(name);
      const m = new Map([[nk(it.p), RED], [nk(it.c), RED]]);
      r.rows.forEach((x) => m.set(nk(x.e), RED));
      return { colors: m, cls: "bad", hop: "←[:SHOWS]−",
        html: `<b>…mutta</b> ${r.rows.map(({ e }) => `<span class="ev">${icoE(e)} ${klo(P(e).t)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>`).join("")}❌ ${esc(name)} ei puhu totta.` };
    },
  },
  {
    id: "q5", title: "Miksi palokunta kävi toimistolla?", icon: "🚒",
    start: { label: "Muistelu: mikä se hälytys oli?", cypher: "MATCH (pk:Evidence {kind: 'palokunta'})-[:AT]->(missä:Place)\nRETURN pk, missä" },
    begin(r) {
      const { pk, missä } = r.rows[0];
      this.s = { phase: 0, pk: pk.id, t: P(pk).t, back: 0 };
      return { colors: new Map([[nk(pk), RED], [nk(missä), RED]]), html: `Palokunta?? ${esc(P(missä).name)}, klo ${klo(P(pk).t)}: ${q(P(pk).text)}` };
    },
    nextQuery() {
      const s = this.s;
      if (s.phase === 0) return { label: "Muistelu: ketkä olivat paikalla?", params: { pk: s.pk }, cypher: "MATCH (pk:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(pk) = $pk\nRETURN p" };
      if (s.phase === 1) return { label: "Muistelu: mitä tapahtui ennen?", params: { ids: s.ids, t: s.cur },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)\nWHERE id(p) IN $ids AND e.t < datetime($t)\nRETURN e, pl ORDER BY e.t DESC LIMIT 1" };
      if (s.phase === 2) return { label: "Muistelu: entä hälytyksen jälkeen?", params: { ids: s.ids, t: s.t },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)\nWHERE id(p) IN $ids AND e.t > datetime($t)\nRETURN e, pl ORDER BY e.t LIMIT 1" };
      return null;
    },
    step(r, i) {
      const s = this.s;
      if (s.phase === 0) {
        s.phase = 1; s.ids = r.rows.map((x) => x.p.id); s.names = r.rows.map((x) => P(x.p).name); s.cur = s.t;
        const m = new Map(); r.rows.forEach((x) => m.set(nk(x.p), GOLD));
        return { colors: m, cls: "hop", hop: "−[:SHOWS]→", html: `<b>${groan(i)}</b> Raportissa näkyvät: <b>${esc(s.names.join(" ja "))}</b>` };
      }
      if (s.phase === 1 && r.rows.length) {
        const { e, pl } = r.rows[0]; s.cur = P(e).t;
        if (P(pl).name.includes("Lohi")) s.phase = 2;
        return { colors: new Map([[nk(e), ORANGE], [nk(pl), GOLD]]), cls: "hop", hop: `${klo(P(e).t)} ←[:SHOWS]− · −[:AT]→`,
          html: `<b>${s.phase === 2 ? "Ai niin, sitä ennen:" : "Hetkinen, sitä ennen:"}</b> ${esc(P(pl).name)}<span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` };
      }
      if (s.phase === 2 && r.rows.length) {
        const { e, pl } = r.rows[0]; s.phase = 3;
        return { colors: new Map([[nk(e), RED], [nk(pl), GOLD]]), cls: "bad", hop: `${klo(P(e).t)} ←[:SHOWS]−`,
          html: `<b>Ja hälytyksen jälkeen:</b><span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` };
      }
      return { done: true, cls: "final", html: `💡 Jatkojen jatkot: ${esc(s.names.join(" ja "))} lähtivät karaokesta toimiston saunaan, makkara kiukaalle, palokunta paikalle. Taksi kirjattiin "asiakastapaamiseksi".` };
    },
  },
  {
    id: "q3", title: "Kenen idea jatkot oikeasti oli?", icon: "🎤",
    start: { label: "Muistelu: kuka huusi jatkoille?", cypher: "MATCH (m:Message {id: 'M4'})-[:SENT_BY]->(kuka:Person)\nRETURN m, kuka" },
    begin(r) {
      const { m, kuka } = r.rows[0];
      this.s = { cur: m.id, hops: 0, who: P(kuka).name, whoNode: kuka };
      return { colors: new Map([[nk(m), GOLD], [nk(kuka), GOLD]]), html: `Kenen idea ne jatkot oli… Muistan vain, että <b>${esc(P(kuka).name)}</b> huusi ${q(P(m).text)}` };
    },
    nextQuery() {
      return { label: `Muistelu: mihin viesti ${this.s.hops + 1} vastasi?`, params: { cur: this.s.cur },
        cypher: "MATCH (m:Message)-[r:REPLY_TO|INSPIRED_BY]->(aiempi:Message)-[:SENT_BY]->(kuka:Person)\nWHERE id(m) = $cur\nRETURN r, aiempi, kuka" };
    },
    step(r, i) {
      if (!r.rows.length) {
        const n = this.s.whoNode;
        return { done: true, colors: new Map([[nk(n), RED]]), cls: "final", html: `💡 Ketju ei jatku pidemmälle. Juurisyy: <b>${esc(this.s.who)}, ${esc(P(n).role)}</b>, ${this.s.hops} hyppyä taaksepäin. TJ hukkasi huivinsa omilla jatkoillaan.` };
      }
      const { r: rel, aiempi, kuka } = r.rows[0];
      this.s = { cur: aiempi.id, hops: this.s.hops + 1, who: P(kuka).name, whoNode: kuka };
      const say = { REPLY_TO: "Se oli vastaus tähän:", INSPIRED_BY: "Mutta se idea tuli tästä:" };
      return { colors: new Map([[nk(aiempi), GOLD], [nk(kuka), GOLD]]), rels: [rk(rel)], cls: "hop", hop: `−[:${rel.type}]→`,
        html: `<b>${groan(i)} ${say[rel.type] || ""}</b> <b>${esc(P(kuka).name)}</b> (${esc(P(aiempi).channel)}, ${esc(fmtVal(P(aiempi).t))}): ${q(P(aiempi).text)}` };
    },
  },
  {
    id: "q4", title: "Kuka lähetti viestin Maken nimissä?", icon: "📱",
    start: { label: "Muistelu: mikä se yöviesti oli?", cypher: "MATCH (m:Message {id: 'Y1'})-[:SENT_BY]->(nimi:Person)\nRETURN m, nimi" },
    begin(r) {
      const { m, nimi } = r.rows[0];
      this.s = { phase: 0, m: m.id, t: P(m).t, nimi };
      return { colors: new Map([[nk(m), GOLD], [nk(nimi), GOLD]]), html: `Joku kirjoitti koko firmalle klo ${klo(P(m).t)}: ${q(P(m).text)} Lähettäjänä lukee ${esc(P(nimi).name)}, mutta hän vannoo ettei ollut hän…` };
    },
    nextQuery() {
      const s = this.s;
      if (s.phase === 0) return { label: "Muistelu: mistä laitteesta?", params: { m: s.m }, cypher: "MATCH (m:Message)-[r:SENT_FROM]->(laite)\nWHERE id(m) = $m\nRETURN r, laite" };
      if (s.phase === 1) return { label: "Muistelu: missä laite oli?", params: { x: s.laite }, cypher: "MATCH (laite)-[r:IN]->(missä)\nWHERE id(laite) = $x\nRETURN r, missä" };
      if (s.phase === 2) return { label: "Muistelu: kenellä takki oli klo 03.12?", params: { t: s.t },
        cypher: "MATCH (a:Person)-[h:HANDED {item: 'takki'}]->(kenellä:Person)\nWHERE h.t < datetime($t)\nMATCH (e:Evidence {id: h.ev})\nRETURN a, h, kenellä, e ORDER BY h.t DESC LIMIT 1" };
      if (s.phase === 3) return { label: `Muistelu: missä ${P(s.nimi).name} itse oli?`, params: { p: s.nimi.id, from: s.ht, t: s.t },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(p) = $p AND e.t > datetime($from) AND e.t < datetime($t)\nRETURN e ORDER BY e.t" };
      return null;
    },
    step(r, i) {
      const s = this.s;
      if (s.phase === 0) {
        const { r: rel, laite } = r.rows[0]; s.phase = 1; s.laite = laite.id;
        return { colors: new Map([[nk(laite), GOLD]]), rels: [rk(rel)], cls: "hop", hop: "−[:SENT_FROM]→", html: `<b>${groan(i)}</b> Viesti lähti laitteesta: <b>${esc(P(laite).name)}</b>` };
      }
      if (s.phase === 1) {
        const { r: rel, missä } = r.rows[0]; s.phase = 2;
        return { colors: new Map([[nk(missä), GOLD]]), rels: [rk(rel)], cls: "hop", hop: "−[:IN]→", html: `<b>${groan(i)}</b> Puhelin oli: <b>${esc(P(missä).name)}</b> (${esc(P(rel).note || "")})` };
      }
      if (s.phase === 2) {
        const { h, kenellä, e } = r.rows[0]; s.phase = 3; s.ht = P(h).t; s.who = P(kenellä).name;
        return { colors: new Map([[nk(kenellä), RED], [nk(e), ORANGE]]), rels: [rk(h)], cls: "bad", hop: `${klo(P(h).t)} −[:HANDED]→`,
          html: `<b>Ai niin!</b> Takki vaihtoi omistajaa ennen viestiä: → <b>${esc(P(kenellä).name)}</b><span class="ev">${icoE(e)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>` };
      }
      if (s.phase === 3) {
        s.phase = 4;
        const m = new Map([[nk(s.nimi), GREEN]]); r.rows.forEach(({ e }) => m.set(nk(e), GREEN));
        return { colors: m, cls: "ok", hop: "←[:SHOWS]−", html: `<b>Ja ${esc(P(s.nimi).name)} itse?</b> ${r.rows.map(({ e }) => `<span class="ev">${icoE(e)} ${klo(P(e).t)} ${esc(P(e).kind)}: ${q(P(e).text)}</span>`).join("") || "Ei havaintoja."}` };
      }
      return { done: true, cls: "final", html: `💡 Viestin kirjoitti <b>${esc(s.who)}</b> ${esc(P(s.nimi).name)}n puhelimella. Puhelin oli lainatun takin sisätaskussa.` };
    },
  },
];

let task = null, presses = 0;
const doneTasks = new Set();

function renderTasks() {
  $("#tasks").innerHTML = `<div class="tt">📋 Sunnuntain tehtävät</div>` + TASKS.map((t) =>
    `<button class="task${task && task.id === t.id ? " on" : ""}${doneTasks.has(t.id) ? " done" : ""}" data-id="${t.id}" ${loaded ? "" : "disabled"}>` +
    `<span class="cb">${doneTasks.has(t.id) ? "✓" : ""}</span>${t.icon} ${esc(t.title)}</button>`).join("") +
    `<button class="agentbtn" id="agentbtn" ${loaded ? "" : "disabled"}>🤖 Miten agentti käyttäisi tätä muistia?</button>`;
  $("#agentbtn").onclick = (e) => { e.stopPropagation(); runAgent(); };
  for (const b of document.querySelectorAll("#tasks .task")) b.onclick = (e) => { e.stopPropagation(); openTask(b.dataset.id); };
}

function addStep(s) {
  const ol = $("#trail ol");
  const li = document.createElement("li");
  li.className = `st ${s.cls || ""}`;
  li.innerHTML = `${s.hop ? `<code class="hop">${esc(s.hop)}</code>` : ""}<div>${s.html}</div>`;
  ol.appendChild(li);
  ol.scrollTop = ol.scrollHeight;
}

function openTask(id) {
  if (!db || !loaded || busy) return;
  agentRun++;
  trailTimer.forEach(clearTimeout); trailTimer = [];
  task = TASKS.find((t) => t.id === id); presses = 0;
  clearPaint(); lit.clear();
  $("#nodeinfo").hidden = true;
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>${task.icon} ${esc(task.title)}</span><button class="x" aria-label="Sulje">×</button></div><ol></ol>` +
    `<div class="acts"><button class="btn think" id="think">🤯 Muistele kovemmin!</button>` +
    `<button class="linkbtn" id="solve">⚡ Anna Relaten ratkaista kerralla</button></div>` +
    `<p class="proof" id="tproof">Jokainen painallus ajaa yhden hypyn Cypher-kyselyn selaimen Relateen. <button class="linkbtn" data-open>näytä kyselyt</button></p>`;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); lit.clear(); task = null; renderTasks(); };
  box.querySelector("[data-open]").onclick = openEngine;
  $("#think").onclick = think;
  $("#solve").onclick = () => solveAll(task);
  const r = exec(task.start.label, task.start.cypher);
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const s = task.begin(r);
  addStep({ cls: "intro", html: `🤕 ${s.html}` });
  light(s.colors);
  renderTasks();
}

function think() {
  if (!task || !db) return;
  const nq = task.nextQuery();
  const r = nq ? exec(nq.label, nq.cypher, nq.params) : { rows: [] };
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const s = task.step(r, presses++);
  if (s.colors) light(s.colors, s.rels || []);
  (s.rels || []).forEach((k) => pulse(k, [...s.colors.values()][0]));
  if (nq) s.hop = `${s.hop || ""}${s.hop ? " · " : ""}${r.rows.length} riviä · ${fmtMs(r._ms)} ms`;
  addStep(s);
  if (nq) showHop(nq.cypher, r);
  const st = $("#stage");
  st.classList.remove("shake"); void st.offsetWidth; st.classList.add("shake");
  $("#tproof").innerHTML = `Painallus ${presses}: ${nq ? `${r.rows.length} riviä · ${fmtMs(r._ms)} ms` : "ei enää kysyttävää"} · selaimen Relate <button class="linkbtn" data-open>näytä kyselyt</button>`;
  $("#tproof [data-open]").onclick = openEngine;
  if (s.done) finish();
}

// Caption on the graph: the pattern Relate just matched for this press.
function showHop(cypher, r) {
  const m = cypher.match(/MATCH ([^\n]+)/);
  const h = $("#hopcap");
  h.innerHTML = `<span class="k">Relate kävi:</span> <code>${highlight(m ? m[1] : cypher.split("\n")[0])}</code> <span class="dim">→ ${r.rows.length} riviä, ${fmtMs(r._ms)} ms</span>`;
  h.hidden = false;
  h.classList.remove("in"); void h.offsetWidth; h.classList.add("in");
}

function finish() {
  doneTasks.add(task.id);
  $("#think").disabled = true; $("#think").textContent = "✓ Muistettu!";
  $("#solve").remove();
  renderTasks();
}

// One multi-hop query does what all the button mashing did.
function solveAll(t) {
  const qq = QUESTIONS.find((x) => x.id === t.id);
  const r = exec(`Kerralla: ${qq.label}`, qq.cypher);
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const sol = SOLVERS[t.id](r.rows);
  clearPaint(); lit.clear();
  paint(sol.m, sol.r, sol.edge, sol.steps.map((s) => s.keys || []));
  showTrail(`${t.icon} ${t.title} · kerralla`, sol.steps, r);
  doneTasks.add(t.id);
  renderTasks();
}

// ---------- agent: the same graph as memory for an AI agent ----------
// A scripted demo agent. Its tool calls are real queries against this tab's Relate;
// the wording around them is pre-written (no LLM call, no API key).
// A real agent would get the same two tools from Relate's MCP server.
const AGENT = [
  { think: "Tehtävä: kirjoita HR:lle maanantain tilannekatsaus pikkujouluista. En muista mitään, joten katson ensin, mitä muistissa on." },
  { tool: "get_schema", label: "Agentti: get_schema()", cypher: "CALL db.labels() YIELD label\nRETURN collect(label) AS solmut",
    after: "CALL db.relationshipTypes() YIELD relationshipType\nRETURN collect(relationshipType) AS suhteet",
    sum: (r, r2) => `Solmut: ${r.rows[0].solmut.join(", ")}. Suhteet: ${r2.rows[0].suhteet.join(", ")}.` },
  { think: "Ristiriidat ensin: kenen väite kotiinlähdöstä ei täsmää todisteisiin?" },
  { tool: "read_cypher", q: "q2", sum: (r) => `${r.rows.filter((x) => !x["pitää_paikkansa"]).map((x) => x.kuka).join(" ja ")} eivät puhu totta.`,
    paint: (r) => { const m = new Map(); r.rows.forEach((x) => { const c = x["pitää_paikkansa"] ? GREEN : RED; m.set(nk(x.p), c); m.set(nk(x.c), c); x.ristiriidat.forEach((e) => m.set(nk(e), RED)); }); return m; } },
  { think: "Palokunnan käynti on kiinteistöasia. Haetaan aikajana." },
  { tool: "read_cypher", q: "q5", sum: (r) => `${r.rows[0].paikalla.map((x) => P(x).name).join(" ja ")}: ${r.rows[0].aikajana.map((x) => `${klo(P(x.e).t)} ${P(x.pl).name}`).join(" → ")}.`,
    paint: (r) => { const m = new Map(); const x = r.rows[0]; m.set(nk(x.pk), RED); x.paikalla.forEach((p) => m.set(nk(p), GOLD)); x.aikajana.forEach(({ e, pl }) => { m.set(nk(e), ORANGE); m.set(nk(pl), GOLD); }); return m; } },
  { think: "Koko firmalle lähti yöllä viesti palkankorotuksista. Kuka sen oikeasti lähetti?" },
  { tool: "read_cypher", q: "q4", sum: (r) => `Lähettäjänä ${r.rows[0].nimellä}, mutta puhelin oli takissa, joka oli ${r.rows[0].oikeasti}lla.`,
    paint: (r) => { const m = new Map(); const x = r.rows[0]; idsIn(x.p).n.forEach((k) => m.set(k, GOLD)); m.set(nk(x.kenellä), RED); m.set(nk(x.nimissä), GREEN); return m; } },
  { think: "Lopuksi rahat: mitä on maksettu yrityksen piikkiin?" },
  { tool: "read_cypher", label: "Agentti: read_cypher(kulut)", cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE e.text CONTAINS 'yrityskortilla' OR e.text CONTAINS 'kuluraportissa'\nRETURN p.name AS kuka, e.kind AS tosite, e.text AS selite, e",
    sum: (r) => r.rows.map((x) => `${x.kuka}: ${x.selite}`).join(" · "),
    paint: (r) => new Map(r.rows.map((x) => [nk(x.e), RED])) },
  { memo: true },
];

let agentRun = 0;
function runAgent() {
  if (!db || !loaded || busy) return;
  const id = ++agentRun;
  $("#hopcap").hidden = true;
  trailTimer.forEach(clearTimeout); trailTimer = [];
  task = null; clearPaint(); lit.clear(); renderTasks();
  $("#nodeinfo").hidden = true;
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>🤖 Agentti käyttää graafia muistinaan</span><button class="x" aria-label="Sulje">×</button></div><ol></ol>` +
    `<p class="proof">Käsikirjoitettu esimerkkiagentti: työkalukutsut ajetaan oikeasti tämän välilehden Relateen, sanamuodot on kirjoitettu valmiiksi. Oikea LLM-agentti saa samat työkalut (<code>get_schema</code>, <code>read_cypher</code>) Relaten MCP-palvelimelta. <button class="linkbtn" data-open>näytä kyselyt</button></p>`;
  box.querySelector(".x").onclick = () => { agentRun++; trailTimer.forEach(clearTimeout); box.hidden = true; clearPaint(); };
  box.querySelector("[data-open]").onclick = openEngine;
  const found = {};
  AGENT.forEach((a, i) => trailTimer.push(setTimeout(() => {
    if (id !== agentRun || !db) return;
    if (a.think) return addStep({ cls: "intro agent", html: `💭 ${esc(a.think)}` });
    if (a.memo) {
      return addStep({ cls: "final", html: `📝 <b>Muistio HR:lle, ma 30.11.</b><ul class="memo">` +
        `<li>Kotiinlähtö: ${esc(found.q2 || "")}</li><li>Toimiston sauna: ${esc(found.q5 || "")} Kulkuoikeudet ja kuluraportti tarkistettava.</li>` +
        `<li>Yöviesti #koko-firma: ${esc(found.q4 || "")} Viesti ei ole yhtiön kanta palkoista.</li><li>Kulut: ${esc(found.kulut || "")}</li></ul>` +
        `Jokainen kohta perustuu yllä oleviin kyselyihin, ei muistikuviin.` });
    }
    const qq = a.q ? QUESTIONS.find((x) => x.id === a.q) : null;
    const cypher = qq ? qq.cypher : a.cypher, label = a.label || `Agentti: read_cypher(${qq.label})`;
    const r = exec(label, cypher);
    if (r.error) return addStep({ cls: "bad", html: esc(r.error) });
    let sum;
    if (a.after) { const r2 = exec("Agentti: get_schema()", a.after); sum = a.sum(r, r2); } else sum = a.sum(r);
    found[a.q || "kulut"] = sum;
    if (a.paint) { clearPaint(); light(a.paint(r)); }
    const first = cypher.split("\n")[0];
    addStep({ cls: "hop tool", hop: `🔧 ${a.tool} · ${r.rows.length} riviä · ${fmtMs(r._ms)} ms`,
      html: `<code class="call">${highlight(first.length > 60 ? first.slice(0, 59) + "…" : first)}</code><span class="ev">→ ${esc(sum)}</span>` });
  }, i * 1300)));
}

function inspect(k) {
  const id = Number(k.slice(1));
  const r = exec("Klikattu solmu", "MATCH (n) WHERE id(n) = $id\nOPTIONAL MATCH (n)-[r]-(m)\nRETURN n, collect({type: type(r), out: startNode(r) = n, m: m}) AS naapurit", { id });
  if (r.error || !r.rows.length) return;
  const n = r.rows[0].n, nb = r.rows[0].naapurit.filter((x) => x.m);
  const box = $("#nodeinfo");
  box.hidden = false;
  const props = Object.entries(n.properties).filter(([key]) => key !== "icon");
  box.innerHTML = `<button class="x" aria-label="Sulje">×</button><h3>${esc(iconFor(n.labels[0], n.properties))} ${esc(n.properties.name || labelFor(n.labels[0], n.properties))} <small>:${esc(n.labels[0])}</small></h3>` +
    `<table>${props.map(([key, v]) => `<tr><th>${esc(key)}</th><td>${esc(fmtVal(v))}</td></tr>`).join("")}</table>` +
    `<ul>${nb.map((x) => `<li><code>${x.out ? `—[:${esc(x.type)}]→` : `←[:${esc(x.type)}]—`}</code> ${esc(iconFor(x.m.labels[0], x.m.properties))} ${esc(x.m.properties.name || labelFor(x.m.labels[0], x.m.properties))}</li>`).join("")}</ul>`;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); };
  const m = new Map([[k, GOLD]]);
  nb.forEach((x) => m.set(`n${x.m.id}`, ORANGE));
  paint(m, new Set(), GOLD, [[k]]);
}

function openEngine() { $("#engine").classList.add("open"); $("#scrim").hidden = false; }
function closeEngine() { $("#engine").classList.remove("open"); $("#scrim").hidden = true; }

// ---------- load ----------
async function load() {
  if (busy) return;
  busy = true;
  $("#load").disabled = true;
  $("#tick").classList.remove("dead");
  $("#dot").classList.remove("off");
  if (!db) {
    db = new RelateDb();
    logEntry({ label: "new RelateDb()", note: "Uusi tyhjä kanta WebAssembly-muistiin (:memory:)." });
  }
  netBase = performance.getEntriesByType("resource").length;
  clearPaint(); syncLogged = false;
  for (const s of STEPS) {
    exec(`Lataus: ${s.label}`, s.cypher, s.params);
    await sleep(380);
  }
  loaded = true; busy = false;
  $("#load").textContent = "✓ Pikkujoulut ladattu kantaan";
  renderTasks();

}

// ---------- own queries ----------
const CHIPS = [
  { label: "➕ Uusi vihje: Sanna nakkikioskilla 01.10", cypher: `MATCH (s:Person {name: 'Sanna'}), (pl:Place {name: 'Nakkikioski Yön Kuningas'})
CREATE (e:Evidence {id: 'E12', kind: 'kuva', t: datetime('2026-11-28T01:10'),
  text: 'Lukijan vihje: Sanna jonottaa nakkikioskilla.'})-[:AT]->(pl),
  (e)-[:SHOWS]->(s)
RETURN e`, after: "Avaa nyt uudelleen tehtävä “Kuka valehtelee kotiinlähdöstä?”" },
  { label: "Kuka oli missä klo 00–02?", cypher: `MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)
WHERE e.t >= datetime('2026-11-28T00:00') AND e.t < datetime('2026-11-28T02:00')
RETURN substring(toString(e.t), 11, 5) AS klo, p.name AS kuka, pl.name AS missä, e.kind AS todiste
ORDER BY klo` },
  { label: "Skeema", cypher: `MATCH (n) RETURN labels(n)[0] AS label, count(*) AS solmuja ORDER BY solmuja DESC` },
  { label: "Relate-versio", cypher: `CALL dbms.components() YIELD name, versions RETURN name, versions` },
];

// ---------- start ----------
function renderStatic() {
  $("#sunday").innerHTML = SUNDAY.map(([who, t, txt]) =>
    `<div class="msg"><b>${esc(who)}</b><span>${esc(txt)}</span><time>${esc(t)}</time></div>`).join("");
  renderTasks();
  $("#legend").innerHTML = Object.entries(STYLE).map(([k, v]) => `<span><i style="background:${v.c}"></i>${NAMES[k]}</span>`).join("");
  $("#stage").addEventListener("click", (e) => { if (!e.target.isConnected || e.target.closest(".card, .tick")) return; clearPaint(); $("#nodeinfo").hidden = true; });
  for (const b of document.querySelectorAll("[data-open-engine]")) b.onclick = openEngine;
  $("#engine-close").onclick = closeEngine;
  $("#scrim").onclick = closeEngine;
  snow();
  $("#chips").innerHTML = CHIPS.map((c, i) => `<button class="chip" data-i="${i}">${esc(c.label)}</button>`).join("");
  for (const b of document.querySelectorAll("#chips .chip")) b.onclick = () => {
    const c = CHIPS[Number(b.dataset.i)];
    $("#cq").value = c.cypher;
    runOwn(c.after);
  };
  $("#runcq").onclick = () => runOwn();
  $("#load").onclick = load;
}
function runOwn(after) {
  if (!db) { logEntry({ label: "Oma kysely", note: "Kanta on tyhjä tai tuhottu. Paina ensin Lataa." }); return; }
  const r = exec("Oma kysely", $("#cq").value, null, after ? esc(after) : "");
  if (!r.error) { const ids = idsIn(r.rows); if (ids.n.size) paint(new Map([...ids.n].map((k) => [k, GOLD])), ids.r, GOLD); }
}

async function start() {
  renderStatic();
  try {
    wasm = await init();
    db = new RelateDb();
    const r = run("CALL dbms.components() YIELD name, versions RETURN name, versions");
    const rel = r.rows.find((x) => x.name === "Relate");
    $("#ver").textContent = `Relate ${rel ? rel.versions[0] : "?"} · WebAssembly · :memory: · yksi välilehti`;
    $("#tick-ver").textContent = `Relate ${rel ? rel.versions[0] : "?"} · WASM`;
    logEntry({ label: "Yhteys kantaan", cypher: "CALL dbms.components() YIELD name, versions RETURN name, versions", r, ms: r._ms,
      note: "Kanta käynnistyi tähän välilehteen. Se on tyhjä, kunnes lataat pikkujoulut." });
    netBase = performance.getEntriesByType("resource").length;
    $("#m-nodes").textContent = "0"; $("#m-rels").textContent = "0";
    meters();
    $("#load").disabled = false;
    $("#load").textContent = "🎄 Lataa Fiktio Oy:n pikkujoulut";
    $("#dot").classList.add("on");
  } catch (e) {
    $("#ver").textContent = `WASM ei käynnistynyt: ${e.message}`;
    $("#load").textContent = "Selain ei tue WebAssemblyä";
  }
}
start();
