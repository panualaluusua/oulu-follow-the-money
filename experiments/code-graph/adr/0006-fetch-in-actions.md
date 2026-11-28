---
id: ADR-0006
title: Data is fetched in GitHub Actions and committed as aggregated CSV
status: accepted
date: 2026-11-27
governs: [etl/fetch.py::main, etl/fetch.py::get, etl/sources.py]
---
The open-data portal and TED are not reachable from the development sandbox, so `etl/fetch.py` runs in
the `fetch-data` workflow and commits aggregated files to `data/agg/`. Raw files are not committed.
Consequence: a new source is added in `sources.py` + `fetch.py` and must be runnable as a selectable part
of the workflow; the build reads only `data/agg/`.
