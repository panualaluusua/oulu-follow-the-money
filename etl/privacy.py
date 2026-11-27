"""Privacy rule shared by the ETL: only organisations are shown by name.

A supplier is shown by name only if its name carries a company or public-body
marker (Oy, Ky, Ay, Ab, kunta, yhdistys, ...). Toiminimi (Tmi) names and
anything that looks like a person's name are folded into one aggregated node
per buyer. This is deliberately conservative: a few small firms without a
marker in their name are hidden too.
"""
from __future__ import annotations

import re

ORG_MARKERS = re.compile(
    r"\b(oy|oyj|ab|abp|ky|ay|ry|rf|osk|osuuskunta|andelslag|ltd|limited|llc|inc|gmbh|ag|as|a/s|aps|asa|"
    r"oü|sia|uab|sa|sas|srl|spa|bv|nv|plc|kft|sp|z\s?o\s?o|säätiö|stiftelse|seurakunta|kirkko|kunta|kaupunki|"
    r"kuntayhtymä|hyvinvointialue|yliopisto|ammattikorkeakoulu|virasto|keskus|laitos|liikelaitos|"
    r"yhdistys|liitto|rahasto|kela|verohallinto|poliisi|tulli|valtiokonttori|senaatti|opisto|koulu|"
    r"corporation|company|group|forening|förening|e\.v\.|ehf|hf|osakeyhtiö|vakuutusyhtiö|filial)\b",
    re.I,
)
SOLE_TRADER = re.compile(r"\btmi\b|toiminimi|yksityinen elinkeinonharjoittaja|elinkeinoyhtymä|taksiautoilija", re.I)


def is_named_org(name: str | None) -> bool:
    name = (name or "").strip()
    if not name or SOLE_TRADER.search(name):
        return False
    return bool(ORG_MARKERS.search(name))
