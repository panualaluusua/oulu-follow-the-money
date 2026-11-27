// title_fi: Minne "Maanrakennus" katosi? Graafi seuraa rahaa, kun nimi vaihtuu
// title_en: Where did the "Maanrakennus" unit go? The graph follows the money when names change
// lead_fi: Ohiostojutuissa keskeinen kustannuspaikka "Maanrakennus" puuttuu vuoden 2025 datasta. Nimihaku ei löydä seuraajaa, mutta graafi löytää: sen 2022–24 toimittajat laskuttavat 2025 näitä yksiköitä.
// lead_en: The cost centre at the centre of the story, "Maanrakennus", is gone from the 2025 data. Name search can't find a successor, but the graph can: these are the units its 2022–24 suppliers bill in 2025.
// caveat_fi: Toimittajat palvelevat useita yksiköitä, joten tämä näyttää todennäköiset jatkajat, ei virallista organisaatiomuutosta.
// caveat_en: Suppliers serve several units, so this shows likely successors, not an official reorganisation.
// chart: bar
MATCH (old:Unit {id: 'Oulun kaupunki|Maanrakennus'})-[p:PAID]->(s:Supplier {kind: 'organisation'})
WITH s, sum(p.eur) AS before
WHERE before > 50000
MATCH (s)<-[q:PAID {year: 2025}]-(nu:Unit {buyer: 'Oulun kaupunki'})
RETURN nu.name AS unit_2025, count(DISTINCT s) AS shared_suppliers, round(sum(q.eur)) AS eur_2025
ORDER BY eur_2025 DESC
LIMIT 12
