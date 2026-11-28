"""Smoke test: start mcp_server.py over stdio as an MCP client would, list tools, call a few."""
import asyncio
import sys
from pathlib import Path

from mcp import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client

HERE = Path(__file__).resolve().parent


async def main():
    params = StdioServerParameters(command=sys.executable, args=[str(HERE / "mcp_server.py")])
    async with stdio_client(params) as (r, w), ClientSession(r, w) as s:
        await s.initialize()
        tools = await s.list_tools()
        print("tools:", [t.name for t in tools.tools])
        for name, args in [
            ("impact", {"target": "etl/privacy.py::is_named_org"}),
            ("assign", {"task": "T4", "agent": "frontend-agent", "files": ["web/app.js"]}),
            ("read_cypher", {"query": "MATCH (a:Agent)-[:ASSIGNED]->(t:Task)-[:PLANS_TO_TOUCH]->(f:File) "
                                      "RETURN a.name AS agent, t.id AS task, f.path AS file"}),
        ]:
            res = await s.call_tool(name, args)
            print(f"\n== {name} {args}\n" + res.content[0].text[:1500])


asyncio.run(main())
