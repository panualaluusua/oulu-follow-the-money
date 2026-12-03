"""Queries over the code graph, shared by the MCP server and eval.py.

Everything here is plain Cypher on the Relate store; the functions only bundle the
queries a coding or planner agent would otherwise have to write itself.
"""
from __future__ import annotations

from pathlib import Path

import relate

from embedder import embed

DB = Path(__file__).resolve().parent / "code.rl"

SCHEMA = """\
(:File {path, lang, loc, doc})<-[:DEFINED_IN]-(:Function {id:'path::name', name, path, line, end, doc})
(:Function)-[:CALLS]->(:Function)   (:Function)-[:MIRRORS {decision}]->(:Function)  # cross-language twins
(:File)-[:IMPORTS]->(:File)   (:File)-[:READS|WRITES {via}]->(:Artifact {path})   (:Workflow {path})-[:RUNS]->(:File)
(:Author {name})-[:AUTHORED]->(:Commit {sha, msg, date})-[:TOUCHED {add, del}]->(:File|:Artifact)
(:Decision {id, title, status, text, file})-[:GOVERNS]->(:Function|:File)
(:Task {id, title, description, status})-[:DEPENDS_ON]->(:Task)
Planner memory written at run time: (:Agent {name})-[:ASSIGNED]->(:Task)-[:PLANS_TO_TOUCH {why}]->(:File)
Vector indexes (cosine, 384-d, lexical hash embedding): file_emb, function_emb, commit_emb, decision_emb, task_emb.
Artifact paths may be a directory (data/graph) or a file inside it: compare with STARTS WITH both ways."""


