"""Export the browser subset of the Relate graph to web/data/graph.json.

    python -m etl.export_web

The browser loads this into Relate WASM (in-memory). To keep loading fast we
keep PAID relationships of at least MIN_EUR (about 98 % of the money) and the
nodes they touch, plus every notice, award and rename link. Embeddings are not
shipped: web/embed.js recomputes them with the same function as etl/embed.py.
"""
from __future__ import annotations

import json
from pathlib import Path

import relate

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "data" / "graph" / "oulu-region.rl"
OUT = ROOT / "web" / "data" / "graph.json"
MIN_EUR = 5000


def rows(cur, q, p=None):
    cur.execute(q, p or {})
    return cur.fetchall()


def main() -> None:
    cur = relate.connect(str(DB), read_only=True).cursor()
    buyers = [r["n"] for r in rows(cur, "MATCH (b:Buyer) RETURN b.name AS n ORDER BY n")]
    units = rows(cur, "MATCH (u:Unit) RETURN u.id AS id, u.name AS name, u.buyer AS buyer, u.eur AS eur, "
                      "u.firstYear AS f, u.lastYear AS l ORDER BY id")
    sups = rows(cur, "MATCH (s:Supplier) RETURN s.id AS id, s.name AS name, s.ytunnus AS yt, s.kind AS kind, s.eur AS eur ORDER BY id")
    notices = rows(cur, "MATCH (n:Notice) RETURN n.id AS id, n.title AS title, n.date AS date, n.cpv AS cpv ORDER BY id")
    paid = rows(cur, "MATCH (u:Unit)-[p:PAID]->(s:Supplier) WHERE abs(p.eur) >= $m "
                     "RETURN u.id AS u, s.id AS s, p.year AS y, p.account AS a, p.eur AS e, p.rows AS n", {"m": MIN_EUR})
    total = rows(cur, "MATCH ()-[p:PAID]->() RETURN sum(p.eur) AS e, count(p) AS n")[0]
    won = rows(cur, "MATCH (s:Supplier)-[:WON]->(n:Notice) RETURN s.id AS s, n.id AS n")
    awarded = rows(cur, "MATCH (n:Notice)-[:AWARDED_BY]->(b:Buyer) RETURN n.id AS n, b.name AS b")
    similar = rows(cur, "MATCH (a:Unit)-[r:SIMILAR]->(b:Unit) RETURN a.id AS a, b.id AS b, r.score AS s")

    keep_s = {p["s"] for p in paid} | {w["s"] for w in won}
    keep_u = {p["u"] for p in paid} | {x["a"] for x in similar} | {x["b"] for x in similar}
    sups = [s for s in sups if s["id"] in keep_s]
    units = [u for u in units if u["id"] in keep_u]
    accounts = sorted({p["a"] for p in paid})
    si = {s["id"]: i for i, s in enumerate(sups)}
    ui = {u["id"]: i for i, u in enumerate(units)}
    ni = {n["id"]: i for i, n in enumerate(notices)}
    ai = {a: i for i, a in enumerate(accounts)}
    bi = {b: i for i, b in enumerate(buyers)}
    out = {
        "source": "data/graph/oulu-region.rl", "min_eur": MIN_EUR,
        "coverage": {"eur_kept": round(sum(p["e"] for p in paid) / total["e"], 4),
                     "paid_kept": len(paid), "paid_total": total["n"]},
        "buyers": buyers,
        "units": [[u["id"], u["name"], bi[u["buyer"]], round(u["eur"]), u["f"], u["l"]] for u in units],
        "suppliers": [[s["id"], s["name"], s["yt"] or "", s["kind"][0], round(s["eur"])] for s in sups],
        "accounts": accounts,
        "notices": [[n["id"], n["title"], n["date"] or "", n["cpv"] or ""] for n in notices],
        "paid": [[ui[p["u"]], si[p["s"]], p["y"], ai[p["a"]], round(p["e"]), p["n"]] for p in paid],
        "won": [[si[w["s"]], ni[w["n"]]] for w in won],
        "awarded": [[ni[a["n"]], bi[a["b"]]] for a in awarded],
        "similar": [[ui[x["a"]], ui[x["b"]], x["s"]] for x in similar],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({k: len(v) for k, v in out.items() if isinstance(v, list)}, out["coverage"], OUT.stat().st_size // 1024, "KiB")


if __name__ == "__main__":
    main()
