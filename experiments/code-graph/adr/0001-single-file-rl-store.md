---
id: ADR-0001
title: Saved graph is one single-file .rl store, built through a temp file
status: accepted
date: 2026-11-27
governs: [etl/build_graph.py::build, etl/stories.py::main, etl/export_web.py::main]
---
The full graph is saved as `data/graph/oulu-region.rl` (single-file Relate store: snapshot + WAL in one
file) so it is easy to commit, download and open read-only from Python, the CLI or MCP. `build()` writes
`*.building.rl` and renames it only on success, so a failed build never leaves a half-written graph.
Readers (`stories.py`, `export_web.py`) must open it with `read_only=True`. The file is committed gzipped.
Consequence: any change to the graph schema in `build_graph.py` requires re-running `stories.py` and
`export_web.py`, which read this file.
