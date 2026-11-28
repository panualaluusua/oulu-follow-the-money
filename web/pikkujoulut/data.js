// Fiktio Oy:n pikkujoulut, perjantai 27.11.2026. Kaikki henkilöt, paikat ja
// tapahtumat ovat keksittyjä. Data on Cypher-skripti, jonka selaimen Relate
// (WASM, :memory:) ajaa lause kerrallaan. Mitään ei haeta verkosta.

export const STEPS = [
  { label: "Henkilöt", cypher: `UNWIND $rows AS r
CREATE (:Person {name: r.name, role: r.role, icon: r.icon})`, params: { rows: [
    { name: "Tuula", role: "toimitusjohtaja", icon: "👩‍💼" }, { name: "Make", role: "myyntijohtaja", icon: "🕺" },
    { name: "Riikka", role: "talouspäällikkö", icon: "📊" }, { name: "Jere", role: "harjoittelija", icon: "🧑‍🎓" },
    { name: "Sanna", role: "HR", icon: "🙋‍♀️" }, { name: "Pekka", role: "IT-tuki", icon: "🛠️" },
    { name: "Lotta", role: "markkinointi", icon: "📣" }, { name: "Onni", role: "koodari", icon: "👨‍💻" },
  ] } },

  { label: "Paikat", cypher: `UNWIND $rows AS r
CREATE (:Place {name: r.name, kind: r.kind, icon: r.icon})`, params: { rows: [
    { name: "Ravintola Poro & Pippuri", kind: "juhla", icon: "🍽️" }, { name: "Poro & Pippurin narikka", kind: "juhla", icon: "🧥" },
    { name: "Karaokebaari Laulava Lohi", kind: "jatkot", icon: "🎤" }, { name: "Lohen mikkiteline", kind: "jatkot", icon: "🎙️" },
    { name: "Lohen löytötavaralaatikko", kind: "jatkot", icon: "📦" }, { name: "Nakkikioski Yön Kuningas", kind: "jatkot", icon: "🌭" },
  ] } },

  { label: "Esineet", cypher: `UNWIND $rows AS r
CREATE (:Item {name: r.name, owner: r.owner, icon: r.icon})`, params: { rows: [
    { name: "TJ:n punainen villahuivi", owner: "Tuula", icon: "🧣" },
    { name: "Maken musta toppatakki", owner: "Make", icon: "🧥" },
  ] } },

  { label: "Todisteet: kuitit, kuvat, havainnot", cypher: `UNWIND $rows AS r
MATCH (pl:Place {name: r.at})
CREATE (e:Evidence {id: r.id, kind: r.kind, t: datetime(r.t), text: r.text})-[:AT]->(pl)
WITH e, r
UNWIND r.shows AS who
MATCH (p:Person {name: who})
CREATE (e)-[:SHOWS]->(p)`, params: { rows: [
    { id: "E1", kind: "narikkalappu", t: "2026-11-27T18:05", at: "Poro & Pippurin narikka", shows: ["Tuula"], text: "Narikkalappu #47: takki ja punainen huivi." },
    { id: "E2", kind: "havainto", t: "2026-11-27T21:40", at: "Poro & Pippurin narikka", shows: ["Make"], text: "Narikkatyöntekijä: pitkä mies sanoi 'TJ käski hakea' ja vei lapulla #47 punaisen huivin." },
    { id: "E3", kind: "kuva", t: "2026-11-27T23:10", at: "Karaokebaari Laulava Lohi", shows: ["Make", "Jere", "Lotta"], text: "Make pukee punaisen huivin Jeren kaulaan: 'harjoittelijan kunniamerkki'." },
    { id: "E4", kind: "kuitti", t: "2026-11-28T00:20", at: "Karaokebaari Laulava Lohi", shows: ["Make"], text: "14 x fisu-shot, maksettu Maken yrityskortilla." },
    { id: "E5", kind: "video", t: "2026-11-28T00:45", at: "Lohen mikkiteline", shows: ["Jere", "Riikka"], text: "Jere sitoo huivin mikkitelineeseen power-balladin kertosäkeessä. Riikka laulaa taustoja." },
    { id: "E6", kind: "kuva", t: "2026-11-28T01:30", at: "Karaokebaari Laulava Lohi", shows: ["Riikka", "Pekka"], text: "Riikka ja Pekka kilistävät fisu-shotteja, kello näkyy taustalla." },
    { id: "E7", kind: "taksikuitti", t: "2026-11-28T02:14", at: "Karaokebaari Laulava Lohi", shows: ["Riikka"], text: "Taksi Laulavalta Lohelta kotiin, kuitti Riikan kuluraportissa." },
    { id: "E8", kind: "kuitti", t: "2026-11-28T02:35", at: "Nakkikioski Yön Kuningas", shows: ["Onni", "Make"], text: "2 x Kuninkaan erikoinen. Onnilla on päällä musta toppatakki." },
    { id: "E9", kind: "viesti", t: "2026-11-29T11:02", at: "Lohen löytötavaralaatikko", shows: [], text: "Laulava Lohi Instagramissa: 'Mikkitelineestä löytyi punainen villahuivi. Omistaja saa hakea!'" },
    { id: "E10", kind: "taksikuitti", t: "2026-11-27T23:05", at: "Ravintola Poro & Pippuri", shows: ["Sanna"], text: "Taksi Poro & Pippurilta kotiin klo 23.05." },
    { id: "E11", kind: "kuva", t: "2026-11-27T22:30", at: "Ravintola Poro & Pippuri", shows: ["Tuula", "Sanna", "Onni"], text: "Jälkiruoka. Tuulalla ei ole enää huivia." },
  ] } },

  { label: "Esineiden kulku (kuka antoi kenelle)", cypher: `UNWIND $rows AS r
MATCH (a {name: r.from}), (b {name: r.to}), (e:Evidence {id: r.ev})
CREATE (a)-[:HANDED {item: r.item, t: e.t, ev: r.ev}]->(b)`, params: { rows: [
    { from: "Tuula", to: "Poro & Pippurin narikka", item: "huivi", ev: "E1" },
    { from: "Poro & Pippurin narikka", to: "Make", item: "huivi", ev: "E2" },
    { from: "Make", to: "Jere", item: "huivi", ev: "E3" },
    { from: "Jere", to: "Lohen mikkiteline", item: "huivi", ev: "E5" },
    { from: "Lohen mikkiteline", to: "Lohen löytötavaralaatikko", item: "huivi", ev: "E9" },
    { from: "Make", to: "Onni", item: "takki", ev: "E8" },
  ] } },

  { label: "Kenen esine, mitä todisteissa näkyy", cypher: `MATCH (i:Item), (o:Person {name: i.owner})
CREATE (i)-[:OWNED_BY]->(o)
WITH i
MATCH (e:Evidence) WHERE (i.owner = 'Tuula' AND e.id IN ['E1', 'E2', 'E3', 'E5', 'E9'])
   OR (i.owner = 'Make' AND e.id IN ['E4', 'E8'])
CREATE (e)-[:MENTIONS]->(i)`, params: null },

  { label: "Viestit ja kuka sai idean keneltä", cypher: `UNWIND $rows AS r
MATCH (p:Person {name: r.by})
CREATE (m:Message {id: r.id, channel: r.ch, t: datetime(r.t), text: r.text})-[:SENT_BY]->(p)`, params: { rows: [
    { id: "M1", by: "Tuula", ch: "sähköposti", t: "2026-11-13T09:12", text: "Pikkujoulubudjetissa on rivi 'vapaamuotoista ohjelmaa'. Toivon, että tänä vuonna joku vihdoin laulaa." },
    { id: "M2", by: "Pekka", ch: "Slack #yleinen", t: "2026-11-20T14:03", text: "Varasin varmuuden vuoksi Laulavasta Lohesta karaokehuoneen klo 23–03 😇" },
    { id: "M3", by: "Jere", ch: "WhatsApp", t: "2026-11-27T22:31", text: "kuka lähtee karaokeen??" },
    { id: "M4", by: "Lotta", ch: "WhatsApp", t: "2026-11-27T22:40", text: "JATKOT LOHESSA 🐟🎤" },
    { id: "M5", by: "Make", ch: "WhatsApp", t: "2026-11-27T22:41", text: "Mä tarjoan ekat fisut" },
    { id: "S1", by: "Tuula", ch: "WhatsApp", t: "2026-11-29T09:14", text: "Onko kukaan nähnyt mun punaista huivia? 🧣" },
    { id: "S2", by: "Make", ch: "WhatsApp", t: "2026-11-29T09:20", text: "En ollut edes jatkoilla, lähdin heti ruoan jälkeen." },
    { id: "S3", by: "Riikka", ch: "WhatsApp", t: "2026-11-29T09:22", text: "Sama, mä olin kotona jo yhdeltätoista." },
    { id: "S4", by: "Sanna", ch: "WhatsApp", t: "2026-11-29T09:25", text: "Mä lähdin kotiin yhdeltätoista 🙋‍♀️" },
    { id: "S5", by: "Onni", ch: "WhatsApp", t: "2026-11-29T09:31", text: "Kenen takki tää on? Taskussa on 14 fisun kuitti." },
    { id: "S6", by: "Lotta", ch: "WhatsApp", t: "2026-11-29T09:40", text: "Kenen idea ne jatkot edes oli 😅 Jeren?" },
    { id: "S7", by: "Jere", ch: "WhatsApp", t: "2026-11-29T09:42", text: "Ei mun! Pekka oli varannut jo huoneen." },
  ] } },

  { label: "Viestiketjut", cypher: `UNWIND $rows AS r
MATCH (a:Message {id: r.a}), (b:Message {id: r.b})
CALL (a, b, r) { WITH a, b, r WHERE r.type = 'REPLY_TO' CREATE (a)-[:REPLY_TO]->(b) }
CALL (a, b, r) { WITH a, b, r WHERE r.type = 'INSPIRED_BY' CREATE (a)-[:INSPIRED_BY]->(b) }`, params: { rows: [
    { a: "M2", b: "M1", type: "INSPIRED_BY" }, { a: "M3", b: "M2", type: "INSPIRED_BY" },
    { a: "M4", b: "M3", type: "REPLY_TO" }, { a: "M5", b: "M4", type: "REPLY_TO" },
    { a: "S6", b: "M4", type: "REPLY_TO" }, { a: "S7", b: "S6", type: "REPLY_TO" },
  ] } },

  { label: "Väitteet kotiinlähdöstä", cypher: `UNWIND $rows AS r
MATCH (p:Person {name: r.by}), (m:Message {id: r.msg})
CREATE (p)-[:CLAIMS]->(c:Claim {topic: 'kotiinlähtö', left_at: datetime(r.left), text: m.text})-[:IN]->(m)`, params: { rows: [
    { by: "Make", msg: "S2", left: "2026-11-27T21:30" },
    { by: "Riikka", msg: "S3", left: "2026-11-27T23:00" },
    { by: "Sanna", msg: "S4", left: "2026-11-27T23:00" },
  ] } },
];

