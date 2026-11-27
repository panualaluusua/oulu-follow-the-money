import { Anthropic, Sigma, Graph } from "./vendor/vendor.js";
import init, { RelateDb } from "./vendor/relate/relate.js";
import { loadGraph, readQuery, SCHEMA } from "./graphdb.js";
import { embed } from "./embed.js";

// ---------- i18n ----------
const T = {
  fi: {
    nav_stories: "Tarinat", nav_explore: "Tutki", nav_ask: "Kysy", nav_about: "Menetelmä",
    hero_title: "Minne Oulun seudun verorahat virtaavat?",
    hero_lede: "Oulun, Limingan, Iin ja Pohjois-Pohjanmaan hyvinvointialueen ostolaskut 2022–2025 sekä EU-tason hankintapäätökset samassa graafissa. Jokainen luku on avoimesta datasta ja jokaisen takana on Cypher-kysely, jonka voit ajaa itse tässä selaimessa.",
    loading: "Ladataan Relate-graafia selaimeen…", loaded: (s, n) => `Relate-graafi valmiina selaimessa: ${n} suhdetta, ${s} s.`,
    framing: "Puhumme kiinnostavista kuvioista, emme väärinkäytöksistä. Yksityiset elinkeinonharjoittajat näytetään vain koottuna.",
    stories_h: "Tarinat datasta", explore_h: "Tutki graafia",
    explore_p: "Hae yksikköä, toimittajaa tai hankintaa. Yksiköt ja hankintailmoitukset haetaan Relaten vektori-indeksillä, joten \"konevuokra\" löytää myös \"Koneiden ja laitteiden vuokrat\". Klikkaa solmua laajentaaksesi.",
    search: "Hae", panel_empty: "Valitse solmu.", own_query: "Kirjoita oma Cypher-kysely (vain luku)", run: "Aja",
    ask_h: "Kysy agentilta",
    ask_p: "Agentti kirjoittaa Cypher-kyselyjä samaan selaimen Relate-graafiin ja näyttää jokaisen kyselyn. Se käyttää omaa Anthropic API -avaintasi: avain pysyy vain tämän välilehden muistissa ja lähtee ainoastaan osoitteeseen api.anthropic.com.",
    ask_btn: "Kysy", about_h: "Menetelmä, lähteet ja rajoitukset",
    foot: "Data CC BY 4.0: Oulun kaupunki, Limingan kunta, Iin kunta, Valtiokonttori/Hansel (Tutkihankintoja). Hankintailmoitukset: TED, EU:n julkaisutoimisto. Graafitietokanta: Relate.",
    show_cypher: "Näytä Cypher", run_live: "Aja selaimessa", precomputed: "Tulokset koko graafista (163 308 maksusuhdetta).",
    live: (ms, n) => `Ajettu selaimessa ${ms} ms, ${n} riviä. Selaimen graafissa ovat maksut ≥ 5 000 € (noin 98 % rahasta), joten luvut voivat poiketa hieman.`,
    wait_graph: "Graafi latautuu vielä…", kpi_eur: "laskutettu 2022–2025", kpi_sup: "toimittajaa", kpi_units: "yksikköä",
    kpi_notices: "EU-hankintailmoitusta", kpi_buyers: "ostajaa",
    q_ph: "esim. maanrakennus, Destia, joukkoliikenne", ask_ph: "Kysy rahavirroista…",
    no_key: "Lisää ensin Anthropic API -avain.", thinking: "Agentti miettii…",
    unit: "Yksikkö", supplier: "Toimittaja", notice: "Hankintailmoitus", buyer: "Ostaja",
    by_year: "Vuosittain", top_sup: "Suurimmat toimittajat", top_units: "Maksavat yksiköt", won: "EU-hankintapäätökset",
    accounts: "Tilit", similar: "Mahdolliset nimimuutokset", winners: "Voittajat", winners_billing: "Voittajien laskutus tältä ostajalta",
    anon_note: "Tämä solmu kokoaa yksityiset elinkeinonharjoittajat yhteen. Yksittäisiä henkilöitä ei näytetä.",
    expand_hint: "Klikkaa solmua graafissa laajentaaksesi.", total: "Yhteensä", open_ted: "Avaa TED:ssä",
    s1_headline: (y1, p1, y2, p2) => `Vuonna ${y1} ${p1} % näiden tilien rahasta meni toimittajille, joilla ei ole Oulun EU-tason hankintapäätöstä tässä aineistossa. Vuonna ${y2} osuus oli ${p2} %.`,
    s2_headline: (u, e) => `Suurin osa Maanrakennuksen toimittajista laskuttaa vuonna 2025 yksikköä "${u}" (${e}).`,
    examples: ["Mitkä toimittajat laskuttavat sekä Oulua että Liminkaa ja kumpi on kilpailuttanut ne EU-tasolla?",
               "Miten Oulun Liikennealueiden kunnossapidon toimittajat muuttuivat 2022–2025?",
               "Etsi joukkoliikenteeseen liittyvät hankintailmoitukset ja paljonko voittajille on maksettu."],
  },
  en: {
    nav_stories: "Stories", nav_explore: "Explore", nav_ask: "Ask", nav_about: "Method",
    hero_title: "Where does the Oulu region's tax money go?",
    hero_lede: "Purchase invoices 2022–2025 of Oulu, Liminka, Ii and the North Ostrobothnia wellbeing services county, joined with EU-level award notices in one graph. Every number comes from open data and every number has a Cypher query behind it that you can run yourself, right here in the browser.",
    loading: "Loading the Relate graph into your browser…", loaded: (s, n) => `Relate graph ready in your browser: ${n} relationships in ${s} s.`,
    framing: "We talk about interesting patterns, not wrongdoing. Sole traders are only shown aggregated.",
    stories_h: "Stories from the data", explore_h: "Explore the graph",
    explore_p: "Search for a unit, supplier or tender. Units and notices are found with Relate's vector index, so \"konevuokra\" also finds \"Koneiden ja laitteiden vuokrat\". Click a node to expand it.",
    search: "Search", panel_empty: "Pick a node.", own_query: "Write your own Cypher query (read-only)", run: "Run",
    ask_h: "Ask the agent",
    ask_p: "The agent writes Cypher against the same in-browser Relate graph and shows every query it runs. It uses your own Anthropic API key: the key stays in this tab's memory only and is sent only to api.anthropic.com.",
    ask_btn: "Ask", about_h: "Method, sources and limitations",
    foot: "Data CC BY 4.0: City of Oulu, Municipality of Liminka, Municipality of Ii, State Treasury/Hansel (Tutkihankintoja). Award notices: TED, Publications Office of the EU. Graph database: Relate.",
    show_cypher: "Show Cypher", run_live: "Run in browser", precomputed: "Results from the full graph (163,308 payment relationships).",
    live: (ms, n) => `Ran in your browser in ${ms} ms, ${n} rows. The browser graph holds payments ≥ €5,000 (about 98 % of the money), so numbers can differ slightly.`,
    wait_graph: "The graph is still loading…", kpi_eur: "invoiced 2022–2025", kpi_sup: "suppliers", kpi_units: "units",
    kpi_notices: "EU award notices", kpi_buyers: "buyers",
    q_ph: "e.g. maanrakennus, Destia, joukkoliikenne", ask_ph: "Ask about the money flows…",
    no_key: "Add an Anthropic API key first.", thinking: "The agent is thinking…",
    unit: "Unit", supplier: "Supplier", notice: "Award notice", buyer: "Buyer",
    by_year: "By year", top_sup: "Largest suppliers", top_units: "Paying units", won: "EU award notices won",
    accounts: "Accounts", similar: "Possible renames", winners: "Winners", winners_billing: "Winners' invoicing from this buyer",
    anon_note: "This node aggregates sole traders. Individual people are never shown.",
    expand_hint: "Click a node in the graph to expand it.", total: "Total", open_ted: "Open in TED",
    s1_headline: (y1, p1, y2, p2) => `In ${y1}, ${p1} % of the money on these accounts went to suppliers with no Oulu EU-level award in this data. In ${y2} the share was ${p2} %.`,
    s2_headline: (u, e) => `Most of Maanrakennus's suppliers bill "${u}" in 2025 (${e}).`,
    examples: ["Which suppliers bill both Oulu and Liminka, and which of the two has an EU-level award with them?",
               "How did the suppliers of Oulu's road maintenance (Liikennealueet) change from 2022 to 2025?",
               "Find award notices about public transport and how much their winners have been paid."],
  },
};
let lang = (() => { try { return localStorage.getItem("lang") || "fi"; } catch { return "fi"; } })();
const t = (k, ...a) => { const v = T[lang][k]; return typeof v === "function" ? v(...a) : v; };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nf = () => new Intl.NumberFormat(lang === "fi" ? "fi-FI" : "en-GB");
const eur = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toLocaleString(lang === "fi" ? "fi-FI" : "en-GB", { maximumFractionDigits: 1 })} M€`;
  if (a >= 1e3) return `${Math.round(v / 1e3).toLocaleString(lang === "fi" ? "fi-FI" : "en-GB")} k€`;
  return `${Math.round(v)} €`;
};

let DB = null, STORIES = null, DATA = null;

function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { const v = T[lang][el.dataset.i18n]; if (typeof v === "string") el.textContent = v; });
  $("#lang").textContent = lang === "fi" ? "EN" : "FI";
  $("#q").placeholder = t("q_ph");
  $("#question").placeholder = t("ask_ph");
  $("#examples").innerHTML = t("examples").map((e) => `<button class="hit" type="button">${esc(e)}</button>`).join("");
  $("#examples").querySelectorAll("button").forEach((b) => b.onclick = () => { $("#question").value = b.textContent; });
  if (STORIES) { renderKpis(); renderStories(); }
  renderAbout();
  if (DB) $("#loadtxt").textContent = t("loaded", LOAD_S, nf().format(DATA.paid.length + DATA.won.length + DATA.awarded.length + DATA.similar.length + DATA.units.length));
}
$("#lang").onclick = () => { lang = lang === "fi" ? "en" : "fi"; try { localStorage.setItem("lang", lang); } catch {} applyLang(); };

// ---------- tables & charts ----------
function table(rows, max = 50) {
  if (!rows || !rows.length) return `<p class="muted">–</p>`;
  const cols = Object.keys(rows[0]);
  const isNum = (c) => rows.every((r) => typeof r[c] === "number" || r[c] == null);
  const fmt = (c, v) => {
    if (Array.isArray(v)) return esc(v.join(", "));
    if (typeof v === "number") return /eur/i.test(c) ? eur(v) : (c === "year" || c === "from" || c === "until" ? v : nf().format(v));
    return esc(v);
  };
  return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th class="${isNum(c) ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>` +
    rows.slice(0, max).map((r) => `<tr>${cols.map((c) => `<td class="${isNum(c) ? "num" : ""}">${fmt(c, r[c])}</td>`).join("")}</tr>`).join("") +
    `</tbody></table></div>`;
}

