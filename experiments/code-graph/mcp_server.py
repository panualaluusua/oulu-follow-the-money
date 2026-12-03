"""MCP server (stdio) over the local code graph, for a coding or planner agent.

    python experiments/code-graph/mcp_server.py            # stdio

Claude Code: `claude mcp add codegraph -- python experiments/code-graph/mcp_server.py`

The generic alternative is Relate's own server on the same file:
    relate serve --database experiments/code-graph/code.rl --mcp stdio
which gives get_schema / read_cypher / write_cypher but not the bundled impact and plan tools below.
Only one process may write the store: stop this server before rebuilding with build.py.
"""
from __future__ import annotations

import asyncio
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mcp.server.mcpserver import MCPServer  # noqa: E402

from codegraph import SCHEMA, CodeGraph  # noqa: E402

# Relate connections are thread-affine, and the MCP SDK runs sync tools on a thread pool. So one
# dedicated worker thread owns the connection and every tool call is executed on it.
_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="relate")
_g: list[CodeGraph] = []
_pool.submit(lambda: _g.append(CodeGraph())).result()


async def on_db(fn, *args):
    return await asyncio.get_running_loop().run_in_executor(_pool, lambda: fn(_g[0], *args))


server = MCPServer("codegraph", instructions=(
    "Architecture and planning memory for this repository. Before editing a function, call `impact`. "
    "Before splitting work among subagents, call `plan`, then `assign` to record who does what. "
    "Use read_cypher for anything else; the schema is in get_schema."))


def dump(x) -> str:
    return json.dumps(x, ensure_ascii=False, indent=1, default=str)


@server.tool()
async def get_schema() -> str:
    """Graph model, relationship types and vector indexes."""
    return SCHEMA


@server.tool()
async def read_cypher(query: str, params: dict | None = None) -> str:
    """Run a read-only Cypher query and return the rows as JSON."""
    if any(w in query.upper() for w in ("CREATE", "MERGE", "DELETE", "SET ", "REMOVE", "DROP")):
        return "refused: use write_cypher for writes"
    return dump(await on_db(lambda g: g.q(query, params)))


@server.tool()
async def write_cypher(query: str, params: dict | None = None) -> str:
    """Run a Cypher write (for example to record a decision, task or note) and commit it."""
    return dump(await on_db(lambda g: g.write(query, params)))


@server.tool()
async def vector_search(text: str, label: str = "Function", k: int = 8) -> str:
    """Nearest nodes by (lexical) embedding. label: Function, File, Commit, Decision or Task."""
    return dump(await on_db(lambda g: g.vector_search(text, label, k)))


@server.tool()
async def impact(target: str) -> str:
    """What to check before changing `target` ('etl/embed.py::embed' or a file path): transitive callers,
    cross-language twins, governing decisions, downstream pipeline steps, history and co-changed files."""
    return dump(await on_db(lambda g: g.impact(target)))


@server.tool()
async def plan(touch: dict[str, list[str]] | None = None) -> str:
    """Split the backlog. `touch` maps task id -> files you intend to edit; omit it to let vector
    retrieval guess. Returns edit sets (+ twins), decisions, steps to rerun, conflicts and parallel waves."""
    return dump(await on_db(lambda g: g.plan(touch)))


@server.tool()
async def assign(task: str, agent: str, files: list[str]) -> str:
    """Record in the graph that `agent` works on `task` and plans to edit `files`."""
    def run(g):
        g.plan({task: files}, record_as={task: agent})
        return g.q("MATCH (a:Agent)-[:ASSIGNED]->(t:Task {id: $t})-[:PLANS_TO_TOUCH]->(f:File) "
                    "RETURN a.name AS agent, t.id AS task, collect(f.path) AS files", {"t": task})
    return dump(await on_db(run))


if __name__ == "__main__":
    try:
        server.run("stdio")
    finally:  # close on the owning thread, before interpreter teardown
        _pool.submit(lambda: (_g[0].conn.close(), _g.clear())).result()
        _pool.shutdown()
