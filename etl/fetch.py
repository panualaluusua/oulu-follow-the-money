"""Download purchase invoices and TED award notices, aggregate, write data/agg.

Run in GitHub Actions (see .github/workflows/fetch-data.yml) or locally:
    pip install -r etl/requirements.txt
    python -m etl.fetch

Outputs (small, committed to the repo so the graph build is reproducible):
    data/agg/invoices.csv.gz  one row per buyer x year x month x cost centre x
                              account x supplier, with summed net amount
    data/agg/ted_awards.csv   award notices with winner Y-tunnus
    data/agg/schema_report.md column names seen in every source file
"""
from __future__ import annotations

import io
import json
import re
import sys
import time
from pathlib import Path

import pandas as pd
import requests

from etl.sources import (CKAN, INVOICE_DATASETS, TED_BUYERS, TED_SEARCH,
                         TUTKIHANKINTOJA_BUYER, TUTKIHANKINTOJA_DATASET, YEARS)

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
AGG = ROOT / "data" / "agg"
UA: dict[str, str] = {}  # default client UA; the portal WAF rejects some custom UA strings
ANON = "Yksityinen elinkeinonharjoittaja"

report: list[str] = ["# Source schema report\n"]


def get(url: str, **kw) -> requests.Response:
    for attempt in range(4):
        try:
            r = requests.get(url, headers=UA, timeout=300, **kw)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001
            print(f"  retry {attempt + 1} {url}: {e}", file=sys.stderr)
            time.sleep(2 ** attempt)
    raise RuntimeError(f"failed: {url}")


def resources(dataset: str) -> list[dict]:
    pkg = get(f"{CKAN}/package_show", params={"id": dataset}).json()["result"]
    out = []
    for r in pkg["resources"]:
        name = r.get("name")
        if isinstance(name, dict):
            name = name.get("fi") or next(iter(name.values()), "")
        out.append({"name": name or "", "url": r["url"], "format": (r.get("format") or "").lower()})
    return out


def year_of(name: str) -> int | None:
    m = re.findall(r"(20\d\d)", name)
    return int(m[-1]) if m and len(set(m)) == 1 else None


def read_table(content: bytes, fmt: str, url: str) -> pd.DataFrame:
    if fmt in ("xlsx", "xls") or url.lower().endswith((".xlsx", ".xls")):
        return pd.read_excel(io.BytesIO(content), dtype=str)
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        for sep in (";", ",", "\t"):
            try:
                df = pd.read_csv(io.BytesIO(content), sep=sep, dtype=str, encoding=enc)
                if df.shape[1] > 5:
                    return df
            except Exception:  # noqa: BLE001
                pass
    raise ValueError(f"cannot parse {url}")


# Map each source's column names to a common schema by keyword.
COLS = {
    "supplier": ["toimittaja", "toimittajan nimi", "toimittaja_nimi", "supplier"],
    "ytunnus": ["y-tunnus toimittaja", "toimittaja_y_tunnus", "toimittajan y-tunnus", "y-tunnus_toimittaja", "toimittaja y-tunnus", "y-tunnus"],
    "amount": ["veroton rivin osuus", "tiliointisumma", "veroton hinta", "veroton summa", "summa (veroton)", "veroton"],
    "date": ["tositepäivä", "tositepvm", "laskun päivämäärä", "päivämäärä", "maksupäivä"],
    "account_no": ["tili nro", "tili", "tilinumero", "kirjanpidon tili"],
    "account": ["tilin nimi", "tili nimi", "tilin selite", "tuote_palveluryhma"],
    "cost_centre": ["kustannuspaikan nimi", "kustannuspaikka", "hankintayksikko"],
    "unit": ["kunta", "nimi", "organisaatio", "yksikkö"],
}


def normalise(df: pd.DataFrame, buyer: str) -> pd.DataFrame:
    lower = {c: c.strip().lower() for c in df.columns}
    pick: dict[str, str] = {}
    # Two "Y-tunnus" columns in Oulu's data: buyer's and supplier's (upper-case).
    if "Y-TUNNUS" in df.columns:
        pick["ytunnus"] = "Y-TUNNUS"
    for key, names in COLS.items():
        if key in pick:
            continue
        for n in names:
            hit = [c for c, l in lower.items() if l == n]
            if hit:
                pick[key] = hit[0]
                break
    out = pd.DataFrame({k: df[v] for k, v in pick.items()})
    out["buyer"] = buyer
    for k in COLS:
        if k not in out:
            out[k] = None
    amt = out["amount"].astype(str).str.replace(" ", "").str.replace(" ", "").str.replace(",", ".")
    out["amount"] = pd.to_numeric(amt, errors="coerce").fillna(0.0)
    out["month"] = out["date"].map(parse_month)
    out["supplier"] = out["supplier"].fillna(ANON).str.strip()
    out["ytunnus"] = out["ytunnus"].map(clean_ytunnus)
    return out