function stacked(rows) {
  const years = [...new Set(rows.map((r) => r.year))].sort();
  const groups = ["Toimittajalla Oulun EU-hankintapäätös", "EU-hankintapäätöstä ei löydy", "Yksityiset elinkeinonharjoittajat (koottu)"];
  const labels = lang === "fi" ? groups : ["Supplier has an Oulu EU award", "No EU award found", "Sole traders (aggregated)"];
  const colors = ["var(--c1)", "var(--c2)", "var(--c3)"];
  const tot = (y) => rows.filter((r) => r.year === y).reduce((a, r) => a + r.eur, 0);
  const max = Math.max(...years.map(tot));
  const W = 640, H = 230, bw = 90, gap = (W - 60 - years.length * bw) / (years.length - 1 || 1);
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H + 30}" role="img" aria-label="stacked bars">`;
  years.forEach((y, i) => {
    const x = 50 + i * (bw + gap); let yy = H;
    groups.forEach((g, gi) => {
      const v = rows.find((r) => r.year === y && r.group === g)?.eur || 0;
      const h = (v / max) * (H - 20);
      yy -= h;
      svg += `<rect x="${x}" y="${yy}" width="${bw}" height="${h}" fill="${colors[gi]}"><title>${esc(labels[gi])}: ${eur(v)}</title></rect>`;
      if (h > 16) svg += `<text x="${x + bw / 2}" y="${yy + h / 2 + 4}" text-anchor="middle" style="fill:#fff">${Math.round((100 * v) / tot(y))} %</text>`;
    });
    svg += `<text x="${x + bw / 2}" y="${H + 18}" text-anchor="middle" class="ax">${y}</text>`;
    svg += `<text x="${x + bw / 2}" y="${yy - 6}" text-anchor="middle" class="ax">${eur(tot(y))}</text>`;
  });
  svg += `</svg>`;
  const legend = `<div class="legend">${labels.map((l, i) => `<span><i style="background:${colors[i]}"></i>${esc(l)}</span>`).join("")}</div>`;
  return svg + legend;
}

