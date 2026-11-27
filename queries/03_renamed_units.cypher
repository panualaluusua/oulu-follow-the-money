// title_fi: Nimet vaihtuvat, toiminta jatkuu: yksiköiden nimimuutokset vektorihaulla
// title_en: Names change, the work goes on: unit renames found with vector search
// lead_fi: Jokainen yksikkö upotettiin vektoriksi (merkkikolmikot). Saman ostajan yksiköt, joiden nimet ovat lähellä toisiaan ja joiden toimintavuodet eivät mene päällekkäin, yhdistettiin SIMILAR-suhteella. Näin vuosien välinen vertailu ei katkea nimenmuutokseen.
// lead_en: Every unit name is embedded (character trigrams). Units of the same buyer with close names and non-overlapping active years are linked with SIMILAR, so year-on-year comparison survives renames.
// caveat_fi: Ehdokkaita, ei varmoja vastineita: osa pareista on vain samannimisiä eri kohteita.
// caveat_en: Candidates, not confirmed matches: some pairs are just similarly named different sites.
// chart: table
MATCH (a:Unit)-[r:SIMILAR]->(b:Unit)
WHERE a.eur > 100000 AND b.eur > 100000 AND r.score >= 0.75
RETURN a.buyer AS buyer, a.name AS before, a.lastYear AS until, b.name AS after, b.firstYear AS from, r.score AS score,
       round(a.eur) AS eur_before, round(b.eur) AS eur_after
ORDER BY eur_before + eur_after DESC
LIMIT 20
