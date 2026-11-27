"""Run the saved Cypher stories (queries/*.cypher) against the Relate graph and
write web/data/stories.json for the static site.

    python -m etl.stories

Each query file starts with `// key: value` header lines (title, lead, caveat,
chart type) followed by the Cypher itself.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import relate

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "data" / "graph" / "oulu-region.rl"
OUT = ROOT / "web" / "data" / "stories.json"


def parse(path: Path) -> dict:
    meta, body = {"id": path.stem}, []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("// ") and ":" in line and not body:
            k, v = line[3:].split(":", 1)
            meta[k.strip()] = v.strip()
        else:
            body.append(line)
    meta["cypher"] = "\n".join(body).strip()
    return meta


def main() -> None:
    conn = relate.connect(str(DB), read_only=True)
    cur = conn.cursor()
    stories = []
    for f in sorted((ROOT / "queries").glob("*.cypher")):
        s = parse(f)
        t = time.time()
        cur.execute(s["cypher"])
        s["rows"] = cur.fetchall()
        s["ms"] = round((time.time() - t) * 1000)
        print(f"{f.name}: {len(s['rows'])} rows in {s['ms']} ms")
        stories.append(s)
    stats = json.loads((ROOT / "data" / "graph" / "stats.json").read_text())
    cur.execute("MATCH ()-[p:PAID]->() RETURN sum(p.eur) AS eur")
    total = round(cur.fetchall()[0]["eur"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"generated": time.strftime("%Y-%m-%d"), "graph": stats, "total_eur": total, "stories": stories},
                              ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
