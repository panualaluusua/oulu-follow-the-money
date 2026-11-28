# Pikkujoulu-Rashomon: 60 s video script

Page: https://panualaluusua.fi/oulu-follow-the-money/pikkujoulut/

Record in Chrome at 1440×900 (or 1280×800), page zoom 100 %, with DevTools docked at the bottom
and the **Network** tab open with "Disable cache" off. Load the page once beforehand so the WASM
is cached, then reload right before recording so the engine panel starts clean.
The page works in Finnish; add English subtitles for an international LinkedIn audience.

| Time | On screen | Voice-over / caption |
|---|---|---|
| 0–5 s | Hero: "Mitä hittoa pikkujouluissa tapahtui?" and the Sunday WhatsApp messages. Engine panel on the right shows the green dot, "Relate 1.4.0 · WebAssembly · :memory:", 0 nodes. | "Sunday morning. Eight colleagues, three versions of Friday night, one missing scarf." |
| 5–20 s | Click **🎄 Lataa Fiktio Oy:n pikkujoulut**. The graph grows step by step while the engine log prints each `CREATE` with rows, ms and "+N solmua luotu". Pan down to DevTools Network: nothing new appears. Zoom on the meter "0 verkkopyyntöä latauksen jälkeen". | "Every receipt, photo and message goes into a real graph database, Relate, compiled to WebAssembly and running in this tab. Zero requests. Nothing leaves the laptop." |
| 20–30 s | Click **🧣 Missä on TJ:n huivi?** The 5-hop path lights up gold, the scarf and the lost-and-found box red. Point at the Cypher in the engine panel and the "1 riviä · 12 ms" line. | "Where is the CEO's scarf? A five-hop path, each hop backed by evidence, in a dozen milliseconds." |
| 30–38 s | Click **🕚 Kuka valehtelee kotiinlähdöstä?** Make and Riikka turn red, Sanna green. | "Who lied about going home? The timestamps disagree with two of the stories." |
| 38–45 s | Click **🎤 Kenen idea jatkot oikeasti oli?** The message chain lights up back to Tuula's e-mail. Optionally click **Näytä suoritussuunnitelma (PROFILE)** for one second. | "And whose idea was the after-party? Follow the replies back to the root cause: the CEO's own e-mail." |
| 45–60 s | Click **🔥 Tuhoa todisteet (Wipe RAM)**. The graph turns red and vanishes, the log shows `MATCH (n) DETACH DELETE n`, the count check returns 0, then `db.free()` and the "null pointer passed to rust" error. Full-screen card: "What happens in WASM, stays in RAM." | "Destroy the evidence. What happens in WASM, stays in RAM." |

## LinkedIn post ending (suggested)

> A silly office-party demo, but technically it is exactly the architecture for internal audit,
> finding contradictions between contracts, or handling public-sector data when not a single byte
> may go to the cloud: a graph database in the browser tab, multi-hop queries, and nothing to wipe on a server.

## Shot checklist

- The answer box and the engine log show the same numbers; keep both in frame for at least one question.
- If you want a "user can add a clue" beat: open **Kirjoita oma Cypher-kysely**, click
  **➕ Uusi vihje: Sanna nakkikioskilla 01.10**, then re-run "Kuka valehtelee". Sanna turns red too.
  It adds about 8 s; drop the PROFILE beat to make room.
- All people, places and the company are fictional. Keep it that way in the post text.
