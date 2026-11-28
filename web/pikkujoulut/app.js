// Pikkujoulu-Rashomon: a fictional office-party mystery solved by Relate
// (embedded graph database, WebAssembly, :memory:) in the browser.
// Everything the page shows comes back from db.execute(); the right-hand
// "engine" panel logs every statement, its timings, rows and stats.
import { Sigma, Graph, forceAtlas2 } from "../vendor/vendor.js";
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
  while (log.children.length > 40) log.lastChild.remove();
  return el;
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
}
new PerformanceObserver(() => meters()).observe({ type: "resource", buffered: false });

// ---------- graph view (drawn from query results, never from data.js) ----------
const graph = new Graph({ multi: true });
const STYLE = {
  Person: { c: "#1f6f78", s: 13 }, Place: { c: "#5b4b8a", s: 10 }, Item: { c: "#c0392b", s: 12 },
  Evidence: { c: "#c9772b", s: 7 }, Message: { c: "#7a8a2a", s: 6 }, Claim: { c: "#8d96a0", s: 8 },
};
const NAMES = { Person: "henkilö", Place: "paikka", Item: "esine", Evidence: "todiste", Message: "viesti", Claim: "väite" };
const ICON = { kuitti: "🧾", taksikuitti: "🚕", kuva: "📸", video: "🎥", havainto: "👀", narikkalappu: "🎫", viesti: "📢" };
let sigma = null, hl = null, syncLogged = false;
const SMALL = new Set(["Evidence", "Message", "Claim"]); // labelled only when highlighted

function labelFor(label, p) {
  const klo = (t) => (t ? String(t).slice(11, 16) : "");
  if (label === "Evidence") return `${ICON[p.kind] || "•"} ${p.kind} ${klo(p.t)}`;
  if (label === "Message") return `“${p.text.length > 22 ? p.text.slice(0, 21) + "…" : p.text}”`;
  if (label === "Claim") return `“lähdin ${klo(p.left_at)}”`;
  if (label === "Person") return `${p.name} (${p.role})`;
  return p.name || p.id || label;
}

function sync() {
  const qn = "MATCH (n) RETURN id(n) AS id, labels(n)[0] AS label, properties(n) AS props";
  const qr = "MATCH (a)-[r]->(b) RETURN id(r) AS id, id(a) AS s, id(b) AS t, type(r) AS type";
  const ns = run(qn), rs = run(qr);
  if (!syncLogged && ns.rows.length) {
    syncLogged = true;
    logEntry({ label: "Piirretään graafi kannasta", cypher: `${qn};\n${qr}`, r: { ...ns, rows: ns.rows.slice(0, 0), columns: [] }, ms: ns._ms + rs._ms,
      note: `${ns.rows.length} solmua ja ${rs.rows.length} suhdetta haettu Relatesta. Nämä kaksi kyselyä ajetaan jokaisen kirjoituksen jälkeen.` });
  }
  $("#m-nodes").textContent = ns.rows.length;
  $("#m-rels").textContent = rs.rows.length;
  const keep = new Set(ns.rows.map((r) => `n${r.id}`));
  graph.forEachNode((k) => { if (!keep.has(k)) graph.dropNode(k); });
  const fresh = [];
  for (const { id, label, props } of ns.rows) {
    const k = `n${id}`;
    if (graph.hasNode(k)) { graph.mergeNodeAttributes(k, { props }); continue; }
    const st = STYLE[label] || { c: "#999", s: 6 };
    const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 30;
    graph.addNode(k, { label: labelFor(label, props), nodeType: label, props, color: st.c, size: st.s, x: Math.cos(a) * d, y: Math.sin(a) * d });
    fresh.push(k);
  }
  const keepE = new Set(rs.rows.map((r) => `r${r.id}`));
  graph.forEachEdge((k) => { if (!keepE.has(k)) graph.dropEdge(k); });
  for (const { id, s, t, type } of rs.rows) {
    const k = `r${id}`;
    if (!graph.hasEdge(k) && graph.hasNode(`n${s}`) && graph.hasNode(`n${t}`))
      graph.addEdgeWithKey(k, `n${s}`, `n${t}`, { relType: type, size: 1.2, type: "arrow" });
  }
  // Put new nodes next to an existing neighbour so the picture grows outwards.
  for (const k of fresh) {
    const nb = graph.neighbors(k).find((n) => !fresh.includes(n));
    if (nb) { const c = graph.getNodeAttributes(nb); graph.mergeNodeAttributes(k, { x: c.x + (Math.random() - 0.5) * 30, y: c.y + (Math.random() - 0.5) * 30 }); }
  }
  $("#empty").hidden = graph.order > 0;
  relayout();
}