class CodeGraph:
    def __init__(self, path: Path | str = DB, read_only: bool = False):
        self.conn = relate.connect(str(path), read_only=read_only)

    def q(self, cypher: str, params: dict | None = None) -> list[dict]:
        cur = self.conn.cursor()
        cur.execute(cypher, params or {})
        rows = cur.fetchall()
        return [dict(r) for r in rows] if rows and not isinstance(rows[0], dict) else rows

    def write(self, cypher: str, params: dict | None = None) -> list[dict]:
        rows = self.q(cypher, params)
        self.conn.commit()
        return rows

    # ------------------------------------------------------------ search
    def vector_search(self, text: str, label: str = "Function", k: int = 8) -> list[dict]:
        key = {"Function": "n.id", "File": "n.path", "Commit": "n.sha + ' ' + n.msg",
               "Decision": "n.id + ' ' + n.title", "Task": "n.id + ' ' + n.title"}[label]
        return self.q(f"CALL db.index.vector.queryNodes('{label.lower()}_emb', $k, $v) YIELD node AS n, score "
                      f"RETURN {key} AS hit, round(score * 1000) / 1000 AS score", {"k": k, "v": embed(text)})

    # ------------------------------------------------------------ impact
    def impact(self, target: str) -> dict:
        """Everything to check before changing a function ('path::name') or a file."""
        is_fn = "::" in target
        fn_match = "MATCH (t:Function {id: $t})" if is_fn else "MATCH (t:Function)-[:DEFINED_IN]->(:File {path: $t})"
        file = target.split("::")[0]
        out = {"target": target}
        P = {"t": target, "f": file}
        out["callers"] = self.q(fn_match + " MATCH p = (c:Function)-[:CALLS*1..3]->(t) "
                                "RETURN c.id AS caller, min(length(p)) AS hops ORDER BY hops, caller", P)
        out["twins"] = self.q(fn_match + " MATCH (t)-[m:MIRRORS]-(o:Function) "
                              "OPTIONAL MATCH (c:Function)-[:CALLS]->(o) RETURN o.id AS twin, m.decision AS decision, "
                              "collect(c.id) AS twin_callers", P)
        out["decisions"] = self.q(fn_match + " MATCH (d:Decision)-[:GOVERNS]->(t) "
                                  "RETURN DISTINCT d.id AS id, d.title AS title UNION "
                                  "MATCH (d:Decision)-[:GOVERNS]->(:File {path: $f}) RETURN d.id AS id, d.title AS title",
                                  P)
        sources = [file] + sorted({c["caller"].split("::")[0] for c in out["callers"]} - {file})
        out["downstream"] = [r for f in sources for r in self.downstream(f)]
        out["history"] = self.q("MATCH (a:Author)-[:AUTHORED]->(c:Commit)-[r:TOUCHED]->(:File {path: $f}) "
                                "RETURN c.sha AS sha, c.date AS date, a.name AS author, c.msg AS msg, r.add AS add, r.del AS del "
                                "ORDER BY date DESC, sha", {"f": file})
        out["co_changed"] = self.q("MATCH (:File {path: $f})<-[:TOUCHED]-(c:Commit)-[:TOUCHED]->(o:File) WHERE o.path <> $f "
                                   "RETURN o.path AS file, count(c) AS together ORDER BY together DESC, file LIMIT 6", {"f": file})
        return out

    def downstream(self, file: str) -> list[dict]:
        """Pipeline steps that consume what this file writes, transitively (artifact -> reader -> artifact ...)."""
        seen, frontier, out = {file}, [file], []
        while frontier:
            rows = self.q("MATCH (:File {path: $f})-[:WRITES]->(a:Artifact) MATCH (r:File)-[:READS]->(b:Artifact) "
                          "WHERE (a.path STARTS WITH b.path OR b.path STARTS WITH a.path) AND r.path <> $f "
                          "RETURN DISTINCT $f AS step, b.path AS artifact, r.path AS reader", {"f": frontier.pop(0)})
            for r in rows:
                out.append(r)
                if r["reader"] not in seen:
                    seen.add(r["reader"])
                    frontier.append(r["reader"])
        return out

    # ------------------------------------------------------------ planning
    def candidate_files(self, text: str, top: int = 4) -> dict[str, list[str]]:
        """Vector retrieval: best function/file hits, aggregated per file, top `top` files."""
        best: dict[str, float] = {}
        why: dict[str, list[str]] = {}
        for label, k in (("Function", 12), ("File", 8)):
            for r in self.vector_search(text, label, k):
                f = r["hit"].split("::")[0]
                best[f] = max(best.get(f, 0), r["score"])
                why.setdefault(f, []).append((f"function {r['hit'].split('::')[1]}" if label == "Function" else "file") + f" ~{r['score']}")
        return {f: why[f] for f in sorted(best, key=best.get, reverse=True)[:top]}

    def with_twins(self, files: dict[str, list[str]]) -> dict[str, list[str]]:
        """Graph expansion that is safe for edit sets: cross-language twins a decision says change together."""
        out = {f: list(w) for f, w in files.items()}
        for f in list(files):
            for r in self.q("MATCH (:File {path: $f})<-[:DEFINED_IN]-(:Function)-[:MIRRORS]-(o:Function) "
                            "RETURN DISTINCT o.path AS p, o.id AS twin", {"f": f}):
                out.setdefault(r["p"], []).append(f"twin of {f} ({r['twin']}, must change together)")
        return out

    def plan(self, touch: dict[str, list[str]] | None = None, record_as: dict[str, str] | None = None) -> dict:
        """Split the backlog. `touch` = the planner's edit set per task; if missing, vector retrieval + twins.

        Returns per task: edit set, decisions governing it, pipeline steps to rerun, plus file conflicts
        between tasks and parallel waves. `record_as` = {task: agent} writes the plan into the graph."""
        tasks = self.q("MATCH (t:Task) OPTIONAL MATCH (t)-[:DEPENDS_ON]->(d:Task) RETURN t.id AS id, t.title AS title, "
                       "t.description AS description, collect(d.id) AS depends_on ORDER BY id")
        plan = {}
        for t in tasks:
            if touch is not None and t["id"] not in touch:
                continue
            files = ({f: ["declared by planner"] for f in touch[t["id"]]} if touch
                     else self.candidate_files(t["title"] + " " + t["description"]))
            files = self.with_twins(files)
            decisions = self.q("UNWIND $fs AS f MATCH (d:Decision)-[:GOVERNS]->(x) WHERE x.path = f "
                               "RETURN d.id AS id, d.title AS title, collect(DISTINCT coalesce(x.id, x.path)) AS governs "
                               "ORDER BY id", {"fs": list(files)})
            callers = {r["p"] for r in self.q("UNWIND $fs AS f MATCH (:File {path: f})<-[:DEFINED_IN]-(:Function)"
                                              "<-[:CALLS]-(c:Function) RETURN DISTINCT c.path AS p", {"fs": list(files)})}
            rerun = sorted((callers | {r["reader"] for f in set(files) | callers for r in self.downstream(f)}) - set(files))
            plan[t["id"]] = {"title": t["title"], "depends_on": t["depends_on"], "edit": files,
                             "decisions": decisions, "rerun_or_check": rerun}
            if record_as is not None and t["id"] in record_as:
                self.write("MATCH (t:Task {id: $id}) OPTIONAL MATCH (t)-[r:PLANS_TO_TOUCH]->() DELETE r", {"id": t["id"]})
                self.write("MATCH (t:Task {id: $id}) OPTIONAL MATCH (:Agent)-[r:ASSIGNED]->(t) DELETE r", {"id": t["id"]})
                self.write("MATCH (t:Task {id: $id}) MERGE (a:Agent {name: $agent}) CREATE (a)-[:ASSIGNED]->(t) "
                           "SET t.status = 'assigned' WITH t UNWIND $fs AS f MATCH (x:File {path: f.p}) "
                           "CREATE (t)-[:PLANS_TO_TOUCH {why: f.why}]->(x)",
                           {"id": t["id"], "agent": record_as[t["id"]],
                            "fs": [{"p": p, "why": "; ".join(w)} for p, w in files.items()]})
        ids = list(plan)
        conflicts = [{"a": a, "b": b, "shared": sorted(set(plan[a]["edit"]) & set(plan[b]["edit"]))}
                     for i, a in enumerate(ids) for b in ids[i + 1:] if set(plan[a]["edit"]) & set(plan[b]["edit"])]
        return {"tasks": plan, "conflicts": conflicts, "waves": waves(plan, conflicts)}


def waves(plan: dict, conflicts: list[dict]) -> list[list[str]]:
    """Greedy schedule: a task runs once its dependencies are done and it shares no file with another task in the wave."""
    clash = {(c["a"], c["b"]) for c in conflicts} | {(c["b"], c["a"]) for c in conflicts}
    done, left, out = set(), list(plan), []
    while left:
        wave = []
        for t in left:
            if set(plan[t]["depends_on"]) <= done and all((t, w) not in clash for w in wave):
                wave.append(t)
        if not wave:
            out.append(left)
            break
        out.append(wave)
        done |= set(wave)
        left = [t for t in left if t not in wave]
    return out
