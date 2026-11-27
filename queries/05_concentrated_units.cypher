// title_fi: Yksi toimittaja, koko potti: yksiköt joissa yksi toimittaja saa yli 80 %
// title_en: One supplier, whole pot: units where one supplier gets over 80 %
// lead_fi: Yksiköt, joiden ostoista 2022–2025 (yli 0,5 M€) yksi organisaatio saa yli 80 %. Usein syy on luonteva (lisenssi, pitkä palvelusopimus), mutta nämä ovat paikkoja, joissa kilpailutuksen ajankohta kannattaa tietää.
// lead_en: Units where one organisation receives over 80 % of 2022–2025 purchases (over €0.5M). Often there is a natural reason (licence, long service contract), but these are the places where it pays to know when the next tender is due.
// caveat_fi: Lainanlyhennykset ja rahoituserät on suljettu pois. Moni näistä on kunnan omistama sidosyksikkö (esim. ICT- tai palkkahallintoyhtiö), jolta saa ostaa ilman kilpailutusta, tai toimittaja yhteishankintayksikön (Hansel, KL-Kuntahankinnat) puitesopimuksesta. Siksi EU-ilmoitusten määrää ei tässä näytetä.
// caveat_en: Loan repayments and financing items are excluded. Many of these suppliers are municipality-owned in-house companies, which may be used without tendering, or suppliers on joint-procurement frameworks (Hansel, KL-Kuntahankinnat). That is why EU notice counts are not shown here.
// chart: table
MATCH (u:Unit)-[p:PAID]->(s:Supplier)
WHERE NOT u.name =~ '(?i).*(laina|lyhennys|korko|rahoitus).*'
WITH u, s, sum(p.eur) AS eur
WITH u, sum(eur) AS total, max(eur) AS top_eur, collect({name: s.name, kind: s.kind, eur: eur}) AS xs
WHERE total > 500000 AND 1.0 * top_eur / total > 0.8
UNWIND xs AS x
WITH u, total, x
WHERE x.eur = top_eur AND x.kind = 'organisation'
RETURN u.buyer AS buyer, u.name AS unit, x.name AS top_supplier, round(100.0 * x.eur / total) AS share_pct,
       round(total) AS eur
ORDER BY eur DESC
LIMIT 25
