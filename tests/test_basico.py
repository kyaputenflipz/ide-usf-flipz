"""Testes rápidos sem ligação ao MIM@UF (correm no GitHub antes de compilar)."""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "stethoscore"))
os.environ["STETHOSCORE_DATA"] = tempfile.mkdtemp()

import portal   # noqa: E402
import updater  # noqa: E402
import app      # noqa: E402


def test_parse_rows():
    page = ('<table><tr><TD>BI</TD><TD>2020.435.01 FX</TD><TD>Vacina gripe</TD><TD>10400</TD>'
            '<TD>11,00</TD><TD>648</TD><TD>1,698</TD></tr>'
            '<tr><TD>BI</TD><TD>2013.275.01 FL</TD><TD>Metformina</TD><TD>18300</TD>'
            '<TD>3,00</TD><TD>3</TD><TD>100,000</TD></tr></table>')
    rows = {}
    portal.parse_rows(page, rows)
    assert rows["2020.435.01 FX"]["valor"] == 1.698
    assert rows["2020.435.01 FX"]["den"] == 648
    assert rows["2013.275.01 FL"]["valor"] == 100.0


def test_months_back():
    assert list(portal._months_back("2026-02", 3)) == ["2026-02", "2026-01", "2025-12"]


def test_compare_runs():
    a = {"doctors": [{"raw_name": "X", "rows": {"c1": {"num": 1, "den": 2, "valor": 50.0}}}]}
    b = {"doctors": [{"raw_name": "X", "rows": {"c1": {"num": 1, "den": 2, "valor": 50.0}}}]}
    assert portal.compare_runs(a, b) == 0
    b["doctors"][0]["rows"]["c1"]["valor"] = 51.0
    b["doctors"][0]["rows"]["c2"] = {"num": 0, "den": 0, "valor": None}
    assert portal.compare_runs(a, b) == 2


def test_versions():
    assert updater.parse_version("v1.10.0") > updater.parse_version("1.9.3")
    assert updater.parse_version("1.1") == (1, 1, 0)


def test_default_indicators():
    with open(os.path.join(HERE, "..", "stethoscore", "default_indicators.json"), encoding="utf-8") as f:
        ind = json.load(f)
    assert len(ind) == 43
    assert abs(sum(i["peso"] for i in ind) - 100) < 1e-6
    codes = {i["codigo"]: i for i in ind}
    assert "2020.435.01 FX" in codes and not codes["2020.435.01 FX"]["manual"]
    assert not codes["2013.275.01 FL"]["manual"]


def test_migrate_config():
    cfg = {"config_version": 1, "indicators": [
        {"codigo": "2020.435.01 FL", "manual": True}, {"codigo": "2013.275.01 FL", "manual": True},
        {"codigo": "2017.365.01 FL", "manual": True}]}
    assert app.migrate_config(cfg)
    assert cfg["indicators"][0] == {"codigo": "2020.435.01 FX", "manual": False}
    assert cfg["indicators"][1]["manual"] is False
    assert cfg["indicators"][2]["manual"] is True
    assert not app.migrate_config(cfg)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