let anim = 0;
function relayout() {
  if (!graph.order) { sigma && sigma.refresh(); return; }
  ensureSigma();
  const from = {};
  graph.forEachNode((k, a) => (from[k] = [a.x, a.y]));
  const pos = {};
  graph.forEachNode((k, a) => (pos[k] = { x: a.x, y: a.y }));
  const tmp = graph.copy();
  forceAtlas2.assign(tmp, { iterations: 120, settings: { gravity: 0.6, scalingRatio: 40, strongGravityMode: false, slowDown: 3, barnesHutOptimize: false, adjustSizes: false, linLogMode: false } });
  const to = {};
  tmp.forEachNode((k, a) => (to[k] = [a.x, a.y]));
  const id = ++anim, t0 = performance.now(), D = 450;
  const step = (now) => {
    if (id !== anim) return;
    const f = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - f, 3);
    graph.forEachNode((k) => {
      if (!to[k]) return;
      graph.setNodeAttribute(k, "x", from[k][0] + (to[k][0] - from[k][0]) * e);
      graph.setNodeAttribute(k, "y", from[k][1] + (to[k][1] - from[k][1]) * e);
    });
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function ensureSigma() {
  if (sigma) return;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  sigma = new Sigma(graph, $("#sigma"), {
    renderEdgeLabels: false, stagePadding: 30, labelDensity: 1, labelGridCellSize: 60, labelRenderedSizeThreshold: 0,
    defaultEdgeType: "arrow", defaultEdgeColor: dark ? "#3a4048" : "#d4cfc4",
    labelColor: { color: dark ? "#e8e6e1" : "#1c1f24" }, labelSize: 12, zIndex: true,
    nodeReducer: (k, a) => {
      if (!hl) return SMALL.has(a.nodeType) ? { ...a, label: "" } : a;
      const c = hl.nodes.get(k);
      if (c) return { ...a, color: c, size: a.size * 1.35, zIndex: 2, labelVisibility: "visible", highlighted: true };
      return { ...a, color: dark ? "#2a2f36" : "#e6e2da", label: "", zIndex: 0 };
    },
    edgeReducer: (k, a) => {
      if (!hl) return a;
      if (hl.edges.has(k)) {
        const [s, t] = graph.extremities(k), cs = hl.nodes.get(s), ct = hl.nodes.get(t);
        const color = cs && cs === ct ? cs : hl.edgeColor;
        return { ...a, color, size: 3.2, zIndex: 2, label: a.relType, labelVisibility: "visible" };
      }
      return { ...a, color: dark ? "#22262c" : "#efebe4", zIndex: 0 };
    },
  });
  sigma.setSetting("renderEdgeLabels", true);
  sigma.on("clickNode", ({ node }) => inspect(node));
  sigma.on("clickStage", () => { hl = null; sigma.refresh(); $("#nodeinfo").hidden = true; });
}

// Collect node/rel ids that came back in result rows.
function idsIn(v, out = { n: new Set(), r: new Set() }) {
  if (Array.isArray(v)) v.forEach((x) => idsIn(x, out));
  else if (v && typeof v === "object") {
    if (v.kind === "node") out.n.add(`n${v.id}`);
    else if (v.kind === "relationship") out.r.add(`r${v.id}`);
    else Object.values(v).forEach((x) => idsIn(x, out));
  }
  return out;
}

function paint(colors, relIds, edgeColor = "#e0a100") {
  const edges = new Set([...relIds].filter((k) => graph.hasEdge(k)));
  graph.forEachEdge((k, a, s, t) => { if (colors.has(s) && colors.has(t)) edges.add(k); });
  hl = { nodes: colors, edges, edgeColor };
  sigma && sigma.refresh();
}

const GOLD = "#e0a100", RED = "#d63a2f", GREEN = "#2e9e5b", ORANGE = "#e8772e";
const PAINTERS = {
  q1(rows) {
    const m = new Map(), r = new Set();
    for (const row of rows) {
      const ids = idsIn(row.p); ids.n.forEach((k) => m.set(k, GOLD)); ids.r.forEach((k) => r.add(k));
      idsIn(row.todistesolmut).n.forEach((k) => m.set(k, ORANGE));
      if (row.huivi) m.set(`n${row.huivi.id}`, RED);
      const last = row.p[row.p.length - 1]; m.set(`n${last.id}`, RED);
    }
    return [m, r, GOLD];
  },
  q2(rows) {
    const m = new Map();
    for (const row of rows) {
      const c = row["pitää_paikkansa"] ? GREEN : RED;
      m.set(`n${row.p.id}`, c); m.set(`n${row.c.id}`, c);
      idsIn(row.ristiriidat).n.forEach((k) => m.set(k, RED));
    }
    return [m, new Set(), RED];
  },
  q3(rows) {
    const m = new Map(), r = new Set();
    for (const row of rows) {
      const ids = idsIn(row.p); ids.n.forEach((k) => m.set(k, GOLD)); ids.r.forEach((k) => r.add(k));
      const root = row.p[row.p.length - 1]; m.set(`n${root.id}`, RED); m.set(`n${row.kuka.id}`, RED);
    }
    return [m, r, GOLD];
  },
};

function ask(q) {
  if (!db || !loaded || busy) return;
  const r = exec(q.label, q.cypher);
  const box = $("#answer");
  box.hidden = false;
  if (r.error) { box.innerHTML = `<b>Virhe kannasta:</b> ${esc(r.error)}`; return; }
  box.innerHTML = `<p>${q.answer(r.rows)}</p><p class="proof">↳ Vastaus tuli Relatesta: ${r.rows.length} riviä, ${fmtMs(r._ms)} ms, ajettu tässä selaimessa. Cypher näkyy konepellissä.</p>`;
  const [m, rel, ec] = PAINTERS[q.id](r.rows);
  paint(m, rel, ec);
  for (const b of document.querySelectorAll(".qs button")) b.classList.toggle("on", b.dataset.id === q.id);
}

function inspect(k) {
  const id = Number(k.slice(1));
  const r = exec("Klikattu solmu", "MATCH (n) WHERE id(n) = $id\nOPTIONAL MATCH (n)-[r]-(m)\nRETURN n, collect({type: type(r), out: startNode(r) = n, m: m}) AS naapurit", { id });
  if (r.error || !r.rows.length) return;
  const n = r.rows[0].n, nb = r.rows[0].naapurit.filter((x) => x.m);
  const box = $("#nodeinfo");
  box.hidden = false;
  box.innerHTML = `<h3>${esc(labelFor(n.labels[0], n.properties))} <small>:${esc(n.labels[0])}</small></h3>` +
    `<table>${Object.entries(n.properties).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(fmtVal(v))}</td></tr>`).join("")}</table>` +
    `<ul>${nb.map((x) => `<li>${x.out ? `—[:${esc(x.type)}]→` : `←[:${esc(x.type)}]—`} ${esc(labelFor(x.m.labels[0], x.m.properties))}</li>`).join("")}</ul>`;
  const m = new Map([[k, GOLD]]);
  nb.forEach((x) => m.set(`n${x.m.id}`, ORANGE));
  paint(m, new Set());
}

// ---------- load / wipe ----------
async function load() {
  if (busy) return;
  busy = true;
  $("#load").disabled = true; $("#wipe").disabled = true;
  if (!db) {
    db = new RelateDb();
    logEntry({ label: "new RelateDb()", note: "Uusi tyhjä kanta WebAssembly-muistiin (:memory:)." });
  }
  netBase = performance.getEntriesByType("resource").length;
  hl = null; syncLogged = false;
  for (const s of STEPS) {
    exec(`Lataus: ${s.label}`, s.cypher, s.params);
    await sleep(380);
  }
  loaded = true; busy = false;
  $("#load").textContent = "✓ Pikkujoulut ladattu kantaan";
  $("#wipe").disabled = false;
  for (const b of document.querySelectorAll(".qs button")) b.disabled = false;
  $("#own").open = true;
  $("#qs").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function wipe() {
  if (!db || busy) return;
  busy = true;
  $("#wipe").disabled = true;
  for (const b of document.querySelectorAll(".qs button")) { b.disabled = true; b.classList.remove("on"); }
  hl = null;
  const r = exec("🔥 Tuhoa todisteet", "MATCH (n) DETACH DELETE n");
  const st = r.stats || {};
  // Animate what the database already did: everything is gone.
  const t0 = performance.now();
  await new Promise((res) => {
    const f = (now) => {
      const p = Math.min(1, (now - t0) / 700);
      graph.forEachNode((k, a) => graph.mergeNodeAttributes(k, { color: RED, size: Math.max(0.1, (a.size || 6) * (1 - p * 0.25)) }));
      if (p < 1) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
  exec("Tarkistus", "MATCH (n) RETURN count(n) AS solmuja_jäljellä");
  const old = db;
  old.free(); db = null; loaded = false;
  let err = "ei virhettä?";
  try { old.execute("MATCH (n) RETURN count(n)", null); } catch (e) { err = e.message || String(e); }
  logEntry({ label: "db.free()", note: `Kanta vapautettu WebAssembly-muistista. Yritys kysyä vapautetulta kannalta: <code>${esc(err)}</code>` });
  const net = performance.getEntriesByType("resource").length - netBase;
  $("#wipestats").textContent = `${st.nodes_deleted || 0} solmua ja ${st.relationships_deleted || 0} suhdetta poistettu. Verkkopyyntöjä koko demon aikana: ${net}.`;
  const fl = $("#wipeflash");
  fl.classList.add("on");
  graph.clear(); sigma && sigma.refresh();
  $("#m-nodes").textContent = "0"; $("#m-rels").textContent = "0";
  $("#empty").hidden = false; $("#answer").hidden = true; $("#nodeinfo").hidden = true;
  $("#dot").classList.add("off");
  $("#ver").textContent = "kanta tuhottu · paina Lataa aloittaaksesi alusta";
  setTimeout(() => fl.classList.remove("on"), 3200);
  $("#load").textContent = "🎄 Lataa pikkujoulut uudelleen";
  $("#load").disabled = false;
  busy = false;
}

// ---------- own queries ----------
const CHIPS = [
  { label: "➕ Uusi vihje: Sanna nakkikioskilla 01.10", cypher: `MATCH (s:Person {name: 'Sanna'}), (pl:Place {name: 'Nakkikioski Yön Kuningas'})
