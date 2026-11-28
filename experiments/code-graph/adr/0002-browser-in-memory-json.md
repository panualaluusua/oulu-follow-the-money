---
id: ADR-0002
title: Browser graph is in-memory, rebuilt from a JSON export on every visit
status: accepted
date: 2026-11-27
governs: [etl/export_web.py::main, web/graphdb.js::loadGraph, web/app.js::boot]
---
Relate WASM cannot open `.rl` files, and the site is read-only and static (GitHub Pages). So
`export_web.py` exports payments of at least 5,000 EUR (98 % of the money) to `web/data/graph.json`, and
`graphdb.js` rebuilds an in-memory graph in about 5 s. Nothing is persisted in the browser and nothing
leaves it. Consequence: the JSON schema written by `export_web.py` and the loader in `graphdb.js` must
change together; the agent's `SCHEMA` string in `graphdb.js` must describe the browser graph.
