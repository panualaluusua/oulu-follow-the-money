"""Build a code-architecture graph of this repository into a local Relate store.

    python experiments/code-graph/build.py            # writes experiments/code-graph/code.rl

Sources, all local (nothing leaves the machine):
  * Python AST of etl/*.py and a light regex parse of web/*.js (vendor/ skipped):
    files, functions, calls, imports, data artifacts each file reads or writes
  * git log --numstat: commits, authors, touched files
  * adr/*.md: design decisions and what they govern
  * tasks.json: backlog items, embedded for vector search (the answer key is not loaded)

Model:
  (:File {path, lang, loc})<-[:DEFINED_IN]-(:Function {id, name, path, line, doc})
  (:Function)-[:CALLS]->(:Function)          (:File)-[:IMPORTS]->(:File)
  (:File)-[:READS|WRITES]->(:Artifact {path})  (:Workflow)-[:RUNS]->(:File)
  (:Author)-[:AUTHORED]->(:Commit {sha, msg, date})-[:TOUCHED {add, del}]->(:File|:Artifact)
  (:Decision {id, title, text})-[:GOVERNS]->(:Function|:File)   (:Function)-[:MIRRORS]-(:Function)
  (:Task {id, title, description, status})-[:DEPENDS_ON]->(:Task)
  File, Function, Commit, Decision and Task carry `emb` with a Relate vector index.
"""
from __future__ import annotations

import ast
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import relate

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
DB = HERE / "code.rl"
sys.path.insert(0, str(HERE))
from embedder import DIM, embed  # noqa: E402

SKIP = ("web/vendor/", "experiments/")


# ---------------------------------------------------------------- code parsing
def rel(p: Path) -> str:
    return p.relative_to(REPO).as_posix()


