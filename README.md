# Oulu follow the money

**Where does the Oulu region's tax money go?** One [Relate](https://relatedb.ai) graph joins four public buyers' purchase invoices for 2022–2025 (€6.6 billion, 11,377 suppliers) with the EU-level award notices those buyers published. You can explore it in your browser, query it with Cypher, or ask an AI agent about it, all on the same graph.

**Live demo:** https://panualaluusua.fi/oulu-follow-the-money/ (also https://panualaluusua.github.io/oulu-follow-the-money/) (static site, Relate WASM, no server, no login)

> We describe *interesting patterns*, never wrongdoing. Sole traders are never shown by name. Every number on the site comes with the Cypher query that produced it.

![Graph model](docs/model.svg)

## Why

In 2025, Yle and Kaleva reported that the City of Oulu bought machine work outside its framework agreements in 2022–24 ([Yle 1](https://yle.fi/a/74-20142928), [Yle 2](https://yle.fi/a/74-20149061)). Getting there took journalists weeks of spreadsheets and information requests. The raw material was already open data, but it was spread across separate files: invoices per buyer and year, and award notices in another system. Every year the cost-centre names change too.

The questions are about **connections**, so they suit a graph:

- Which suppliers got this unit's money, and did any of them win an award from this buyer?
- A cost centre disappeared in 2025. Where did its suppliers go?
- Which suppliers do Oulu, Liminka, Ii and the wellbeing services county share, and which of the four has competed them at EU level?

**Intended users:** local journalists, council members and auditors (*tarkastuslautakunta*), procurement staff benchmarking neighbouring buyers, and curious residents. Commercial tools such as Handata exist, but this one is free, open and reproducible, and anyone can rerun it each year when new data is published.

## What it does

| | |
|---|---|
| **Stories** | Five saved Cypher queries ([`queries/`](queries)), precomputed on the full graph and runnable live in your browser with one click. |
| **Explore** | Hybrid search: vector search over unit and notice names plus a name match over suppliers. Clicking a node expands its neighbourhood (sigma.js) and shows money by year, accounts, award notices and links to TED. |
| **Own Cypher** | A read-only query box against the in-browser graph. |
| **Ask the agent** | Claude writes and runs Cypher through three tools (`get_schema`, `read_cypher`, `vector_search`), shows every query it runs, and follows the same framing rules. You bring your own key. |
| **MCP** | The saved `.rl` graph can be served to any MCP client with `relate serve --mcp stdio --read-only`. |

### Findings (full graph)

1. **The ohiostot follow-up.** These figures cover Oulu's three maintenance and machine-work accounts: *Rak/alueiden rak/k.pitopalv.*, *Koneiden ja laitteiden vuokrat* and *Kon/kal/laitt. Rak/k.pitopalv.*, about €47–50 M a year. The share going to suppliers with an Oulu EU-level award in this data was 30 % in 2022, 34 % in 2023, 40 % in 2024 and 36 % in 2025. Another 55–63 % went to suppliers with no such award found. That is not evidence of anything: national (Hilma) tenders, small purchases, in-house companies and joint frameworks are not in the data.
2. **Where did "Maanrakennus" go?** The cost centre at the heart of the story is missing from the 2025 data, and name search can't find a successor. The graph can: its 2022–24 suppliers bill *KADUT, TIET, SILLAT, TORIT YM.* (€14.8 M in 2025), *Liikennealueiden kunnossapito*, *Viheralueiden kunnossapito* and others in 2025.
3. **Renamed units.** 351 candidate renames were found with Relate's vector index, for example *Liikennealueet* → *Liikennealueiden kunnossapito* and *Työmarkkinatuen kuntaosuus* → *Työttömyysturvan kuntaosuus*. Year-on-year comparisons don't break when names change.
4. **Shared suppliers** across the four buyers, and which buyer has an EU award with each of them. This lets a municipality see whom to ask about prices and terms.
5. **Concentrated units:** units where one organisation gets over 80 % of more than €0.5 M in spend. Often the reason is natural (in-house companies, licences), and the list shows where tender timing matters.

## Relate usage

| Where | How Relate is used |
|---|---|
| Build ([`etl/build_graph.py`](etl/build_graph.py)) | The embedded Python package `relate-db` 1.4.0 writes the graph with `UNWIND` batches, creates property indexes and three **vector indexes** (`unit_emb`, `account_emb`, `notice_emb`, 256-d cosine), and finds renamed units with `db.index.vector.queryNodes` combined with graph filters (same buyer, non-overlapping years). |
| Saved graph | [`data/graph/oulu-region.rl.gz`](data/graph): **14,031 nodes, 167,465 relationships** in a single `.rl` file. |
| Stories ([`etl/stories.py`](etl/stories.py)) | The same Cypher files run on the saved graph, opened `read_only=True`. |
| Browser ([`web/graphdb.js`](web/graphdb.js)) | **Relate WASM** (`@relate/relate-wasm` 1.4.0) builds an in-memory graph from [`web/data/graph.json`](web/data) in about 5 s: payments ≥ €5,000 (28,582 PAID relationships, 98.4 % of the money). Stories, explorer, vector search and the agent all query it locally. |
| Agents | The in-browser agent calls Relate directly. Desktop agents use `relate serve --mcp stdio` on the saved file (see below). |

### Storage mode, and why

- **Saved graph: single-file `.rl` store** (`relate.connect("data/graph/oulu-region.rl")`). One file holds the snapshot and the WAL, so it is easy to commit, download and open read-only from Python, the CLI or MCP. It is built through a temporary `*.building.rl` file and renamed only on success, so a failed build never leaves a half-written graph. The 61 MB file is stored gzipped (5.3 MB) in git: run `gunzip -k data/graph/oulu-region.rl.gz` once.
- **Browser: in-memory** (`new RelateDb()`). The WASM build can't open `.rl` files, and the site is read-only, so the browser graph is rebuilt from a compact JSON export of the saved graph on every visit. Nothing is persisted and nothing leaves the browser.

### Graph model

```
(:Buyer {name})<-[:OF]-(:Unit {id, name, buyer, eur, firstYear, lastYear, emb})
(:Unit)-[:PAID {year, account, eur, rows}]->(:Supplier {id, name, ytunnus, kind, eur})
(:Supplier)-[:WON]->(:Notice {id, title, date, cpv, url, emb})-[:AWARDED_BY]->(:Buyer)
(:Unit)-[:SIMILAR {score}]->(:Unit)          candidate renames across years
(:Account {name, emb})                        account names, for semantic search
```

One `PAID` relationship = unit × supplier × year × account. A supplier's `id` is `y:<Y-tunnus>` (Finnish business ID), `n:<normalised name>` when the ID is missing, or `anon:<buyer>` for the aggregated sole-trader node.

## Try it

### 1. In the browser (no install)

Open https://panualaluusua.fi/oulu-follow-the-money/. The graph loads in about 5 s. Then click **Run in browser** on a story, search for `maanrakennus` or `joukkoliikenne`, and click nodes.

**Agent (optional, needs your own key):**
- Provider: **Anthropic**. Default model: **`claude-opus-5-5`**. You can also choose `claude-sonnet-5-5` or `claude-haiku-5-5` in the dropdown.
- Where the key goes: paste your Anthropic API key into the key field in the **Ask the agent** section. The key lives only in that browser tab's memory. It is never stored, never sent anywhere except `api.anthropic.com`, and is gone on reload. The site makes the request straight from the browser with the official SDK (`dangerouslyAllowBrowser`), and there is no backend.
- The agent sees only the graph. It runs read-only Cypher (write clauses are rejected), and every query is shown in the chat.

### 2. Locally

```bash
git clone https://github.com/panualaluusua/oulu-follow-the-money && cd oulu-follow-the-money
python3 -m http.server -d web 8000      # open http://localhost:8000
```

### 3. The saved graph with Python

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r etl/requirements.txt
gunzip -k data/graph/oulu-region.rl.gz
python -m etl.stories                     # runs queries/*.cypher on the saved graph
python - <<'PY'
import relate
cur = relate.connect("data/graph/oulu-region.rl", read_only=True).cursor()
cur.execute("""MATCH (u:Unit {id: 'Oulun kaupunki|Maanrakennus'})-[p:PAID]->(s:Supplier)
               RETURN s.name AS supplier, round(sum(p.eur)) AS eur ORDER BY eur DESC LIMIT 5""")
print(cur.fetchall())
PY
```

### 4. MCP (Claude Desktop, Claude Code or any MCP client)

Install the Relate CLI (`curl -sSfL https://relatedb.ai/install.sh | bash`), unzip the graph as above, then:

```bash
claude mcp add oulu-money -- relate serve --mcp stdio --database "$PWD/data/graph/oulu-region.rl" --read-only
```

For Claude Desktop, add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "oulu-money": {
      "command": "relate",
      "args": ["serve", "--mcp", "stdio", "--database", "/absolute/path/to/oulu-follow-the-money/data/graph/oulu-region.rl", "--read-only"]
    }
  }
}
```

`--read-only` exposes only `get_schema` and `read_cypher`. Try asking *"Which Oulu units paid the suppliers of Maanrakennus in 2025?"*

### 5. Rebuild everything from open data

```bash
python -m etl.fetch invoices pohde ted    # avoindata.suomi.fi + TED API -> data/agg/
python -m etl.build_graph                 # -> data/graph/oulu-region.rl (about 1 min)
python -m etl.stories                     # -> web/data/stories.json
python -m etl.export_web                  # -> web/data/graph.json
```

The fetch step also runs as a GitHub Actions workflow (`.github/workflows/fetch-data.yml`), which is how the committed `data/agg/` was produced. Older (pre-eForms) TED notices only list winners in the notice XML, which ted.europa.eu serves to browsers but not to CI. [`etl/ted_legacy.js`](etl/ted_legacy.js) was run in a normal browser tab on ted.europa.eu (sequential, one request at a time), and [`etl/ted_legacy.py`](etl/ted_legacy.py) turned its output into `data/agg/ted_awards_legacy.csv`.

## Side demo: Pikkujoulu-Rashomon (fictional)

[`web/pikkujoulut/`](web/pikkujoulut/) is a lighter, fully fictional demo on the same Relate WASM stack:
a made-up company's office Christmas party, eight conflicting stories and a missing scarf.
Live: https://panualaluusua.fi/oulu-follow-the-money/pikkujoulut/

- **Load** runs nine Cypher statements into `new RelateDb()` (`:memory:`); the graph view is drawn from
  `MATCH` queries against the database, not from a JavaScript array.
- Five Sunday-morning tasks (the scarf, who lied about going home, why the fire brigade came to the office sauna, whose idea the after-party was, who sent a 3 a.m. all-company Slack message from someone else's phone). **Muistele kovemmin!** ("remember harder") runs one small Cypher query per press that
  walks a single relationship further (for example `(cur)-[:HANDED]->(seuraava)`), so you watch the database traverse
  the graph hop by hop. **Ratkaise kerralla** runs the equivalent multi-hop query instead: a time-ordered path,
  contradiction detection on timestamps (`e.t > c.left_at + duration('PT30M')`) or a root-cause walk up a
  `REPLY_TO|INSPIRED_BY` chain.
- The graph is drawn as SVG from `MATCH` results and lights up the nodes and relationships each query returned.
- A slim strip under the graph shows the last statement, rows, time and network requests since load (stays 0).
  It opens the **Relate engine drawer**: every statement with parameters, parse/plan/execute timings and plan-cache status
  from Relate's result envelope, write stats, an optional `PROFILE` operator tree, the Relate version from
  `dbms.components()` and WASM memory.
- **🤖 Miten agentti käyttäisi tätä muistia?** plays a scripted agent that uses the graph as its memory: `get_schema`, then `read_cypher` calls (run for real against the in-browser Relate) and an HR memo built only from the query results. No LLM call or API key; a real agent would get the same tools from Relate's MCP server.
- 60-second video script: [docs/pikkujoulut-video.md](docs/pikkujoulut-video.md).

## Data sources and licences

| Data | Source | Licence |
|---|---|---|
| City of Oulu purchase invoices 2022–2025 | [avoindata.suomi.fi: oulun-kaupungin-ostolaskut_](https://www.avoindata.fi/data/fi/dataset/oulun-kaupungin-ostolaskut_) | CC BY 4.0 |
| Municipality of Liminka purchase invoices 2022–2025 | avoindata.suomi.fi: limingan-kunnan-ostolaskut-2022…2025 | CC BY 4.0 |
| Municipality of Ii purchase invoices 2025 | avoindata.suomi.fi: iin-kunnan-ostolaskudata-2025 | CC BY 4.0 |
| North Ostrobothnia wellbeing services county (Pohde) 2023–2025 | State Treasury / Hansel [Tutkihankintoja](https://www.avoindata.fi/data/fi/dataset/tutkihankintoja-data) | CC BY 4.0 |
| Award notices and winners | [TED](https://ted.europa.eu) API v3 and notice XML, Publications Office of the EU | EU reuse policy (Commission Decision 2011/833/EU) |

Kempele, Muhos, Tyrnävä, Lumijoki and Hailuoto publish no invoice data, so they are not included.

## Limitations (read before quoting a number)

- Invoices can't be tied to an individual contract or order. The graph shows money flows and award notices side by side, not "this invoice belongs to that tender".
- **TED only covers procurements above EU thresholds.** National tenders (Hilma), direct purchases below thresholds, municipality-owned in-house companies (*sidosyksiköt*) and joint-procurement frameworks (Hansel, KL-Kuntahankinnat) appear here with no notice of their own. "No EU award found" ≠ "not competed".
- Supplier identity: the Y-tunnus where present, otherwise the normalised name. Factoring suffixes (e.g. "/ NORDEA RAHOITUS") are stripped.
- Oulu's 2022 data still includes health and social services, which moved to the wellbeing services county in 2023. The county's data starts in 2023.
- Rename links (`SIMILAR`) are candidates proposed by name similarity, not official mappings.
- The browser graph drops payment rows under €5,000 (1.6 % of the money), so live browser results can differ slightly from the precomputed numbers.

## Privacy

A supplier is shown by name only if its name carries a company or public-body marker (Oy, Oyj, Ky, Ay, Ab, kunta, yhdistys …; see [`etl/privacy.py`](etl/privacy.py)). Toiminimi (Tmi) names, personal names and Oulu's own "Yksityinen elinkeinonharjoittaja" rows are folded into **one aggregated node per buyer**. The rule is deliberately conservative, so a few small firms without a marker are hidden too. TED winners that look like people are dropped before they reach the repo.

## Tools and AI use

- **Relate** 1.4.0: embedded Python (`relate-db`), WASM (`@relate/relate-wasm`) and the CLI/MCP server.
- **Frontend:** plain ES modules, sigma.js 4 and graphology for the graph view, and the Anthropic TypeScript SDK in the browser for the agent. These are vendored as one esbuild bundle ([`web/vendor/`](web/vendor)), and there is no build step to serve the site.
- **ETL:** Python 3, pandas, requests and openpyxl.
- **AI:** the project was built with **Claude Code**, which did data discovery, the ETL, the graph model, the queries and the site, working from the author's direction. The in-app agent uses **Claude** through the Anthropic API with the visitor's own key. Embeddings are a deterministic character-trigram hash (no model, no API), implemented identically in [`etl/embed.py`](etl/embed.py) and [`web/embed.js`](web/embed.js), so the browser can embed search text and query the same vector index.

## Repository layout

```
etl/            fetch, build_graph, stories, export_web, embed, privacy, ted_legacy
queries/        the saved story queries (Cypher with metadata headers)
data/agg/       aggregated open data (input to the graph)
data/graph/     saved Relate graph (oulu-region.rl.gz) + stats.json
web/            the static site (GitHub Pages), including web/data and vendored libraries
docs/           demo script, model diagram
```

## Licence

Code: MIT (see [LICENSE](LICENSE)). The data stays under its original licences (CC BY 4.0, attribution above; TED under the EU reuse policy).
