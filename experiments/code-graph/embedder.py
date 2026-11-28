"""Local, deterministic text embedding for the code graph: hashed words + character trigrams.

Splits snake_case / camelCase identifiers and paths into words, so `build_graph.py::supplier_key`
and "supplier key in the graph build" share features. No model download (the sandbox this was built
in cannot reach Hugging Face). It is lexical, not semantic: "company group" will not find "konserni".
Swap `embed` for a real sentence model to test semantic recall; nothing else needs to change.
"""
from __future__ import annotations

import math
import re

DIM = 384
STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "for", "so", "on", "with", "into", "is", "are",
        "it", "its", "be", "by", "as", "at", "that", "this", "py", "js", "md", "etl", "web", "new", "also"}


def fnv1a(s: str) -> int:
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def words(text: str) -> list[str]:
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "")
    return [w for w in re.split(r"[^0-9a-zåäö]+", text.lower()) if len(w) > 1 and w not in STOP]


def embed(text: str) -> list[float]:
    vec = [0.0] * DIM
    for w in words(text):
        h = fnv1a("w:" + w)
        vec[h % DIM] += 2.0 if (h >> 9) & 1 else -2.0
        p = f" {w} "
        for i in range(len(p) - 2):
            h = fnv1a(p[i:i + 3])
            vec[h % DIM] += 0.5 if (h >> 9) & 1 else -0.5
    n = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / n for v in vec]
