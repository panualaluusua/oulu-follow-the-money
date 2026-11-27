"""Turn winners parsed from TED notice XML into data/agg/ted_awards_legacy.csv.

The TED search API only returns winner fields for eForms notices. For older
notices the winners are in the notice XML (AWARDED_CONTRACT/CONTRACTOR), which
ted.europa.eu serves to normal browsers but not to CI runners. etl/ted_legacy.js
is run in a browser console on ted.europa.eu; it writes a TSV
(notice, winner, national id) that this script cleans and joins to the notice
metadata. Natural persons and toiminimi winners are dropped here (privacy rule).

    python -m etl.ted_legacy path/to/legacy.tsv
"""
from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

from etl.fetch import clean_ytunnus
from etl.privacy import is_named_org

AGG = Path(__file__).resolve().parents[1] / "data" / "agg"


def main(tsv: str) -> None:
    w = pd.read_csv(tsv, sep="\t", header=None, names=["notice", "winner", "nid"], dtype=str).fillna("")
    w["winner"] = w["winner"].str.replace("&amp;", "&").str.replace(r"\s+", " ", regex=True).str.strip()
    w["ytunnus"] = [clean_ytunnus(x.replace("–", "-").removeprefix("FI") if x.startswith("FI") and "-" in x else x.replace("–", "-")) or ""
                    for x in w["nid"]]
    before = len(w)
    w = w[w["winner"].map(is_named_org)]
    meta = pd.read_csv(AGG / "ted_awards.csv", dtype=str).drop_duplicates("notice")[["buyer", "notice", "date", "title", "cpv"]]
    out = meta.merge(w[["notice", "winner", "ytunnus"]], on="notice", how="inner")
    out = out.drop_duplicates(["notice", "winner"])
    out.to_csv(AGG / "ted_awards_legacy.csv", index=False)
    print(f"{before} parsed winners, {len(w)} organisations kept, {len(out)} rows, {out.notice.nunique()} notices")


if __name__ == "__main__":
    main(sys.argv[1])
