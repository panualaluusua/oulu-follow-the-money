// title_fi: Ohiostojen jälki: Oulun kunnossapidon ja konetyön rahat 2022–2025
// title_en: After the "off-framework purchases" story: Oulu's maintenance and machine-work spend 2022–2025
// lead_fi: Yle ja Kaleva kertoivat 2025, että Oulu osti konetöitä puitesopimusten ohi 2022–24. Tämä kysely jakaa samojen tilien rahat vuosittain kolmeen ryhmään: toimittajat, joilla on Oulun EU-tason hankintapäätös (TED), toimittajat joilla sitä ei aineistosta löydy, ja kootut yksityiset elinkeinonharjoittajat.
// lead_en: Yle and Kaleva reported in 2025 that Oulu bought machine work outside its framework agreements in 2022–24. This splits the same accounts' money each year into suppliers with an Oulu EU-level award (TED), suppliers with none found, and aggregated sole traders.
// caveat_fi: "Ei EU-ilmoitusta" ei tarkoita, ettei hankintaa olisi kilpailutettu: kansalliset kilpailutukset (Hilma), kynnysarvon alittavat hankinnat ja yhteishankintayksiköiden puitteet eivät ole tässä aineistossa. Kyse on kuviosta, ei väitteestä.
// caveat_en: "No EU award" does not mean the purchase was not competed: national tenders (Hilma), purchases below EU thresholds and joint-procurement frameworks are not in this data. This is a pattern, not a claim.
// chart: stacked
MATCH (b:Buyer {name: 'Oulun kaupunki'})<-[:OF]-(u:Unit)-[p:PAID]->(s:Supplier)
WHERE p.account IN ['Rak/alueiden rak/k.pitopalv.', 'Koneiden ja laitteiden vuokrat', 'Kon/kal/laitt. Rak/k.pitopalv.']
OPTIONAL MATCH (s)-[:WON]->(n:Notice)-[:AWARDED_BY]->(b)
WITH p, s, count(n) AS awards
RETURN p.year AS year,
       CASE WHEN s.kind = 'aggregated' THEN 'Yksityiset elinkeinonharjoittajat (koottu)'
            WHEN awards > 0 THEN 'Toimittajalla Oulun EU-hankintapäätös'
            ELSE 'EU-hankintapäätöstä ei löydy' END AS group,
       round(sum(p.eur)) AS eur, count(DISTINCT s) AS suppliers
ORDER BY year, group
