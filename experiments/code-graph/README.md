# Kokeilu: Relate koodausagentin arkkitehtuuri- ja suunnittelumuistina

Prototyyppi, ei tuote. Kysymys: auttaako paikallinen Relate-graafi (AST + git-historia + ADR:t +
vektoroidut tehtävät, MCP:n kautta) koodausagenttia (1) arkkitehtuurisuunnittelussa ja (2)
suunnittelija-agentin muistina, kun se jakaa työtä aliagenteille? Testikoodikantana tämä repo.
Hackathon-sivustoon ei kosketa: kaikki on tässä kansiossa, ja graafi rakennetaan tiedostoon `code.rl` (ei gitissä).

```bash
pip install relate-db==1.4.0 mcp       # mcp 2.x
python experiments/code-graph/build.py # 0,2 s: 125 solmua, 288 suhdetta
python experiments/code-graph/eval.py  # kirjoittaa results.md
python experiments/code-graph/mcp_smoke.py   # MCP-asiakas stdio:lla: listaa työkalut ja kutsuu niitä
claude mcp add codegraph -- python experiments/code-graph/mcp_server.py
```

| Tiedosto | Mitä |
|---|---|
| `build.py` | Python-AST (`etl/`), kevyt regex-jäsennys (`web/*.js`), `git log --numstat`, `adr/*.md`, `tasks.json` → Relate |
| `codegraph.py` | Kyselyt: `impact`, `downstream`, `plan` (työnjako, konfliktit, aallot), `vector_search` |
| `mcp_server.py` | MCP-palvelin: get_schema, read_cypher, write_cypher, vector_search, impact, plan, assign |
| `adr/` | 6 päätöstä, kirjoitettu jälkikäteen READMEsta ja docstringeistä. `governs:` linkittää päätöksen funktioihin |
| `tasks.json` | 6 realistista backlog-tehtävää. `expected` on käsin tehty vastausavain, jota ei ladata graafiin |
| `results.md` | Kaikki kysymykset, graafin vastaukset ja grep/git-vertailu |

## Mallin ydin

```
(:Function)-[:CALLS]->(:Function)-[:DEFINED_IN]->(:File)-[:WRITES|READS]->(:Artifact)
(:Function)-[:MIRRORS]-(:Function)                  # Python/JS-kaksoset (ADR-0003)
(:Decision)-[:GOVERNS]->(:Function|:File)
(:Commit)-[:TOUCHED]->(:File)   (:Task)-[:DEPENDS_ON]->(:Task)
(:Agent)-[:ASSIGNED]->(:Task)-[:PLANS_TO_TOUCH]->(:File)   # suunnittelijan muisti, kirjoitetaan ajon aikana
```

## Tulokset lyhyesti

**1. "Mihin tiedostoihin tämä tehtävä koskee?" automaattisesti: graafi ei voita grepiä.**
Top-4 tiedostoa, keskiarvo kuudesta tehtävästä: grep-avainsanat P 0,38 / R 0,61, vektorihaku
0,38 / 0,60, vektori + kaksoset 0,36 / 0,60. Upotus on leksikaalinen (hajautetut sanat + trigrammit,
koska Hugging Face ei ollut tavoitettavissa), joten se on käytännössä grep vektorina. Oikea
semanttinen malli voi muuttaa tätä, mutta pienessä repossa LLM lukee tiedostolistan suoraan.

**2. Muutoksen vaikutus ennen muokkausta: graafi tuo tietoa, jota tekstihaku ei näe.**
`impact('etl/embed.py::embed')` (3 ms) palauttaa kutsujan, *JS-kaksosen* `web/embed.js::embed` ja sen
kolme kutsujaa, päätöksen ADR-0003 ("vaihda molemmat tai selainhaku hajoaa") sekä uudelleenajettavat
putken vaiheet järjestyksessä: `build_graph → stories / export_web → app.js`. `grep 'embed('` löytää
samat kutsukohdat yhdellä komennolla, mutta ei kerro sääntöä eikä putken suuntaa. Myös
`downstream('etl/build_graph.py')` antaa järjestyksen, grep vain tiedostolistan.

**3. Suunnittelija-agentin muisti: tässä graafi on aidosti hyödyllinen.**
Kun suunnittelija ilmoittaa tehtäväkohtaiset muokkaustiedostot (`plan(touch)`), graafi laskee 30 ms:ssä
konfliktit (esim. T1 × T2: `build_graph.py, fetch.py, sources.py`), rinnakkaiset aallot
`[T1, T4] → [T2, T5] → [T3, T6]`, huomioitavat päätökset ja uudelleenajot. `assign` tallentaa kuka tekee
mitä, ja uusi prosessi kysyy samasta tiedostosta esim. "kuka muokkaa build_graph.py:tä?" tai
"mitkä tehtävät odottavat ketä?" (alle 2 ms). Graafin oma kysely, jota mikään listaus ei anna suoraan:
*mitkä työn alla olevat tehtävät muokkaavat koodia, joka kutsuu yksityisyyspäätöksen ADR-0004
funktioita?* → T1, T2 (build_graph.py: supplier_key, is_named_org), T2–T4 (app.js: search, focus).

**4. Ei hyötyä:** historia- ja "kuka muutti" -kysymykset (`git log` riittää), ADR-haku (grep riittää,
kun ADR mainitsee funktion nimen).

## Rajoitteet ja havainnot

- Repo on pieni (1 300 riviä, 14 committia, tekijät Claude ja bot). "Kuka teki mitä" on ohut, ja pienessä
  repossa koko koodi mahtuu kontekstiin, joten tämä on graafille epäedullinen testi.
- ADR-linkit (`governs:`) ja tehtävien muokkausjoukot ovat käsityötä. Graafin arvo riippuu siitä, että joku
  pitää ne ajan tasalla. Tämä on suurin kustannus.
- Tiedostotaso on liian karkea: `app.js`:ään osuu neljä ADR:ää ja kaikki UI-tehtävät "konfliktoivat".
  Funktiotason suunnitelmat (`PLANS_TO_TOUCH` funktioon) terävöittäisivät.
- Artefaktiputki (READS/WRITES) on päätelty heuristisesti `Path`-lausekkeista; toimii tässä repossa.
- Relate: Python-API toimi heti, Cypher (muuttuvapituiset polut, UNION, vektori-indeksit) ilman ongelmia.
  Yhteydet ovat säiekohtaisia, ja MCP SDK ajaa työkalut säiepoolissa: ratkaistu yhdellä omalla säikeellä
  (`mcp_server.py`). Yhteys pitää sulkea samassa säikeessä ennen sammutusta, muuten pyo3-paniikki.
- `relate serve --mcp stdio`: v1.4.0 Linux-binääri latautui ja sen SHA256 täsmää Homebrew-reseptiin, mutta
  pilviympäristön turvasääntö esti ajamasta ladattua binääriä, joten sitä ei testattu. Omalla koneella:
  `relate serve --database experiments/code-graph/code.rl --mcp stdio --read-only` antaa geneeriset
  get_schema / read_cypher / write_cypher samalle tiedostolle.
- Valmista: PyPI:ssä on [`relate-codemem`](https://github.com/cedricbarbin/relate-codemem) (Claude Code -muisti
  Relatella: tree-sitter, kutsugraafi, hookit, päätökset). Relate-CLI:ssä on myös `relate run git-to-graph`.
  Koodi-indeksiä ei kannata rakentaa itse; erottava osa olisi suunnittelijan työnjakomuisti.
