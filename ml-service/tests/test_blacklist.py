import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from modules import blacklist as bl

E = {"surname": "BALDWIN", "date_of_birth": "900323", "reason": "r"}


def kind(surname, dob, entries=(E,)):
    m = bl.find_match(surname, dob, list(entries))
    return m["match_type"] if m else None


def test_exact():
    assert kind("Baldwin", "900323") == "exact"


def test_accents_and_punctuation_normalised():
    assert kind("Báldwin-", "900323") == "exact"
    assert bl.normalise_surname("O'Brien") == "OBRIEN"


def test_one_ocr_char_error_in_long_name_matches():
    assert kind("BALDWlN", "900323") == "fuzzy_name"
    assert kind("BALDWN", "900323") == "fuzzy_name"


def test_short_names_need_exact():
    lee = {"surname": "LEE", "date_of_birth": "900323", "reason": "r"}
    assert kind("LEO", "900323", [lee]) is None
    smith = {"surname": "SMITH", "date_of_birth": "900323", "reason": "r"}
    assert kind("SMYTH", "900323", [smith]) is None  # 0.8 < threshold


def test_one_digit_dob_error_with_exact_name_matches():
    assert kind("BALDWIN", "900328") == "fuzzy_dob"


def test_two_differences_never_match():
    assert kind("BALDWN", "900328") is None   # name off AND dob off
    assert kind("BALDWIN", "900388") is None  # two dob digits off


def test_same_dob_different_name_is_clear():
    assert kind("JOHNSON", "900323") is None


def test_empty_inputs():
    assert kind("", "900323") is None
    assert kind("123", "900323") is None


def test_best_match_prefers_exact_over_fuzzy():
    fuzzy = {"surname": "BALDWINN", "date_of_birth": "900323", "reason": "f"}
    m = bl.find_match("BALDWIN", "900323", [fuzzy, E])
    assert m["match_type"] == "exact" and m["entry"] is E


def test_dob_variants_cover_exact_and_one_edit():
    v = bl._dob_variants("900323")
    assert "900323" in v and "900328" in v and "000323" in v
    assert len(v) == 1 + 6 * 9
    assert all(bl.levenshtein("900323", x) <= 1 for x in v)


def test_check_queries_only_dob_neighbourhood(monkeypatch):
    seen = {}

    class Coll:
        def find(self, q):
            seen["q"] = q
            return [dict(E)]

    monkeypatch.setattr(bl, "_get_collection", lambda: Coll())
    out = bl.check("BALDWN", "900323")
    assert out["hit"] and out["match_type"] == "fuzzy_name"
    assert out["matched_surname"] == "BALDWIN"
    assert "900323" in seen["q"]["date_of_birth"]["$in"]
