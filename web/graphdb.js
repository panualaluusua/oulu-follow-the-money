// Load web/data/graph.json (exported from the saved Relate graph by
// etl/export_web.py) into an in-memory Relate WASM database.
import { embed, DIM } from "./embed.js";

const BATCH = 2000;

export async function loadGraph(RelateDb, data, onProgress = () => {}) {
  const db = new RelateDb();
  const run = (q, params) => {
    const r = JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
    if (r.error) throw new Error(`${r.error}\n${q}`);
    return r;
  };
  const batches = async (label, rows, q) => {
    for (let i = 0; i < rows.length; i += BATCH) {
      run(q, { rows: rows.slice(i, i + BATCH) });
      onProgress(label, Math.min(i + BATCH, rows.length), rows.length);
      await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint
    }
  };
  for (const [l, p] of [["Buyer", "name"], ["Unit", "id"], ["Supplier", "id"], ["Notice", "id"], ["Account", "name"]])
    run(`CREATE INDEX ${l.toLowerCase()}_${p} IF NOT EXISTS FOR (n:${l}) ON (n.${p})`);
  for (const l of ["Unit", "Account", "Notice"])
    run(`CREATE VECTOR INDEX ${l.toLowerCase()}_emb IF NOT EXISTS FOR (n:${l}) ON (n.emb) ` +
        `OPTIONS {indexConfig: {\`vector.dimensions\`: ${DIM}, \`vector.similarity_function\`: 'cosine'}}`);

  const B = data.buyers, U = data.units, S = data.suppliers, N = data.notices, A = data.accounts;
  run("UNWIND $rows AS b CREATE (:Buyer {name: b})", { rows: B });
  await batches("Yksiköt", U.map(([id, name, b, eur, f, l]) => ({ id, name, buyer: B[b], eur, f, l, emb: embed(name) })),
    "UNWIND $rows AS r MATCH (b:Buyer {name: r.buyer}) CREATE (u:Unit {id: r.id, name: r.name, buyer: r.buyer, eur: r.eur, firstYear: r.f, lastYear: r.l, emb: r.emb})-[:OF]->(b)");
  await batches("Tilit", A.map((name) => ({ name, emb: embed(name) })), "UNWIND $rows AS r CREATE (:Account {name: r.name, emb: r.emb})");
  const kinds = { o: "organisation", a: "aggregated" };
  await batches("Toimittajat", S.map(([id, name, yt, k, eur]) => ({ id, name, yt: yt || null, kind: kinds[k], eur })),
    "UNWIND $rows AS r CREATE (:Supplier {id: r.id, name: r.name, ytunnus: r.yt, kind: r.kind, eur: r.eur})");
  await batches("Ilmoitukset", N.map(([id, title, date, cpv]) => ({ id, title, date, cpv, url: `https://ted.europa.eu/fi/notice/-/detail/${id}`, emb: embed(title) })),
    "UNWIND $rows AS r CREATE (:Notice {id: r.id, title: r.title, date: r.date, cpv: r.cpv, url: r.url, emb: r.emb})");
  await batches("Ostajat", data.awarded.map(([n, b]) => ({ n: N[n][0], b: B[b] })),
    "UNWIND $rows AS r MATCH (n:Notice {id: r.n}), (b:Buyer {name: r.b}) CREATE (n)-[:AWARDED_BY]->(b)");
  await batches("Voitot", data.won.map(([s, n]) => ({ s: S[s][0], n: N[n][0] })),
    "UNWIND $rows AS r MATCH (s:Supplier {id: r.s}), (n:Notice {id: r.n}) CREATE (s)-[:WON]->(n)");
  await batches("Nimimuutokset", data.similar.map(([a, b, s]) => ({ a: U[a][0], b: U[b][0], s })),
    "UNWIND $rows AS r MATCH (a:Unit {id: r.a}), (b:Unit {id: r.b}) CREATE (a)-[:SIMILAR {score: r.s}]->(b)");
  await batches("Maksut", data.paid.map(([u, s, y, a, e, n]) => ({ u: U[u][0], s: S[s][0], y, a: A[a], e, n })),
    "UNWIND $rows AS r MATCH (u:Unit {id: r.u}), (s:Supplier {id: r.s}) CREATE (u)-[:PAID {year: r.y, account: r.a, eur: r.e, rows: r.n}]->(s)");
  return { db, run };
}

const WRITE = /\b(CREATE|MERGE|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL\s+db\.(?!index\.vector\.queryNodes|labels|relationshipTypes|propertyKeys|schema))/i;

// Read-only guard for the agent and the query box.
export function readQuery(db, q, params) {
  if (WRITE.test(q)) return { error: "Vain lukukyselyt ovat sallittuja (read-only)." };
  const r = JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
  return r;
}

export const SCHEMA = `Relate graph: Oulu region public purchases 2022-2025 (browser subset).
(:Buyer {name})  4 buyers: 'Oulun kaupunki', 'Limingan kunta', 'Iin kunta', 'Pohjois-Pohjanmaan hyvinvointialue'
(:Unit {id: 'buyer|cost centre', name, buyer, eur, firstYear, lastYear, emb})-[:OF]->(:Buyer)   cost centres (kustannuspaikka)
(:Unit)-[:PAID {year, account, eur, rows}]->(:Supplier {id, name, ytunnus, kind: 'organisation'|'aggregated', eur})
   one PAID per unit x supplier x year x account; only rows with |eur| >= 5000 are loaded (about 98 % of the money)
   kind 'aggregated' = all sole traders of one buyer folded into one node (privacy rule; never try to identify them)
(:Supplier)-[:WON]->(:Notice {id, title, date, cpv, url, emb})-[:AWARDED_BY]->(:Buyer)   EU-level award notices from TED
(:Unit)-[:SIMILAR {score}]->(:Unit)   candidate renames of the same buyer's unit across years
(:Account {name, emb})   account names (tilin nimi), e.g. 'Rak/alueiden rak/k.pitopalv.', 'Koneiden ja laitteiden vuokrat'
Vector indexes: unit_emb, account_emb, notice_emb (cosine, 256-d character trigram embeddings).
  Use: CALL db.index.vector.queryNodes('unit_emb', 10, $vec) YIELD node, score   ($vec comes from the embed tool)
eur values are integers here: write 1.0 * a / b for shares, or integer division truncates to 0.
Indexes on Buyer.name, Unit.id, Supplier.id, Notice.id, Account.name.
Oulu's 2022 data still includes health and social services (moved to the wellbeing services county in 2023).`;
