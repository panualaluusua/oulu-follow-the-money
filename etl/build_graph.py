"""Build the Relate graph from data/agg into data/graph/oulu-region.rl.

    python -m etl.build_graph

Model (see README for the diagram):

    (:Buyer)<-[:OF]-(:Unit)-[:PAID {year, account, eur, rows}]->(:Supplier)
    (:Supplier)-[:WON]->(:Notice)-[:AWARDED_BY]->(:Buyer)
    (:Unit)-[:SIMILAR {score}]->(:Unit)           renamed units across years
    (:Account)                                    account names, for search

Unit, Account and Notice nodes carry an `emb` vector (etl/embed.py) with a
Relate vector index, so names can be matched by meaning-ish similarity.

Privacy rule: sole traders are never shown by name. Oulu already publishes
them as "Yksityinen elinkeinonharjoittaja"; for other buyers any supplier
whose name has no company or public-body marker is folded into one
aggregated node per buyer.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import pandas as pd
import relate

from etl.embed import DIM, embed
from etl.privacy import is_named_org

ROOT = Path(__file__).resolve().parents[1]
AGG = ROOT / "data" / "agg"
OUT = ROOT / "data" / "graph"
DB = OUT / "oulu-region.rl"
ANON_NAME = "Yksityiset elinkeinonharjoittajat (koottu)"

def supplier_key(buyer: str, name: str, yt: str | None) -> tuple[str, str, str | None, str]:
    """Return (id, display name, ytunnus, kind)."""
    name = (name or "").strip()
    if not is_named_org(name):
        return f"anon:{buyer}", ANON_NAME, None, "aggregated"
    if yt:
        return f"y:{yt}", name, yt, "organisation"
    return f"n:{norm_name(name)}", name, None, "organisation"


def norm_name(s: str) -> str:
    return re.sub(r"[^0-9a-zåäö]+", " ", (s or "").lower()).strip()


def load_invoices() -> pd.DataFrame:
    frames = [pd.read_csv(f, dtype={"month": str, "ytunnus": str, "account_no": str})
              for f in sorted(AGG.glob("invoices*.csv.gz"))]
    df = pd.concat(frames, ignore_index=True)
    df = df[df["month"].notna()]
    df["year"] = df["month"].str[:4].astype(int)
    for c in ("cost_centre", "account", "supplier", "ytunnus"):
        df[c] = df[c].fillna("").astype(str).str.strip()
    df.loc[df["cost_centre"] == "", "cost_centre"] = "(ei kustannuspaikkaa)"
    df.loc[df["account"] == "", "account"] = "(ei tiliä)"
    keys = [supplier_key(b, s, y or None) for b, s, y in zip(df["buyer"], df["supplier"], df["ytunnus"])]
    df["sid"] = [k[0] for k in keys]
    df["sname"] = [re.sub(r"\s*/\s*[^/]*RAHOI.*$", "", k[1]).strip() or k[1] for k in keys]  # drop factoring-company suffixes
    df["syt"] = [k[2] for k in keys]
    df["skind"] = [k[3] for k in keys]
    return df


def batched(rows: list[dict], n: int = 5000):
    for i in range(0, len(rows), n):
        yield rows[i:i + n]


def build(db_path: Path = DB) -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = db_path.with_name(db_path.stem + ".building.rl")
    if tmp.exists():
        shutil.rmtree(tmp) if tmp.is_dir() else tmp.unlink()
    inv = load_invoices()
    ted = pd.read_csv(AGG / "ted_awards.csv", dtype=str)
    legacy = AGG / "ted_awards_legacy.csv"
    if legacy.exists():
        ted = pd.concat([ted[ted["winner"].notna()], pd.read_csv(legacy, dtype=str), ted[ted["winner"].isna()]])

    conn = relate.connect(str(tmp))
    cur = conn.cursor()

    def run(q: str, params: dict | None = None):
        cur.execute(q, params or {})

    for label, prop in [("Buyer", "name"), ("Unit", "id"), ("Supplier", "id"), ("Notice", "id"), ("Account", "name")]:
        run(f"CREATE INDEX {label.lower()}_{prop} IF NOT EXISTS FOR (n:{label}) ON (n.{prop})")
    for label in ("Unit", "Account", "Notice"):
        run(f"CREATE VECTOR INDEX {label.lower()}_emb IF NOT EXISTS FOR (n:{label}) ON (n.emb) "
            f"OPTIONS {{indexConfig: {{`vector.dimensions`: {DIM}, `vector.similarity_function`: 'cosine'}}}}")
    conn.commit()

    buyers = sorted(inv["buyer"].unique())
    run("UNWIND $rows AS b MERGE (:Buyer {name: b})", {"rows": buyers})

    units = inv.groupby(["buyer", "cost_centre"]).agg(
        eur=("eur", "sum"), first=("year", "min"), last=("year", "max")).reset_index()
    unit_rows = [{"id": f"{r.buyer}|{r.cost_centre}", "name": r.cost_centre, "buyer": r.buyer,
                  "eur": round(float(r.eur), 2), "first": int(r.first), "last": int(r.last),
                  "emb": embed(r.cost_centre)} for r in units.itertuples()]
    for b in batched(unit_rows, 2000):
        run("UNWIND $rows AS r MATCH (b:Buyer {name: r.buyer}) "
            "CREATE (u:Unit {id: r.id, name: r.name, buyer: r.buyer, eur: r.eur, firstYear: r.first, lastYear: r.last, emb: r.emb}) "
            "CREATE (u)-[:OF]->(b)", {"rows": b})

    accounts = sorted(inv["account"].unique())
    run("UNWIND $rows AS r CREATE (:Account {name: r.name, emb: r.emb})",
        {"rows": [{"name": a, "emb": embed(a)} for a in accounts]})

    sup = inv.groupby(["sid"]).agg(yt=("syt", "first"), kind=("skind", "first"), eur=("eur", "sum")).reset_index()
    # Display name: the spelling used on most invoice rows for this supplier.
    names = inv.groupby(["sid", "sname"])["rows"].sum().reset_index().sort_values("rows", ascending=False)
    sup["name"] = sup["sid"].map(names.drop_duplicates("sid").set_index("sid")["sname"])
    sup_rows = [{"id": r.sid, "name": r.name, "yt": r.yt if isinstance(r.yt, str) else None,
                 "kind": r.kind, "eur": round(float(r.eur), 2)} for r in sup.itertuples()]
    for b in batched(sup_rows):
        run("UNWIND $rows AS r CREATE (:Supplier {id: r.id, name: r.name, ytunnus: r.yt, kind: r.kind, eur: r.eur})",
            {"rows": b})
    conn.commit()

    paid = inv.groupby(["buyer", "cost_centre", "sid", "year", "account"]).agg(
        eur=("eur", "sum"), rows=("rows", "sum")).reset_index()
    paid = paid[paid["eur"].abs() >= 1]
    paid_rows = [{"u": f"{r.buyer}|{r.cost_centre}", "s": r.sid, "y": int(r.year), "a": r.account,
                  "eur": round(float(r.eur), 2), "n": int(r.rows)} for r in paid.itertuples()]
    for b in batched(paid_rows):
        run("UNWIND $rows AS r MATCH (u:Unit {id: r.u}), (s:Supplier {id: r.s}) "
            "CREATE (u)-[:PAID {year: r.y, account: r.a, eur: r.eur, rows: r.n}]->(s)", {"rows": b})
        conn.commit()

    # Notices and winners.
    notices = ted.drop_duplicates(["buyer", "notice"])
    run("UNWIND $rows AS r MERGE (n:Notice {id: r.id}) "
        "ON CREATE SET n.title = r.title, n.date = r.date, n.cpv = r.cpv, n.url = r.url, n.emb = r.emb "
        "WITH n, r MATCH (b:Buyer {name: r.buyer}) MERGE (n)-[:AWARDED_BY]->(b)",
        {"rows": [{"id": r.notice, "buyer": r.buyer, "title": short_title(r.title), "date": r.date,
                   "cpv": r.cpv if isinstance(r.cpv, str) else "", "url": f"https://ted.europa.eu/fi/notice/-/detail/{r.notice}",
                   "emb": embed(short_title(r.title))} for r in notices.itertuples()]})
    by_name = {norm_name(s["name"]): s["id"] for s in sup_rows if s["kind"] == "organisation"}
    sup_ids = {s["id"] for s in sup_rows}
    won, new_sup = [], {}
    for r in ted[ted["winner"].notna()].drop_duplicates(["notice", "winner"]).itertuples():
        yt = r.ytunnus if isinstance(r.ytunnus, str) and r.ytunnus else None
        sid = f"y:{yt}" if yt and f"y:{yt}" in sup_ids else by_name.get(norm_name(r.winner))
        if sid is None:
            if not is_named_org(r.winner):
                continue  # possible sole trader: not shown by name
            sid = f"y:{yt}" if yt else f"n:{norm_name(r.winner)}"
            new_sup[sid] = {"id": sid, "name": r.winner, "yt": yt, "kind": "organisation", "eur": 0.0}
        won.append({"s": sid, "n": r.notice})
    run("UNWIND $rows AS r MERGE (s:Supplier {id: r.id}) ON CREATE SET s.name = r.name, s.ytunnus = r.yt, s.kind = r.kind, s.eur = r.eur",
        {"rows": list(new_sup.values())})
    run("UNWIND $rows AS r MATCH (s:Supplier {id: r.s}), (n:Notice {id: r.n}) MERGE (s)-[:WON]->(n)", {"rows": won})
    conn.commit()

    # Renamed units: link units of the same buyer whose names are similar and whose
    # active years do not overlap (e.g. 2022-2024 -> 2025).
    similar = []
    for u in unit_rows:
        cur.execute("MATCH (x:Unit {id: $id}) CALL db.index.vector.queryNodes('unit_emb', 12, $emb) YIELD node AS x2, score "
                    "WITH x, x2, score WHERE x2.buyer = x.buyer AND x2.id <> x.id AND x2.firstYear > x.lastYear AND score >= 0.55 "
                    "RETURN x2.id AS id, score", {"id": u["id"], "emb": u["emb"]})
        for row in cur.fetchall():
            similar.append({"a": u["id"], "b": row["id"], "s": round(float(row["score"]), 3)})
    run("UNWIND $rows AS r MATCH (a:Unit {id: r.a}), (b:Unit {id: r.b}) CREATE (a)-[:SIMILAR {score: r.s}]->(b)",
        {"rows": similar})
    conn.commit()

    cur.execute("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY label")
    counts = {r["label"]: r["n"] for r in cur.fetchall()}
    cur.execute("MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS n ORDER BY t")
    counts.update({r["t"]: r["n"] for r in cur.fetchall()})
    conn.close()
    if db_path.exists():
        shutil.rmtree(db_path) if db_path.is_dir() else db_path.unlink()
    tmp.rename(db_path)
    (OUT / "stats.json").write_text(json.dumps(counts, indent=2, ensure_ascii=False), encoding="utf-8")
    print(counts)
    return counts


def short_title(t: str) -> str:
    t = str(t or "")
    parts = [p.strip() for p in t.split(" – ")]
    return parts[-1] if len(parts) > 1 else t.replace("Suomi-", "")


if __name__ == "__main__":
    build()