function hbars(rows, labelKey, valKey) {
  const max = Math.max(...rows.map((r) => r[valKey]));
  const W = 640, rh = 24, H = rows.length * rh + 6, lw = 230;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="bars">`;
  rows.forEach((r, i) => {
    const w = ((W - lw - 70) * r[valKey]) / max, y = i * rh + 3;
    svg += `<text x="${lw - 8}" y="${y + 15}" text-anchor="end">${esc(String(r[labelKey]).slice(0, 34))}</text>`;
    svg += `<rect x="${lw}" y="${y + 3}" width="${w}" height="${rh - 8}" rx="3" fill="var(--c1)"></rect>`;
    svg += `<text x="${lw + w + 6}" y="${y + 15}" class="ax">${eur(r[valKey])}</text>`;
  });
  return svg + `</svg>`;
}

function headline(s) {
  if (s.id.startsWith("01")) {
    const years = [...new Set(s.rows.map((r) => r.year))].sort();
    const share = (y) => { const rs = s.rows.filter((r) => r.year === y); const tot = rs.reduce((a, r) => a + r.eur, 0);
      return Math.round((100 * (rs.find((r) => r.group === "EU-hankintapäätöstä ei löydy")?.eur || 0)) / tot); };
    return t("s1_headline", years[0], share(years[0]), years.at(-1), share(years.at(-1)));
  }
  if (s.id.startsWith("02") && s.rows[0]) return t("s2_headline", s.rows[0].unit_2025, eur(s.rows[0].eur_2025));
  return "";
}

function visual(s, rows) {
  if (s.chart === "stacked") return stacked(rows) + `<details><summary>${lang === "fi" ? "Taulukko" : "Table"}</summary>${table(rows)}</details>`;
  if (s.chart === "bar") return hbars(rows, Object.keys(rows[0])[0], Object.keys(rows[0]).find((k) => /eur/.test(k)));
  return table(rows, 15);
}

function renderKpis() {
  const g = STORIES.graph;
  const tot = STORIES.total_eur;
  const k = [[eur(tot), t("kpi_eur")], [nf().format(g.Supplier), t("kpi_sup")], [nf().format(g.Unit), t("kpi_units")],
             [nf().format(g.Notice), t("kpi_notices")], [g.Buyer, t("kpi_buyers")]];
  $("#kpis").innerHTML = k.map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${esc(s)}</span></div>`).join("");
}