def parse_month(v) -> str | None:
    s = str(v).strip()
    if re.fullmatch(r"\d{6}(\.0)?", s):  # YYMMDD as in Oulu 2022
        return f"20{s[:2]}-{s[2:4]}"
    m = re.match(r"(\d{4})-(\d{2})", s)
    if m:
        return f"{m[1]}-{m[2]}"
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s)
    if m:
        return f"{m[3]}-{int(m[2]):02d}"
    return None


def clean_ytunnus(v) -> str | None:
    s = str(v or "").strip().upper()
    if s.startswith("FI") and re.fullmatch(r"FI\d{8}", s):
        s = f"{s[2:9]}-{s[9]}"
    m = re.fullmatch(r"(\d{7})-?(\d)", s)
    return f"{m[1]}-{m[2]}" if m else None


def aggregate(df: pd.DataFrame) -> pd.DataFrame:
    keys = ["buyer", "month", "unit", "cost_centre", "account_no", "account", "supplier", "ytunnus"]
    df = df.copy()
    for k in keys:
        df[k] = df[k].fillna("")
    g = df.groupby(keys, dropna=False)["amount"].agg(["sum", "count"]).reset_index()
    return g.rename(columns={"sum": "eur", "count": "rows"})


def fetch_invoices() -> pd.DataFrame:
    parts = []
    for buyer, datasets in INVOICE_DATASETS.items():
        for ds in datasets:
            for res in resources(ds):
                y = year_of(res["name"]) or year_of(ds)
                if y not in YEARS:
                    continue
                print(f"{buyer} {y}: {res['url']}")
                content = get(res["url"]).content
                df = read_table(content, res["format"], res["url"])
                report.append(f"## {buyer} {y}\n\n{res['url']}\n\nrows {len(df)}; columns: "
                              + ", ".join(f"`{c}`" for c in df.columns) + "\n")
                n = normalise(df, buyer)
                n = n[n["month"].fillna("").str.startswith(str(y))] if n["month"].notna().any() else n
                parts.append(aggregate(n))
    return pd.concat(parts, ignore_index=True)


def fetch_pohde() -> pd.DataFrame:
    parts = []
    for res in resources(TUTKIHANKINTOJA_DATASET):
        y = year_of(res["name"])
        if y not in YEARS or y < 2023:  # Pohde data starts in 2023
            continue
        print(f"Tutkihankintoja {y}: {res['url']}")
        path = RAW / f"tutkihankintoja_{y}.csv"
        with get(res["url"], stream=True) as r, open(path, "wb") as fh:
            for block in r.iter_content(1 << 20):
                fh.write(block)
        with open(path, encoding="utf-8-sig", errors="replace") as fh:
            head = fh.readline()
        sep = "\t" if head.count("\t") > head.count(";") and head.count("\t") > head.count(",") else (";" if head.count(";") > head.count(",") else ",")
        with open(path, encoding="utf-8-sig", errors="replace") as fh:
            chunks = pd.read_csv(fh, sep=sep, dtype=str, chunksize=200_000, on_bad_lines="skip")
            first = True
            for ch in chunks:
                if first:
                    report.append(f"## Tutkihankintoja {y}\n\n{res['url']}\n\ncolumns: "
                                  + ", ".join(f"`{c}`" for c in ch.columns) + "\n")
                    first = False
                # Keep rows where the wellbeing county is the buyer (not the supplier).
                mask = ch["ylaorganisaatio"].fillna("").str.strip().eq(TUTKIHANKINTOJA_BUYER)
                if mask.any():
                    parts.append(ch[mask])
    if not parts:
        return pd.DataFrame()
    df = pd.concat(parts, ignore_index=True)
    df.head(500).to_csv(AGG / "pohde_raw_sample.csv", index=False)
    return aggregate(normalise(df, TUTKIHANKINTOJA_BUYER))


