---
id: ADR-0005
title: Show interesting patterns, never claims of wrongdoing; every number with its Cypher
status: accepted
date: 2026-11-27
governs: [etl/stories.py::main, web/app.js::renderStories, web/app.js::headline]
---
Stories are saved Cypher files in `queries/` with a caveat header. The site shows the query behind every
number and the agent prompt follows the same framing. Consequence: a new story needs a `caveat:` header,
and story text must not name individual small companies as culprits.
