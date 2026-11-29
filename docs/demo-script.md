# Demo video script (1:45)

Record the screen at 1280×800 in Chrome, with the live site
http://localhost:8000/ (served with `python3 -m http.server -d web 8000`) already loaded once (warm cache).
Narrate in English (judges), keep the UI in English via the FI/EN toggle, and add Finnish subtitles if you post it on LinkedIn.
Have an Anthropic API key in the clipboard, and cut the key-pasting moment out of the video.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00–0:12 | Hero: title, KPI tiles, "Relate graph ready in your browser … 4–5 s". | "In 2025 Finnish journalists spent weeks showing that Oulu bought machine work outside its framework agreements. All the raw data was already open. It just wasn't connected." |
| 0:12–0:22 | Scroll a little: the model diagram from the README, or just say it over the KPIs. | "Oulu follow the money puts €6.6 billion of invoices from four public buyers, 11,000 suppliers and every EU award notice into one Relate graph, and runs it in the browser with Relate's WebAssembly build." |
| 0:22–0:45 | Story 1: stacked bars. Click **Run in browser** and show the "Ran in your browser in … ms" line. Then click **Show Cypher**. | "First, the follow-up story. Of Oulu's maintenance and machine-work spend, the share going to suppliers with an Oulu EU-level award rose from 30 to 40 percent by 2024, then dipped in 2025. Every number is a Cypher query you can rerun. Note the caveat: national tenders aren't in TED, so this is a pattern, not a claim." |
| 0:45–1:02 | Story 2: bars "Where did Maanrakennus go?". | "The cost centre at the centre of the story disappears from the 2025 data. Name search fails. The graph doesn't: follow its suppliers and the money shows up under the street and road units." |
| 1:02–1:22 | Explore: type `konevuokra`, click the unit hit, then click a supplier node, then one of its award notices. Show the side panel's TED link. | "Search uses Relate's vector index, so Finnish word forms still match. Click to walk the graph: unit, supplier, the tenders it won, and how much it billed before and after." |
| 1:22–1:40 | Ask: paste key (cut), pick the first example question, run. Expand one tool call to show the Cypher. | "Or just ask. Claude writes Cypher against the same in-browser graph, with your own key, and shows every query it runs." |
| 1:40–1:45 | Back to the hero, or the GitHub README. | "Open data, open graph, open queries. Saved graph and MCP setup are in the repo." |

## Shot checklist
- Toggle EN before recording; reload so the graph load time is visible.
- Story 1 "Run in browser" takes about 2–3 s; keep it in the cut, since it shows real local execution.
- Avoid lingering on individual company names; the framing is patterns, not culprits.
- Final frame: repo URL `github.com/panualaluusua/oulu-follow-the-money`.
