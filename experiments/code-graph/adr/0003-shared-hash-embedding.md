---
id: ADR-0003
title: Deterministic hashed-trigram embedding, identical in Python and the browser
status: accepted
date: 2026-11-27
governs: [etl/embed.py::embed, web/embed.js::embed, etl/build_graph.py::build, web/graphdb.js::loadGraph, web/app.js::search]
mirrors: [etl/embed.py::embed, web/embed.js::embed]
---
Unit, account and notice names are embedded with 256-d hashed character trigrams (FNV-1a). No model
download and no API key, and the browser can embed the user's search text with exactly the same function
and run the same Relate vector search. Consequence: `etl/embed.py` and `web/embed.js` are twins. Changing
one without the other silently breaks browser search (vectors stop matching). Swapping to a real model
means the browser needs the same model (for example via transformers.js) or precomputed query vectors.
