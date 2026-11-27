"""Tiny deterministic text embedding: hashed character trigrams.

Used for fuzzy matching of Finnish organisation-unit, account and notice names
(for example "Ulkoliikuntapaik" in 2022-2024 vs "Ulkoliikuntapaikkojen hoito"
in 2025). It needs no model download or API key, and web/app.js implements
exactly the same function so the browser can embed a user's search text and
run the same Relate vector search.
"""
from __future__ import annotations

import math
import re

DIM = 256


def fnv1a(s: str) -> int:
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def embed(text: str) -> list[float]:
    t = re.sub(r"[^0-9a-zåäö]+", " ", (text or "").lower()).strip()
    vec = [0.0] * DIM
    for word in t.split():
        w = f" {word} "
        for i in range(len(w) - 2):
            h = fnv1a(w[i:i + 3])
            vec[h % DIM] += 1.0 if (h >> 8) & 1 else -1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 5) for v in vec]