function renderStories() {
  $("#storylist").innerHTML = STORIES.stories.map((s, i) => `
    <article class="story" id="story-${i}">
      <h3>${esc(s["title_" + lang])}</h3>
      <p class="lead">${esc(s["lead_" + lang])}</p>
      ${headline(s) ? `<p class="headline"><strong>${esc(headline(s))}</strong></p>` : ""}
      <div class="vis">${s.rows.length ? visual(s, s.rows) : ""}</div>
      <p class="caveat">${esc(s["caveat_" + lang] || s.caveat_fi || "")}</p>
      <div class="actions">
        <button class="btn ghost" data-act="cy">${t("show_cypher")}</button>
        <button class="btn" data-act="run">${t("run_live")}</button>
        <span class="muted status">${t("precomputed")}</span>
      </div>
      <pre hidden>${esc(s.cypher)}</pre>
      <div class="liveout"></div>
    </article>`).join("");
  STORIES.stories.forEach((s, i) => {
    const el = $(`#story-${i}`);
    el.querySelector('[data-act="cy"]').onclick = () => { const p = el.querySelector("pre"); p.hidden = !p.hidden; };
    el.querySelector('[data-act="run"]').onclick = () => {
      if (!DB) { el.querySelector(".status").textContent = t("wait_graph"); return; }
      const t0 = performance.now(); const r = readQuery(DB, s.cypher); const ms = Math.round(performance.now() - t0);
      if (r.error) { el.querySelector(".liveout").innerHTML = `<pre>${esc(r.error)}</pre>`; return; }
      el.querySelector(".vis").innerHTML = visual(s, r.rows);
      el.querySelector(".status").textContent = t("live", ms, r.rows.length);
    };
  });
}

// ---------- explore ----------
const q = (cy, p) => { const r = readQuery(DB, cy, p); if (r.error) throw new Error(r.error); return r.rows; };
const graph = new Graph();
let sigma = null;
const COLORS = { Buyer: "#5b4b8a", Unit: "#1f6f78", Supplier: "#c9772b", Notice: "#7a8a2a", anon: "#9aa3ad" };

function ensureSigma() {
  if (sigma) return;
  sigma = new Sigma(graph, $("#sigma"), { renderEdgeLabels: false, stagePadding: 50, labelDensity: 0.6, labelRenderedSizeThreshold: 6,
    defaultEdgeColor: "#c9c4b8", labelColor: { color: getComputedStyle(document.body).color } });
  sigma.on("clickNode", ({ node }) => focus(node));
}

// Deterministic radial layout: new neighbours are placed on rings around the
// node they were expanded from, so the picture stays stable while you click.
const ringCount = {};
function addNode(key, label, type, size, near) {
  if (graph.hasNode(key)) { graph.mergeNodeAttributes(key, { size: Math.max(graph.getNodeAttribute(key, "size"), size) }); return; }
  let x = 0, y = 0;
  if (near && graph.hasNode(near)) {
    const c = graph.getNodeAttributes(near), i = (ringCount[near] = (ringCount[near] || 0) + 1);
    const ring = Math.floor((i - 1) / 12), a = ((i - 1) % 12) * (Math.PI / 6) + ring * 0.26 + (c.x || c.y ? Math.atan2(c.y, c.x) : 0);
    const r = 160 + ring * 70;
    x = c.x + r * Math.cos(a); y = c.y + r * Math.sin(a);
  } else if (graph.order) { x = (Math.random() - 0.5) * 400; y = (Math.random() - 0.5) * 400; }
  graph.addNode(key, { label: label.length > 40 ? label.slice(0, 38) + "…" : label, x, y, size,
    color: key.startsWith("S:anon") ? COLORS.anon : COLORS[type], nodeType: type });
}
const addEdge = (a, b, w = 1) => { if (!graph.hasEdge(a, b)) graph.addEdge(a, b, { size: Math.max(0.5, Math.min(6, w)) }); };
const sz = (v) => 3 + Math.min(10, Math.max(0, Math.log10(Math.max(1, Math.abs(v))) - 3) * 2.2);

function layout() { if (sigma) sigma.refresh(); }

function yearTable(rows) {
  return table(rows.map((r) => ({ [lang === "fi" ? "vuosi" : "year"]: r.y, eur: r.e })));
}