CREATE (e:Evidence {id: 'E12', kind: 'kuva', t: datetime('2026-11-28T01:10'),
  text: 'Lukijan vihje: Sanna jonottaa nakkikioskilla.'})-[:AT]->(pl),
  (e)-[:SHOWS]->(s)
RETURN e`, after: "Aja nyt uudelleen “Kuka valehtelee kotiinlähdöstä?”" },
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
  $("#qs").innerHTML = QUESTIONS.map((q) => `<button class="btn q" data-id="${q.id}" disabled>${esc(q.label)}</button>`).join("");
  for (const b of document.querySelectorAll(".qs button")) b.onclick = () => ask(QUESTIONS.find((q) => q.id === b.dataset.id));
  $("#legend").innerHTML = Object.entries(STYLE).map(([k, v]) => `<span><i style="background:${v.c}"></i>${NAMES[k]}</span>`).join("");
  $("#chips").innerHTML = CHIPS.map((c, i) => `<button class="chip" data-i="${i}">${esc(c.label)}</button>`).join("");
  for (const b of document.querySelectorAll("#chips .chip")) b.onclick = () => {
    const c = CHIPS[Number(b.dataset.i)];
    $("#cq").value = c.cypher;
    runOwn(c.after);
  };
  $("#runcq").onclick = () => runOwn();
  $("#load").onclick = load;
  $("#wipe").onclick = wipe;
}
function runOwn(after) {
  if (!db) { logEntry({ label: "Oma kysely", note: "Kanta on tyhjä tai tuhottu. Paina ensin Lataa." }); return; }
  const r = exec("Oma kysely", $("#cq").value, null, after ? esc(after) : "");
  if (!r.error) { const ids = idsIn(r.rows); if (ids.n.size) paint(new Map([...ids.n].map((k) => [k, GOLD])), ids.r); }
}

async function start() {
  renderStatic();
  try {
    wasm = await init();
    db = new RelateDb();
    const r = run("CALL dbms.components() YIELD name, versions RETURN name, versions");
    const rel = r.rows.find((x) => x.name === "Relate");
    $("#ver").textContent = `Relate ${rel ? rel.versions[0] : "?"} · WebAssembly · :memory: · yksi välilehti`;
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
