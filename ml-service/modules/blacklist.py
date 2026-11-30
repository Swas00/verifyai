"""Blacklist lookup — flagged-identity collection in MongoDB.

Matching is tolerant of the OCR noise and spelling variants the old exact
match missed, without turning into a name-only match:

* exact      — surname and DOB identical (after normalisation)
* fuzzy name — DOB identical, surname similarity >= NAME_THRESHOLD
* fuzzy DOB  — surname identical, DOB differs by one character (one OCR
               digit misread)

Two differences at once (name *and* DOB) never match. Every non-exact hit
is labelled with its match type and similarity so a reviewer can see why.
"""

import os
import re
import unicodedata

from pymongo import MongoClient

MONGO_URI = os.environ.get("MONGO_URI", "mongodb://localhost:27017")
DB_NAME = os.environ.get("MONGO_DB_NAME", "verifyai")

# 0.85 allows 1 edit in names of 7+ letters, 2 edits in 14+. Short names
# (<= 6 letters) therefore effectively need an exact match, which keeps
# LEE / LEO or KIM / KIN style collisions out.
NAME_THRESHOLD = 0.85

_client = None


def _get_collection():
    global _client
    if _client is None:
        _client = MongoClient(MONGO_URI)
    return _client[DB_NAME]["blacklist"]


def normalise_surname(name: str) -> str:
    """Uppercase, strip accents, drop everything but letters."""
    decomposed = unicodedata.normalize("NFKD", name or "")
    ascii_only = decomposed.encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z]", "", ascii_only.upper())


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a or not b:
        return max(len(a), len(b))
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def similarity(a: str, b: str) -> float:
    if not a and not b:
        return 1.0
    return 1 - levenshtein(a, b) / max(len(a), len(b))


def _dob_variants(dob: str) -> list[str]:
    """The DOB itself plus every single-digit substitution of it."""
    variants = {dob}
    for i in range(len(dob)):
        for d in "0123456789":
            variants.add(dob[:i] + d + dob[i + 1:])
    return sorted(variants)


def classify(query_surname: str, query_dob: str, entry: dict) -> dict | None:
    """Return a match description for one candidate entry, or None."""
    q = normalise_surname(query_surname)
    e = normalise_surname(entry.get("surname", ""))
    if not q or not e:
        return None
    dob_same = entry.get("date_of_birth") == query_dob
    sim = similarity(q, e)

    if dob_same and sim == 1.0:
        return {"match_type": "exact", "similarity": 1.0}
    if dob_same and sim >= NAME_THRESHOLD:
        return {"match_type": "fuzzy_name", "similarity": round(sim, 3)}
    if sim == 1.0 and not dob_same and len(query_dob) == len(entry.get("date_of_birth", "")):
        if levenshtein(query_dob, entry["date_of_birth"]) == 1:
            return {"match_type": "fuzzy_dob", "similarity": 1.0}
    return None


_RANK = {"exact": 0, "fuzzy_name": 1, "fuzzy_dob": 2}


def find_match(surname: str, date_of_birth: str, candidates: list[dict]) -> dict | None:
    best = None
    for entry in candidates:
        m = classify(surname, date_of_birth, entry)
        if m is None:
            continue
        key = (_RANK[m["match_type"]], -m["similarity"])
        if best is None or key < best[0]:
            best = (key, entry, m)
    if best is None:
        return None
    _, entry, m = best
    return {**m, "entry": entry}


def check(surname: str, date_of_birth: str) -> dict:
    collection = _get_collection()
    # DOB is the indexable anchor: fetch only entries whose DOB is equal
    # or one digit away, then compare names in Python.
    candidates = list(
        collection.find({"date_of_birth": {"$in": _dob_variants(date_of_birth)}})
    )
    match = find_match(surname, date_of_birth, candidates)
    if match is None:
        return {"checked": True, "hit": False, "reason": None}

    entry = match["entry"]
    return {
        "checked": True,
        "hit": True,
        "reason": entry.get("reason"),
        "match_type": match["match_type"],
        "similarity": match["similarity"],
        "matched_surname": entry.get("surname"),
        "matched_date_of_birth": entry.get("date_of_birth"),
    }
