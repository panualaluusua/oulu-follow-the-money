---
id: ADR-0004
title: Sole traders are never shown by name
status: accepted
date: 2026-11-27
governs: [etl/privacy.py::is_named_org, etl/build_graph.py::supplier_key, etl/ted_legacy.py::main, web/app.js::focus, web/app.js::search]
---
Only suppliers whose name carries a company or public-body marker are shown by name; everything else is
folded into one aggregated node per buyer. The rule lives in `etl/privacy.py` and is applied at build
time, so the browser only ever receives aggregated sole traders. Consequence: any new data source or new
supplier attribute (for example Y-tunnus links, company-group data) must pass through `is_named_org`
before reaching the graph or the UI.