def fetch_ted() -> pd.DataFrame:
    rows = []
    for buyer in TED_BUYERS:
        page = 1
        while True:
            body = {"query": f'buyer-name="{buyer}" AND notice-type IN (can-standard can-social can-modif) AND publication-date>=20200101',
                    "fields": ["publication-number", "notice-title", "publication-date", "notice-type",
                               "classification-cpv", "winner-name", "winner-identifier"],
                    "limit": 100, "page": page}
            r = requests.post(TED_SEARCH, json=body, headers=UA, timeout=120)
            r.raise_for_status()
            notices = r.json().get("notices", [])
            for n in notices:
                pub = n["publication-number"]
                title = n.get("notice-title") or {}
                title = title.get("fin") or next(iter(title.values()), "") if isinstance(title, dict) else str(title)
                names = n.get("winner-name") or {}
                names = (names.get("fin") or next(iter(names.values()), [])) if isinstance(names, dict) else []
                ids = n.get("winner-identifier") or []
                winners = list(zip(names, ids + [None] * (len(names) - len(ids)))) if names else parse_winners(pub)
                for name, yt in winners or [("", None)]:
                    rows.append({"buyer": buyer, "notice": pub, "date": (n.get("publication-date") or "")[:10],
                                 "title": title, "cpv": " ".join(sorted(set(n.get("classification-cpv") or []))),
                                 "winner": name, "ytunnus": clean_ytunnus(yt)})
            if len(notices) < 100:
                break
            page += 1
    return pd.DataFrame(rows)


TED_STATS = {"xml_ok": 0, "xml_failed": 0}


def parse_winners(pub: str) -> list[tuple[str, str | None]]:
    """Winners from the notice XML: pre-eForms CONTRACTOR blocks or eForms organisations."""
    try:
        xml = get(f"https://ted.europa.eu/en/notice/{pub}/xml").text
    except RuntimeError:
        TED_STATS["xml_failed"] += 1
        return []
    TED_STATS["xml_ok"] += 1
    out = [(m[1].strip(), (m[2] or "").strip() or None) for m in re.finditer(
        r"<CONTRACTOR>.*?<OFFICIALNAME>([^<]+)</OFFICIALNAME>(?:.*?<NATIONALID>([^<]+)</NATIONALID>)?.*?</CONTRACTOR>",
        xml, re.S)]
    if out:
        return out
    # eForms: organisations referenced as tendering parties / winners.
    orgs = {}
    for m in re.finditer(r"<efac:Organization>(.*?)</efac:Organization>", xml, re.S):
        block = m[1]
        oid = re.search(r"<cbc:ID[^>]*schemeName=\"organization\"[^>]*>([^<]+)", block)
        name = re.search(r"<cac:PartyName>\s*<cbc:Name[^>]*>([^<]+)", block)
        cid = re.search(r"<cbc:CompanyID[^>]*>([^<]+)", block)
        if oid and name:
            orgs[oid[1]] = (name[1].strip(), cid[1].strip() if cid else None)
    tenderers = set(re.findall(r"<efac:Tenderer>\s*<cbc:ID[^>]*>([^<]+)", xml))
    return [orgs[t] for t in tenderers if t in orgs]


def main(parts: list[str]) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    AGG.mkdir(parents=True, exist_ok=True)
    parts = parts or ["invoices", "pohde", "ted"]
    if "invoices" in parts:
        fetch_invoices().to_csv(AGG / "invoices.csv.gz", index=False, compression="gzip")
    if "pohde" in parts:
        try:
            fetch_pohde().to_csv(AGG / "invoices_pohde.csv.gz", index=False, compression="gzip")
        except Exception as e:  # noqa: BLE001
            import traceback
            report.append(f"## Tutkihankintoja FAILED\n\n```\n{traceback.format_exc()}\n```\n")
    if "ted" in parts:
        try:
            fetch_ted().to_csv(AGG / "ted_awards.csv", index=False)
            report.append(f"## TED\n\n{TED_STATS}\n")
        except Exception as e:  # noqa: BLE001
            report.append(f"## TED FAILED\n\n{e}\n")
    frames = [pd.read_csv(f, dtype={"month": str}) for f in AGG.glob("invoices*.csv.gz")]
    if frames:
        inv = pd.concat(frames)
        summary = inv.groupby(["buyer", inv["month"].str[:4]])["eur"].agg(["sum", "count"])
        report.append("## Aggregated totals\n\n" + summary.to_markdown() + "\n")
    (AGG / f"schema_report_{'_'.join(parts)}.md").write_text("\n".join(report), encoding="utf-8")
    print("\n".join(report))


if __name__ == "__main__":
    main(sys.argv[1:])