function focus(key) {
  ensureSigma();
  const [type, ...rest] = key.split(":");
  const id = rest.join(":");
  let html = "";
  if (type === "U") {
    const [u] = q("MATCH (u:Unit {id: $id}) RETURN u.name AS name, u.buyer AS buyer, u.firstYear AS f, u.lastYear AS l, u.eur AS eur", { id });
    addNode(key, u.name, "Unit", sz(u.eur));
    addNode("B:" + u.buyer, u.buyer, "Buyer", 12, key); addEdge(key, "B:" + u.buyer, 2);
    const sup = q("MATCH (u:Unit {id: $id})-[p:PAID]->(s:Supplier) RETURN s.id AS id, s.name AS name, sum(p.eur) AS e ORDER BY e DESC LIMIT 15", { id });
    sup.forEach((s) => { addNode("S:" + s.id, s.name, "Supplier", sz(s.e), key); addEdge(key, "S:" + s.id, sz(s.e) / 4); });
    const sim = q("MATCH (u:Unit {id: $id})-[r:SIMILAR]-(o:Unit) RETURN o.id AS id, o.name AS name, o.firstYear AS f, o.lastYear AS l, r.score AS s", { id });
    sim.forEach((o) => { addNode("U:" + o.id, o.name, "Unit", 8, key); addEdge(key, "U:" + o.id, 1); });
    const years = q("MATCH (u:Unit {id: $id})-[p:PAID]->() RETURN p.year AS y, sum(p.eur) AS e ORDER BY y", { id });
    const acc = q("MATCH (u:Unit {id: $id})-[p:PAID]->() RETURN p.account AS account, sum(p.eur) AS eur ORDER BY eur DESC LIMIT 6", { id });
    html = `<p class="muted">${t("unit")} · ${esc(u.buyer)} · ${u.f}–${u.l}</p><h3>${esc(u.name)}</h3>
      <h4>${t("by_year")}</h4>${yearTable(years)}<h4>${t("top_sup")}</h4>${table(sup.slice(0, 8).map((s) => ({ supplier: s.name, eur: s.e })))}
      <h4>${t("accounts")}</h4>${table(acc)}${sim.length ? `<h4>${t("similar")}</h4>${table(sim.map((o) => ({ unit: o.name, years: `${o.f}–${o.l}`, score: o.s })))}` : ""}`;
  } else if (type === "S") {
    const [s] = q("MATCH (s:Supplier {id: $id}) RETURN s.name AS name, s.ytunnus AS yt, s.kind AS kind, s.eur AS eur", { id });
    addNode(key, s.name, "Supplier", sz(s.eur));
    const units = q("MATCH (u:Unit)-[p:PAID]->(s:Supplier {id: $id}) RETURN u.id AS id, u.name AS name, u.buyer AS buyer, sum(p.eur) AS e ORDER BY e DESC LIMIT 15", { id });
    units.forEach((u) => { addNode("U:" + u.id, u.name, "Unit", sz(u.e), key); addEdge("U:" + u.id, key, sz(u.e) / 4); });
    const won = q("MATCH (s:Supplier {id: $id})-[:WON]->(n:Notice)-[:AWARDED_BY]->(b:Buyer) RETURN n.id AS id, n.title AS title, n.date AS date, n.url AS url, b.name AS buyer ORDER BY date DESC", { id });
    won.slice(0, 12).forEach((n) => { addNode("N:" + n.id, n.title, "Notice", 7, key); addEdge(key, "N:" + n.id, 1); addNode("B:" + n.buyer, n.buyer, "Buyer", 12, "N:" + n.id); addEdge("N:" + n.id, "B:" + n.buyer, 1); });
    const byb = q("MATCH (u:Unit)-[p:PAID]->(s:Supplier {id: $id}) RETURN u.buyer AS buyer, p.year AS year, sum(p.eur) AS eur ORDER BY buyer, year", { id });
    html = `<p class="muted">${t("supplier")}${s.yt ? " · Y-tunnus " + esc(s.yt) : ""}</p><h3>${esc(s.name)}</h3>
      ${s.kind === "aggregated" ? `<p class="caveat">${t("anon_note")}</p>` : ""}
      <h4>${t("by_year")}</h4>${table(byb)}<h4>${t("top_units")}</h4>${table(units.slice(0, 8).map((u) => ({ unit: u.name, buyer: u.buyer, eur: u.e })))}
      ${won.length ? `<h4>${t("won")}</h4><ul>${won.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="muted">${esc(n.buyer)}, ${esc(n.date)}</span></li>`).join("")}</ul>` : ""}`;
  } else if (type === "N") {
    const [n] = q("MATCH (n:Notice {id: $id})-[:AWARDED_BY]->(b:Buyer) RETURN n.title AS title, n.date AS date, n.url AS url, n.cpv AS cpv, b.name AS buyer", { id });
    addNode(key, n.title, "Notice", 9); addNode("B:" + n.buyer, n.buyer, "Buyer", 12, key); addEdge(key, "B:" + n.buyer, 1);
    const w = q("MATCH (s:Supplier)-[:WON]->(n:Notice {id: $id}) RETURN s.id AS id, s.name AS name, s.eur AS eur", { id });
    w.forEach((s) => { addNode("S:" + s.id, s.name, "Supplier", sz(s.eur), key); addEdge("S:" + s.id, key, 1); });
    const bill = q("MATCH (s:Supplier)-[:WON]->(n:Notice {id: $id})-[:AWARDED_BY]->(b:Buyer)<-[:OF]-(u:Unit)-[p:PAID]->(s) RETURN p.year AS year, round(sum(p.eur)) AS eur ORDER BY year", { id });
    html = `<p class="muted">${t("notice")} · ${esc(n.buyer)} · ${esc(n.date)} · CPV ${esc(n.cpv)}</p><h3>${esc(n.title)}</h3>
      <p><a href="${esc(n.url)}" target="_blank" rel="noopener">${t("open_ted")}</a></p>
      <h4>${t("winners")}</h4>${table(w.map((s) => ({ supplier: s.name })))}<h4>${t("winners_billing")}</h4>${table(bill)}
      <p class="muted">${lang === "fi" ? "Laskutus kattaa kaikki voittajien laskut ostajalta, ei vain tätä sopimusta." : "Invoicing covers all of the winners' invoices to this buyer, not only this contract."}</p>`;
  } else if (type === "B") {
    addNode(key, id, "Buyer", 13);
    const units = q("MATCH (u:Unit)-[:OF]->(b:Buyer {name: $id}) RETURN u.id AS id, u.name AS name, u.eur AS e ORDER BY e DESC LIMIT 20", { id });
    units.forEach((u) => { addNode("U:" + u.id, u.name, "Unit", sz(u.e), key); addEdge("U:" + u.id, key, 1); });
    const years = q("MATCH (u:Unit)-[:OF]->(b:Buyer {name: $id}) MATCH (u)-[p:PAID]->() RETURN p.year AS y, sum(p.eur) AS e ORDER BY y", { id });
    html = `<p class="muted">${t("buyer")}</p><h3>${esc(id)}</h3><h4>${t("by_year")}</h4>${yearTable(years)}<h4>${t("top_units")}</h4>${table(units.slice(0, 10).map((u) => ({ unit: u.name, eur: u.e })))}`;
  }
  $("#panel").innerHTML = html + `<p class="muted">${t("expand_hint")}</p>`;
  graph.forEachNode((n) => graph.setNodeAttribute(n, "highlighted", n === key));
  layout();
}

function search(text) {
  const v = embed(text);
  const units = q("CALL db.index.vector.queryNodes('unit_emb', 6, $v) YIELD node, score RETURN node.id AS id, node.name AS name, node.buyer AS buyer, score", { v });
  const notices = q("CALL db.index.vector.queryNodes('notice_emb', 4, $v) YIELD node, score RETURN node.id AS id, node.title AS name, node.date AS date, score", { v });
  const sups = q("MATCH (s:Supplier) WHERE toLower(s.name) CONTAINS toLower($t) RETURN s.id AS id, s.name AS name, s.eur AS eur ORDER BY eur DESC LIMIT 6", { t: text });
  const chip = (k, label, sub) => `<button class="hit" data-k="${esc(k)}">${esc(label)} <small>${esc(sub)}</small></button>`;
  $("#hits").innerHTML = [
    ...units.map((u) => chip("U:" + u.id, u.name, u.buyer.split(" ")[0])),
    ...sups.map((s) => chip("S:" + s.id, s.name, eur(s.eur))),
    ...notices.map((n) => chip("N:" + n.id, n.name.slice(0, 60), n.date)),
  ].join("");
  $("#hits").querySelectorAll("button").forEach((b) => b.onclick = () => { graph.clear(); for (const k in ringCount) delete ringCount[k]; focus(b.dataset.k); });
}
$("#searchform").onsubmit = (e) => { e.preventDefault(); if (!DB) return; const v = $("#q").value.trim(); if (v) search(v); };
$("#runcq").onclick = () => {
  if (!DB) { $("#cqout").textContent = t("wait_graph"); return; }
  const t0 = performance.now(); const r = readQuery(DB, $("#cq").value);
  $("#cqout").innerHTML = r.error ? `<pre>${esc(r.error)}</pre>` : `<p class="muted">${Math.round(performance.now() - t0)} ms</p>` + table(r.rows, 200);
};

// ---------- agent (bring your own key) ----------
const SYSTEM = `You help people explore public purchase data of the Oulu region (Finland) in a Relate graph database that runs in their browser.
Answer in the language of the question (Finnish or English). Be concise: a short answer first, then the key numbers.

Rules:
- Get facts only from the tools. Run read-only Cypher with read_cypher; use vector_search to find units, accounts or notices by meaning-ish name similarity before matching them by id.
- Describe patterns neutrally. Never suggest wrongdoing, corruption or rule-breaking, and never single out a company as a culprit. Say "interesting pattern" where something stands out.
- "No EU award notice found" never means "not tendered": national tenders (Hilma), small purchases below EU thresholds, in-house companies (sidosyksiköt) and joint-procurement frameworks (Hansel, KL-Kuntahankinnat) are not in this data. Mention this when it matters.
- Sole traders are aggregated into one node per buyer. Never try to identify individuals.
- The browser graph keeps payments of at least 5000 euros (about 98 % of the money). Say so if exact totals matter.
- After the answer, list the Cypher queries you relied on in a short code block so the reader can rerun them.

Schema:
${SCHEMA}`;

const TOOLS = [
  { name: "read_cypher", description: "Run one read-only openCypher query against the in-browser Relate graph. Returns up to 60 rows as JSON. Write queries (CREATE, MERGE, SET, DELETE...) are rejected.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "openCypher query" }, params: { type: "object", description: "optional query parameters" } }, required: ["query"], additionalProperties: false } },
  { name: "vector_search", description: "Find Unit, Account or Notice nodes whose name is similar to a text, using the Relate vector index (character-trigram embeddings, good for Finnish word forms and abbreviations). Returns ids, names and scores.",
    input_schema: { type: "object", properties: { index: { type: "string", enum: ["unit_emb", "account_emb", "notice_emb"] }, text: { type: "string" }, k: { type: "integer", minimum: 1, maximum: 20 } }, required: ["index", "text"], additionalProperties: false } },
  { name: "get_schema", description: "Return the graph schema description.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
];

function runTool(name, input) {
  if (name === "get_schema") return SCHEMA;
  if (name === "vector_search") {
    const k = Math.min(20, input.k || 8);
    const prop = input.index === "notice_emb" ? "title" : "name";
    const r = readQuery(DB, `CALL db.index.vector.queryNodes('${input.index}', ${k}, $v) YIELD node, score RETURN coalesce(node.id, node.name) AS id, node.${prop} AS name, node.buyer AS buyer, score`, { v: embed(input.text) });
    return JSON.stringify(r.error ? { error: r.error } : r.rows);
  }
  if (name === "read_cypher") {
    const r = readQuery(DB, input.query, input.params);
    if (r.error) return JSON.stringify({ error: r.error });
    return JSON.stringify({ rows: r.rows.slice(0, 60), total_rows: r.rows.length });
  }
  return JSON.stringify({ error: "unknown tool" });
}

function md(s) {
  return esc(s).replace(/```(?:\w+)?\n([\s\S]*?)```/g, (_, c) => `<pre>${c}</pre>`).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>").split(/\n{2,}/).map((p) => p.startsWith("<pre>") ? p : `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}
const addMsg = (cls, html) => { const d = document.createElement("div"); d.className = "msg " + cls; d.innerHTML = html; $("#chat").append(d); return d; };

let history = [];
let useFallbacks = true;
$("#askform").onsubmit = async (e) => {
  e.preventDefault();
  const question = $("#question").value.trim();
  const key = $("#apikey").value.trim();
  if (!question) return;
  if (!key) { addMsg("", esc(t("no_key"))); return; }
  if (!DB) { addMsg("", esc(t("wait_graph"))); return; }
  $("#question").value = "";
  addMsg("user", esc(question));
  const status = addMsg("", `<span class="muted">${esc(t("thinking"))}</span>`);
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  history.push({ role: "user", content: question });
  try {
    for (let step = 0; step < 12; step++) {
      const params = { model: $("#model").value, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages: history };
      let res;
      try {
        res = useFallbacks
          ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
          : await client.messages.create(params);
      } catch (err) {
        if (useFallbacks && err instanceof Anthropic.BadRequestError && /fallback/i.test(err.message)) { useFallbacks = false; step--; continue; }
        throw err;
      }
      history.push({ role: "assistant", content: res.content });
      for (const b of res.content) if (b.type === "text" && b.text.trim()) status.before(addMsg("", md(b.text)));
      if (res.stop_reason === "refusal") { status.before(addMsg("", esc(lang === "fi" ? "Malli kieltäytyi vastaamasta tähän." : "The model declined to answer this."))); break; }
      if (res.stop_reason === "pause_turn") continue;
      const uses = res.content.filter((b) => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || !uses.length) break;
      const results = uses.map((u) => {
        const out = runTool(u.name, u.input);
        status.before(addMsg("tool", `<details><summary>${esc(u.name)}: ${esc((u.input.query || u.input.text || "").slice(0, 90))}</summary><pre>${esc(u.input.query || JSON.stringify(u.input))}</pre><pre>${esc(out.slice(0, 1500))}</pre></details>`));
        return { type: "tool_result", tool_use_id: u.id, content: out, is_error: out.startsWith('{"error"') };
      });
      history.push({ role: "user", content: results });
    }
  } catch (err) {
    const msg = err instanceof Anthropic.AuthenticationError ? (lang === "fi" ? "API-avain ei kelpaa." : "The API key was rejected.")
      : err instanceof Anthropic.RateLimitError ? (lang === "fi" ? "Rajoitus täynnä, yritä hetken päästä." : "Rate limited, try again shortly.")
      : String(err.message || err);
    status.before(addMsg("", `<span class="caveat">${esc(msg)}</span>`));
    history = [];
  }
  status.remove();
};

// ---------- about ----------
function renderAbout() {
  const fi = `
  <ul>
    <li><b>Ostolaskut:</b> Oulun kaupunki (2022–2025), Limingan kunta (2022–2025), Iin kunta (2025) avoindata.suomi.fi:stä, CC BY 4.0. Pohjois-Pohjanmaan hyvinvointialue (2023–2025) Valtiokonttorin Tutkihankintoja-aineistosta, CC BY 4.0. Rivit koostetaan kuukausi × yksikkö × tili × toimittaja -tasolle.</li>
    <li><b>Hankintapäätökset:</b> TED (EU:n virallisen lehden täydennysosa) API ja ilmoitusten XML. Mukana vain EU-kynnysarvot ylittävät hankinnat. Kansalliset Hilma-ilmoitukset eivät ole mukana.</li>
    <li><b>Yhdistäminen:</b> toimittaja = Y-tunnus, tai normalisoitu nimi jos tunnus puuttuu. Voittaja liitetään laskuihin Y-tunnuksella tai nimellä.</li>
    <li><b>Nimimuutokset:</b> yksiköiden nimet upotetaan vektoreiksi (merkkikolmikot, 256 ulottuvuutta) ja Relaten vektori-indeksi ehdottaa saman ostajan vastinparit, joiden toimintavuodet eivät mene päällekkäin.</li>
    <li><b>Yksityisyys:</b> nimi näytetään vain, jos siinä on yhtiö- tai yhteisötunniste (Oy, Ky, Ay, kunta …). Toiminimet ja henkilönnimet kootaan yhdeksi solmuksi ostajaa kohden.</li>
    <li><b>Rajoitukset:</b> laskuja ei voi liittää yksittäiseen sopimukseen. "Ei EU-ilmoitusta" ei tarkoita, ettei hankintaa olisi kilpailutettu. Kunnan omat yhtiöt (sidosyksiköt) ja yhteishankintayksiköiden puitesopimukset näkyvät tässä ilman omaa ilmoitusta. Oulun 2022 luvuissa ovat vielä sote-menot.</li>
    <li><b>Selaimessa:</b> Relate WASM ajaa koko analyysin paikallisesti. Selaimen graafissa ovat maksusuhteet ≥ 5 000 € (noin 98 % rahasta). Koko graafi on repossa tiedostona <code>data/graph/oulu-region.rl</code>.</li>
  </ul>
  <p>Inspiraatio: Yle ja Kaleva kertoivat 2025 Oulun konetöiden ostoista puitesopimusten ohi (<a href="https://yle.fi/a/74-20142928">Yle</a>, <a href="https://yle.fi/a/74-20149061">Yle</a>). Tämä työkalu ei tuo uutta tietoa yksittäisistä tilauksista, vaan tekee saman tyyppisen tarkastelun toistettavaksi ja ilmaiseksi kenelle tahansa.</p>`;
  const en = `
  <ul>
    <li><b>Invoices:</b> City of Oulu (2022–2025), Liminka (2022–2025), Ii (2025) from avoindata.suomi.fi, CC BY 4.0. North Ostrobothnia wellbeing services county (2023–2025) from the State Treasury's Tutkihankintoja dataset, CC BY 4.0. Rows are aggregated to month × unit × account × supplier.</li>
    <li><b>Award notices:</b> TED (Supplement to the Official Journal of the EU) API and notice XML. Only procurements above EU thresholds. National Hilma notices are not included.</li>
    <li><b>Linking:</b> a supplier is its Finnish business ID (Y-tunnus), or a normalised name when the ID is missing. Award winners are joined to invoices by business ID or name.</li>
    <li><b>Renames:</b> unit names are embedded (character trigrams, 256 dims) and Relate's vector index proposes same-buyer pairs whose active years do not overlap.</li>
    <li><b>Privacy:</b> a name is shown only if it carries a company or public-body marker (Oy, Ky, Ay, kunta …). Sole traders and personal names are folded into one node per buyer.</li>
    <li><b>Limitations:</b> invoices cannot be tied to an individual contract. "No EU notice" does not mean "not tendered". Municipality-owned in-house companies and joint-procurement frameworks show up here without a notice of their own. Oulu's 2022 figures still include health and social services.</li>
    <li><b>In the browser:</b> Relate WASM runs the whole analysis locally. The browser graph holds payments ≥ €5,000 (about 98 % of the money). The full graph is in the repo as <code>data/graph/oulu-region.rl</code>.</li>
  </ul>
  <p>Inspired by Yle and Kaleva's 2025 reporting on Oulu buying machine work outside its framework agreements (<a href="https://yle.fi/a/74-20142928">Yle</a>, <a href="https://yle.fi/a/74-20149061">Yle</a>). This tool does not reveal new facts about individual orders; it makes the same kind of review repeatable and free for anyone.</p>`;
  $("#aboutbody").innerHTML = lang === "fi" ? fi : en;
}

// ---------- boot ----------
let LOAD_S = 0;
async function boot() {
  applyLang();
  STORIES = await (await fetch("data/stories.json")).json();
  renderKpis(); renderStories();
  const t0 = performance.now();
  const [, data] = await Promise.all([init(), fetch("data/graph.json").then((r) => r.json())]);
  DATA = data;
  const res = await loadGraph(RelateDb, data, (label, i, n) => {
    $("#loadbar").style.width = `${Math.round((100 * i) / n)}%`;
    $("#loadtxt").textContent = `${t("loading")} ${label} ${nf().format(i)}/${nf().format(n)}`;
  });
  DB = res.db;
  LOAD_S = ((performance.now() - t0) / 1000).toFixed(1);
  $("#load").classList.add("done");
  applyLang();
  window.__relateReady = true;
  focus("B:Oulun kaupunki");
}
boot().catch((e) => { $("#loadtxt").textContent = "Error: " + e.message; console.error(e); });
