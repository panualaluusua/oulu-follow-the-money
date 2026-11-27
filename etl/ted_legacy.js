// Run in the browser console on https://ted.europa.eu/ (a normal, logged-out tab).
// Paste the notice ids that lack winners (see etl/fetch.py TED_STATS / need.json)
// into NOTICES, run, then copy(window.__tsv) and save as legacy.tsv.
// Then: python -m etl.ted_legacy legacy.tsv
// It fetches one public notice XML at a time, politely (sequential, 300 ms pause).
const NOTICES = [/* "17180-2020", ... */];
window.__out = []; window.__done = 0;
const txt = (el, sel) => (el.querySelector(sel)?.textContent || "").trim();
for (const p of NOTICES) {
  try {
    const xml = await (await fetch(`/en/notice/${p}/xml`)).text();
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    // Legacy TED schema (R2.0.9): AWARD_CONTRACT > AWARDED_CONTRACT > CONTRACTORS > CONTRACTOR > ADDRESS_CONTRACTOR
    for (const c of doc.querySelectorAll("ADDRESS_CONTRACTOR, CONTRACTOR")) {
      const name = txt(c, "OFFICIALNAME");
      if (name) window.__out.push([p, name, txt(c, "NATIONALID")]);
    }
    // eForms: LotTender -> TenderingParty -> Tenderer -> Organization
    const byLocalName = (n) => [...doc.getElementsByTagName("*")].filter(e => e.localName === n);
    const orgs = {};
    for (const o of byLocalName("Organization")) {
      const id = [...o.getElementsByTagName("*")].find(e => e.localName === "ID" && /^ORG-/.test(e.textContent))?.textContent;
      const name = [...o.getElementsByTagName("*")].find(e => e.localName === "Name")?.textContent;
      const cid = [...o.getElementsByTagName("*")].find(e => e.localName === "CompanyID")?.textContent;
      if (id) orgs[id] = [name, cid];
    }
    const parties = {};
    for (const tp of byLocalName("TenderingParty")) {
      const ids = [...tp.getElementsByTagName("*")].filter(e => e.localName === "ID").map(e => e.textContent);
      parties[ids[0]] = ids.filter(i => /^ORG-/.test(i));
    }
    for (const lt of byLocalName("LotTender")) {
      const tpr = [...lt.getElementsByTagName("*")].find(e => e.localName === "TenderingParty");
      const tpid = tpr && [...tpr.getElementsByTagName("*")].find(e => e.localName === "ID")?.textContent;
      for (const org of parties[tpid] || []) if (orgs[org]) window.__out.push([p, ...orgs[org]]);
    }
  } catch (e) { console.warn(p, e); }
  window.__done++;
  await new Promise(r => setTimeout(r, 300));
}
const seen = new Set();
window.__tsv = window.__out.filter(([n, w]) => { const k = n + "|" + (w || "").toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
  .map(r => r.map(x => (x || "").replace(/\s+/g, " ").trim()).join("\t")).join("\n");
console.log(window.__out.length, "winner rows");