def path_expr(node, consts: dict[str, str]) -> str | None:
    """Resolve `ROOT / "data" / "agg"`-style expressions to a repo-relative path."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.Name):
        return consts.get(node.id)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
        a, b = path_expr(node.left, consts), path_expr(node.right, consts)
        if a is not None and b is not None:
            return f"{a}/{b}".strip("/")
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        base = path_expr(node.func.value, consts)
        if node.func.attr == "resolve":
            return base
        if node.func.attr in ("glob", "with_name") and base is not None and node.args:
            arg = path_expr(node.args[0], consts)
            return f"{base}/{arg}" if node.func.attr == "glob" else base
    if isinstance(node, ast.Attribute) and node.attr == "parent":
        return path_expr(node.value, consts)
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Attribute) and node.value.attr == "parents":
        return ""  # Path(__file__).resolve().parents[1] == repo root
    return None


WRITE_ATTR = {"to_csv", "write_text", "write_bytes", "rename", "mkdir", "dump"}
READ_ATTR = {"read_csv", "read_text", "glob", "exists", "load"}


def parse_python(path: Path):
    src = path.read_text(encoding="utf-8")
    tree = ast.parse(src)
    mod = rel(path)
    consts: dict[str, str] = {}
    imports: dict[str, str] = {}   # local name -> "file::func" or file
    files_imported: set[str] = set()
    for n in tree.body:
        if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name):
            v = path_expr(n.value, consts)
            if v is not None:
                consts[n.targets[0].id] = v
        if isinstance(n, ast.ImportFrom) and n.module and n.module.startswith("etl"):
            f = n.module.replace(".", "/") + ".py"
            files_imported.add(f)
            for a in n.names:
                imports[a.asname or a.name] = f"{f}::{a.name}"
    funcs, calls, artifacts = [], [], []
    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            funcs.append({"id": f"{mod}::{n.name}", "name": n.name, "path": mod, "line": n.lineno,
                          "end": n.end_lineno, "doc": (ast.get_docstring(n) or "").split("\n\n")[0]})
            for c in ast.walk(n):
                if isinstance(c, ast.Call):
                    callee = c.func.id if isinstance(c.func, ast.Name) else None
                    if callee:
                        calls.append((f"{mod}::{n.name}", callee))
                    art = None
                    if isinstance(c.func, ast.Attribute):
                        attr = c.func.attr
                        target = path_expr(c.func.value, consts)
                        if attr == "connect" and c.args:
                            target = path_expr(c.args[0].args[0] if isinstance(c.args[0], ast.Call) and c.args[0].args else c.args[0], consts)
                            ro = any(k.arg == "read_only" for k in c.keywords)
                            art = (target, "READS" if ro else "WRITES")
                        elif attr in ("to_csv",) and c.args:
                            art = (path_expr(c.args[0], consts), "WRITES")
                        elif attr in ("read_csv",) and c.args:
                            art = (path_expr(c.args[0], consts), "READS")
                        elif attr in WRITE_ATTR and target:
                            art = (target, "WRITES")
                        elif attr in READ_ATTR and target:
                            art = (target, "READS")
                    if art and art[0]:
                        artifacts.append((f"{mod}::{n.name}", art[0], art[1]))
    # module-level calls resolved later by name
    return {"path": mod, "lang": "python", "loc": src.count("\n"), "doc": (ast.get_docstring(tree) or "").split("\n\n")[0],
            "funcs": funcs, "calls": calls, "imports": imports, "files_imported": files_imported, "artifacts": artifacts}


JS_FUNC = re.compile(r"^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(|^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(", re.M)
JS_IMPORT = re.compile(r'^import\s+(.+?)\s+from\s+"(\./[^"]+)"', re.M)
JS_FETCH = re.compile(r'fetch\("([^"]+)"\)')


def parse_js(path: Path):
    src = path.read_text(encoding="utf-8")
    mod = rel(path)
    starts = []
    for m in JS_FUNC.finditer(src):
        starts.append((m.start(), m.group(1) or m.group(2)))
    funcs, calls, artifacts = [], [], []
    imports, files_imported = {}, set()
    for m in JS_IMPORT.finditer(src):
        f = (path.parent / m.group(2)).resolve()
        if "vendor" in m.group(2):
            continue
        f = rel(f)
        files_imported.add(f)
        for name in re.findall(r"\w+", m.group(1).replace("default", "")):
            if name not in ("import", "as"):
                imports[name] = f"{f}::{name}"
    for i, (pos, name) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(src)
        body = src[pos:end]
        line = src.count("\n", 0, pos) + 1
        prev = src[:pos].rstrip().splitlines()[-1:] or [""]
        doc = prev[0].lstrip("/ ").strip() if prev[0].strip().startswith("//") else ""
        fid = f"{mod}::{name}"
        funcs.append({"id": fid, "name": name, "path": mod, "line": line, "end": line + body.count("\n"), "doc": doc})
        for c in set(re.findall(r"(?<![\w.])(\w+)\s*\(", body[len(name) + 10:])):
            calls.append((fid, c))
        for f in JS_FETCH.findall(body):
            artifacts.append((fid, rel(path.parent / f) if not f.startswith("http") else f, "READS"))
    first = src.lstrip().splitlines()[0] if src.strip() else ""
    return {"path": mod, "lang": "js", "loc": src.count("\n"), "doc": first.lstrip("/ ") if first.startswith("//") else "",
            "funcs": funcs, "calls": calls, "imports": imports, "files_imported": files_imported, "artifacts": artifacts}


def parse_code():
    files = []
    for p in sorted(REPO.glob("etl/*.py")):
        if p.name != "__init__.py":
            files.append(parse_python(p))
    for p in sorted(REPO.glob("web/*.js")):
        files.append(parse_js(p))
    # other tracked text files are still File nodes (for git history and tasks)
    known = {f["path"] for f in files}
    tracked = subprocess.run(["git", "ls-files"], cwd=REPO, capture_output=True, text=True).stdout.split()
    for t in tracked:
        if t in known or t.startswith(SKIP) or t.startswith("data/"):
            continue
        if t.endswith((".md", ".cypher", ".yml", ".html", ".css", ".js", ".py", ".svg")):
            p = REPO / t
            files.append({"path": t, "lang": p.suffix.lstrip("."), "loc": p.read_text(errors="replace").count("\n"),
                          "doc": "", "funcs": [], "calls": [], "imports": {}, "files_imported": set(), "artifacts": []})
    return files


# ---------------------------------------------------------------- git history
def git_log():
    out = subprocess.run(["git", "log", "--numstat", "--date=short", "--format=@@%H|%an|%ad|%s"],
                         cwd=REPO, capture_output=True, text=True).stdout
    commits, cur = [], None
    for line in out.splitlines():
        if line.startswith("@@"):
            sha, au, date, msg = line[2:].split("|", 3)
            cur = {"sha": sha[:7], "author": au, "date": date, "msg": msg, "files": []}
            commits.append(cur)
        elif line.strip() and cur:
            a, d, f = line.split("\t")
            f = re.sub(r"\{(.*?) => (.*?)\}", r"\2", f).replace("//", "/")
            cur["files"].append((f, int(a) if a.isdigit() else 0, int(d) if d.isdigit() else 0))
    return commits


# ---------------------------------------------------------------- ADRs, tasks
def parse_adrs():
    out = []
    for p in sorted((HERE / "adr").glob("*.md")):
        txt = p.read_text(encoding="utf-8")
        fm, body = txt.split("---", 2)[1:]
        meta = {}
        for line in fm.strip().splitlines():
            k, v = line.split(":", 1)
            v = v.strip()
            meta[k.strip()] = [x.strip() for x in v.strip("[]").split(",")] if v.startswith("[") else v
        meta["text"] = body.strip()
        meta["file"] = rel(p)
        out.append(meta)
    return out


def load_tasks():
    return json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))["tasks"]


# ---------------------------------------------------------------- write graph
def build(db_path: Path = DB) -> dict:
    files, commits, adrs, tasks = parse_code(), git_log(), parse_adrs(), load_tasks()
    tmp = db_path.with_name(db_path.stem + ".building.rl")
    tmp.unlink(missing_ok=True)
    conn = relate.connect(str(tmp))
    cur = conn.cursor()
    x = cur.execute

    by_name: dict[str, list[str]] = {}
    fn_rows = []
    for f in files:
        for fn in f["funcs"]:
            by_name.setdefault(fn["name"], []).append(fn["id"])
            fn_rows.append({**fn, "emb": embed(f"{fn['name']} {fn['doc']} {fn['path']}")})
    file_rows = [{"path": f["path"], "lang": f["lang"], "loc": f["loc"], "doc": f["doc"],
                  "emb": embed(f"{f['path']} {f['doc']} " + " ".join(fn["name"] for fn in f["funcs"]))} for f in files]
    x("UNWIND $rows AS r CREATE (:File {path: r.path, lang: r.lang, loc: r.loc, doc: r.doc, emb: r.emb})", {"rows": file_rows})
    x("UNWIND $rows AS r MATCH (f:File {path: r.path}) "
      "CREATE (fn:Function {id: r.id, name: r.name, path: r.path, line: r.line, end: r.end, doc: r.doc, emb: r.emb})-[:DEFINED_IN]->(f)",
      {"rows": fn_rows})

    call_rows, imp_rows, art_rows = [], [], []
    for f in files:
        local = {fn["name"]: fn["id"] for fn in f["funcs"]}
        for src, name in f["calls"]:
            tgt = local.get(name) or f["imports"].get(name)
            if tgt and tgt != src:
                call_rows.append({"a": src, "b": tgt})
        for g in f["files_imported"]:
            imp_rows.append({"a": f["path"], "b": g})
        for fid, path, kind in f["artifacts"]:
            art_rows.append({"f": f["path"], "fn": fid, "p": path, "k": kind})
    x("UNWIND $rows AS r MATCH (a:Function {id: r.a}), (b:Function {id: r.b}) MERGE (a)-[:CALLS]->(b)", {"rows": call_rows})
    x("UNWIND $rows AS r MATCH (a:File {path: r.a}), (b:File {path: r.b}) MERGE (a)-[:IMPORTS]->(b)", {"rows": imp_rows})
    for k in ("READS", "WRITES"):
        x("UNWIND $rows AS r MATCH (f:File {path: r.f}) MERGE (a:Artifact {path: r.p}) "
          f"MERGE (f)-[e:{k}]->(a) SET e.via = r.fn", {"rows": [r for r in art_rows if r["k"] == k]})

    # workflows -> python modules they run
    for wf in (REPO / ".github" / "workflows").glob("*.yml"):
        for mod in re.findall(r"python -m ([\w.]+)", wf.read_text()):
            x("MERGE (w:Workflow {path: $w}) WITH w MATCH (f:File {path: $f}) MERGE (w)-[:RUNS]->(f)",
              {"w": rel(wf), "f": mod.replace(".", "/") + ".py"})

    # git
    x("UNWIND $rows AS r MERGE (a:Author {name: r.author}) "
      "CREATE (a)-[:AUTHORED]->(:Commit {sha: r.sha, msg: r.msg, date: r.date, emb: r.emb})",
      {"rows": [{**c, "emb": embed(c["msg"])} for c in commits]})
    touch = [{"sha": c["sha"], "f": f, "a": a, "d": d} for c in commits for f, a, d in c["files"]]
    x("UNWIND $rows AS r MATCH (c:Commit {sha: r.sha}) OPTIONAL MATCH (f:File {path: r.f}) "
      "WITH c, r, f WHERE f IS NOT NULL CREATE (c)-[:TOUCHED {add: r.a, del: r.d}]->(f)", {"rows": touch})
    x("UNWIND $rows AS r MATCH (c:Commit {sha: r.sha}) MATCH (a:Artifact) WHERE r.f STARTS WITH a.path "
      "CREATE (c)-[:TOUCHED {add: r.a, del: r.d}]->(a)", {"rows": [t for t in touch if t["f"].startswith(("data/", "web/data/"))]})

    # decisions
    x("UNWIND $rows AS r CREATE (:Decision {id: r.id, title: r.title, status: r.status, date: r.date, file: r.file, text: r.text, emb: r.emb})",
      {"rows": [{**d, "emb": embed(d["title"] + " " + d["text"])} for d in adrs]})
    gov = [{"d": d["id"], "t": t} for d in adrs for t in d.get("governs", [])]
    x("UNWIND $rows AS r MATCH (d:Decision {id: r.d}) OPTIONAL MATCH (fn:Function {id: r.t}) OPTIONAL MATCH (f:File {path: r.t}) "
      "WITH d, coalesce(fn, f) AS t WHERE t IS NOT NULL MERGE (d)-[:GOVERNS]->(t)", {"rows": gov})
    for d in adrs:
        m = d.get("mirrors") or []
        if len(m) == 2:
            x("MATCH (a:Function {id: $a}), (b:Function {id: $b}) MERGE (a)-[:MIRRORS {decision: $d}]->(b)",
              {"a": m[0], "b": m[1], "d": d["id"]})

    # tasks (answer key deliberately left out)
    x("UNWIND $rows AS r CREATE (:Task {id: r.id, title: r.title, description: r.description, status: 'todo', emb: r.emb})",
      {"rows": [{**t, "emb": embed(t["title"] + " " + t["description"])} for t in tasks]})
    x("UNWIND $rows AS r MATCH (a:Task {id: r.a}), (b:Task {id: r.b}) CREATE (a)-[:DEPENDS_ON]->(b)",
      {"rows": [{"a": t["id"], "b": d} for t in tasks for d in t["depends_on"]]})

    for label in ("File", "Function", "Commit", "Decision", "Task"):
        x(f"CREATE VECTOR INDEX {label.lower()}_emb IF NOT EXISTS FOR (n:{label}) ON (n.emb) "
          f"OPTIONS {{indexConfig: {{`vector.dimensions`: {DIM}, `vector.similarity_function`: 'cosine'}}}}")
    x("CREATE INDEX fn_id IF NOT EXISTS FOR (n:Function) ON (n.id)")
    x("CREATE INDEX file_path IF NOT EXISTS FOR (n:File) ON (n.path)")
    conn.commit()
    cur.execute("MATCH (n) RETURN labels(n)[0] AS l, count(*) AS c ORDER BY l")
    counts = {r["l"]: r["c"] for r in cur.fetchall()}
    cur.execute("MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c ORDER BY t")
    counts.update({r["t"]: r["c"] for r in cur.fetchall()})
    conn.close()
    db_path.unlink(missing_ok=True)
    shutil.move(tmp, db_path)
    return counts


if __name__ == "__main__":
    import time
    t = time.time()
    print(build(), f"{time.time() - t:.2f}s")
