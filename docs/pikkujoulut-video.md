# Pikkujoulu-Rashomon: 60 s video script

Page: https://panualaluusua.fi/oulu-follow-the-money/pikkujoulut/

Record in Chrome at 1440×900 (or 1280×800), page zoom 100 %, with DevTools docked at the bottom
and the **Network** tab open with "Disable cache" off. Load the page once beforehand so the WASM
is cached, then reload right before recording so the engine panel starts clean.
The page works in Finnish; add English subtitles for an international LinkedIn audience.

| Time | On screen | Voice-over / caption |
|---|---|---|
| 0–5 s | Hero: "Mitä hittoa pikkujouluissa tapahtui?" and the Sunday WhatsApp messages. Below, the dark winter-night graph stage is empty; the slim strip at its bottom shows a green dot, "Relate 1.4.0 · WASM", 0 nodes, 0 network requests. | "Sunday morning. Eight colleagues, three versions of Friday night, one missing scarf." |
| 5–15 s | Click **🎄 Lataa Fiktio Oy:n pikkujoulut**. Nodes pop in step by step (people, places, receipts, messages) while the bottom strip flashes each `CREATE`. Briefly show DevTools Network: nothing new. | "Every receipt, photo and message goes into a real graph database, Relate, running in this browser tab. Zero requests. Nothing leaves the laptop." |
| 15–32 s | Task **🧣 Missä on TJ:n huivi?** Mash **🤯 Muistele kovemmin!** five times. Each press: the screen shakes, a glowing dot travels one relationship, the caption on top shows the exact pattern Relate matched (`(cur)-[:HANDED]->(seuraava)` → 1 row, ~1 ms) and a hung-over memory appears in the trail. | "Remembering is hard. A graph database just walks one relationship at a time: narikka, Make, Jere, the mic stand… and the lost-and-found box." |
| 32–42 s | Task **🕚 Kuka valehtelee kotiinlähdöstä?** Mash a few times: claims light up, then the receipts that contradict them turn red (including the fire brigade report from the office sauna); Sanna turns green. | "Who lied about going home? The fire brigade report from the office sauna disagrees." |
| 42–52 s | Task **📱 Kuka lähetti viestin Maken nimissä?** Mash: Slack message → `[:SENT_FROM]` → Make's work phone → `[:IN]` → Make's coat → `[:HANDED]` → Onni turns red, while Make's own taxi receipt ("no coat, −6 °C") turns him green. | "And who told the whole company at 3 a.m. that everyone gets a raise? Not Make. His phone was in the coat he lent to Onni." |
| 52–60 s | Task **🎤 Kenen idea jatkot oikeasti oli?** Click **⚡ Anna Relaten ratkaista kerralla**: the whole chain lights up at once, back to the CEO's own e-mail. Click the bottom strip to slide open the **Konepelti** drawer for a second. End frame: "Relate · WebAssembly · 0 network requests". | "Or skip the hangover: one multi-hop query, a few milliseconds, all in your browser. It was the CEO's idea." |

Optional extra beat (+8 s): click **🤖 Miten agentti käyttäisi tätä muistia?** The agent runs `get_schema` and four
`read_cypher` calls against the same graph, then writes a Monday memo for HR. Caption: "Same graph, now as an agent's memory."

## LinkedIn post ending (suggested)

> A silly office-party demo, but technically it is exactly the architecture for internal audit,
> finding contradictions between contracts, or handling public-sector data when not a single byte
> may go to the cloud: a graph database in the browser tab, multi-hop queries, and nothing to wipe on a server.

## Shot checklist

- The caption on top of the graph and the bottom strip show what Relate ran on every press; keep them in frame.
- Optional "user can add a clue" beat: open the Konepelti drawer → **Kirjoita oma Cypher-kysely** →
  **➕ Uusi vihje: Sanna nakkikioskilla 01.10**, then redo the "Kuka valehtelee" task. Sanna turns red too.
- All people, places and the company are fictional. Keep it that way in the post text.