// Sunnuntaiaamun WhatsApp-viestit sivun alkuun (samat kuin graafin S-viestit).
export const SUNDAY = [
  ["Tuula", "09.14", "Onko kukaan nähnyt mun punaista huivia? 🧣"],
  ["Make", "09.20", "En ollut edes jatkoilla, lähdin heti ruoan jälkeen."],
  ["Riikka", "09.22", "Sama, mä olin kotona jo yhdeltätoista."],
  ["Onni", "09.31", "Kenen takki tää on? Taskussa on 14 fisun kuitti."],
  ["Lotta", "09.40", "Kenen idea ne jatkot edes oli 😅 Jeren?"],
  ["Jere", "09.42", "Ei mun! Pekka oli varannut jo huoneen."],
];

export const QUESTIONS = [
  { id: "q1", label: "🧣 Missä on TJ:n huivi?", cypher: `MATCH p = (tj:Person {name: 'Tuula'})-[hs:HANDED*1..8]->(nyt)
WHERE all(h IN hs WHERE h.item = 'huivi')
  AND all(i IN range(0, size(hs) - 2) WHERE hs[i].t < hs[i + 1].t)
  AND NOT (nyt)-[:HANDED {item: 'huivi'}]->()
MATCH (e:Evidence)-[:MENTIONS]->(huivi:Item) WHERE e.id IN [h IN hs | h.ev]
RETURN nyt.name AS huivi_nyt, length(p) AS hyppyjä,
       [h IN hs | substring(toString(h.t), 11, 5) + ' ' + h.ev] AS todisteet,
       p, collect(e) AS todistesolmut, huivi`,
    answer: (rows) => rows.length ? `Huivi on nyt paikassa <b>${rows[0].huivi_nyt}</b>, ${rows[0]["hyppyjä"]} hypyn päässä Tuulasta. Jokainen hyppy on todiste: ${rows[0].todisteet.join(" → ")}.` : "Polkua ei löytynyt." },
  { id: "q2", label: "🕚 Kuka valehtelee kotiinlähdöstä?", cypher: `MATCH (p:Person)-[:CLAIMS]->(c:Claim {topic: 'kotiinlähtö'})
OPTIONAL MATCH (e:Evidence)-[:SHOWS]->(p)
WHERE e.t > c.left_at + duration('PT30M')
WITH p, c, e ORDER BY e.t
WITH p, c, collect(e) AS ristiriidat
RETURN p.name AS kuka, substring(toString(c.left_at), 11, 5) AS väittää_lähteneensä,
       size(ristiriidat) = 0 AS pitää_paikkansa,
       [e IN ristiriidat | substring(toString(e.t), 11, 5) + ' ' + e.kind] AS mutta_todisteet,
       p, c, ristiriidat
ORDER BY pitää_paikkansa, kuka`,
    answer: (rows) => {
      const liars = rows.filter((r) => !r["pitää_paikkansa"]), ok = rows.filter((r) => r["pitää_paikkansa"]);
      return `${liars.map((r) => `<b>${r.kuka}</b> sanoo lähteneensä ${r["väittää_lähteneensä"]}, mutta näkyy todisteissa vielä ${r.mutta_todisteet.join(", ")}`).join(". ")}. ` +
        (ok.length ? `${ok.map((r) => r.kuka).join(" ja ")} puhuu totta: ei yhtään havaintoa yli puoli tuntia väitetyn lähdön jälkeen.` : "");
    } },
  { id: "q3", label: "🎤 Kenen idea jatkot oikeasti oli?", cypher: `MATCH (jatkot:Message {id: 'M4'})
MATCH p = (jatkot)-[:REPLY_TO|INSPIRED_BY*1..10]->(juuri:Message)
WHERE NOT (juuri)-[:REPLY_TO|INSPIRED_BY]->()
MATCH (juuri)-[:SENT_BY]->(kuka:Person)
RETURN kuka.name AS juurisyy, kuka.role AS rooli, juuri.channel AS kanava,
       substring(toString(juuri.t), 0, 10) AS pvm, juuri.text AS viesti,
       length(p) AS hyppyjä, p, kuka,
       [m IN nodes(p) | [(m)-[:SENT_BY]->(x) | x][0]] AS lähettäjät`,
    answer: (rows) => rows.length ? `Lotta huusi "JATKOT LOHESSA", mutta viestiketju johtaa ${rows[0]["hyppyjä"]} hypyn päähän: <b>${rows[0].juurisyy}, ${rows[0].rooli}</b> (${rows[0].kanava}, ${rows[0].pvm.split("-").reverse().map(Number).join(".")}): "${rows[0].viesti}" TJ hukkasi huivinsa omilla jatkoillaan.` : "Juurta ei löytynyt." },
];
