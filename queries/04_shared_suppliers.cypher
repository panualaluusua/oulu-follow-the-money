// title_fi: Samat toimittajat, monta ostajaa: vertailukohta Oululle, Limingalle, Iille ja Pohteelle
// title_en: Same suppliers, many buyers: a benchmark across Oulu, Liminka, Ii and the wellbeing services county
// lead_fi: Toimittajat, joille vähintään kolme neljästä ostajasta maksaa. Jos yksi ostaja on kilpailuttanut toimittajan EU-tasolla, muut näkevät mistä hinnat ja ehdot voi kysyä.
// lead_en: Suppliers paid by at least three of the four buyers. Where one buyer has an EU-level award with the supplier, the others know whom to ask about prices and terms.
// caveat_fi: Summat sisältävät kaikki tilit (myös esim. rahoitus- ja palkkahallintopalvelut).
// caveat_en: Totals include all accounts (also e.g. financing and payroll-administration services).
// chart: table
MATCH (b:Buyer)<-[:OF]-(u:Unit)-[p:PAID]->(s:Supplier {kind: 'organisation'})
WITH s, collect(DISTINCT b.name) AS buyers, sum(p.eur) AS eur
WHERE size(buyers) >= 3
OPTIONAL MATCH (s)-[:WON]->(:Notice)-[:AWARDED_BY]->(ab:Buyer)
RETURN s.name AS supplier, size(buyers) AS buyers_paying, collect(DISTINCT ab.name) AS eu_awards_from, round(eur) AS eur
ORDER BY eur DESC
LIMIT 25
