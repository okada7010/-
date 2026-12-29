"""xlsx（作った直後のもの、または Google から書き出したもの）が、キャンバス用の決まりどおりかを確かめる。

使い方: python3 check_sheet.py 対象.xlsx
"""
import re
import sys
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

from build_sheet import COLUMNS, PRIORITIES, SAMPLES, STATES

TASK = re.compile(r"^\[( |x)\] [^｜]+｜[^｜]*｜(\d{4}/\d{2}/\d{2})?$")

wb = load_workbook(sys.argv[1])
assert wb.sheetnames == ["案件", "使い方"], wb.sheetnames
ws = wb["案件"]
rows = [r for r in ws.iter_rows(values_only=True, max_col=len(COLUMNS)) if any(v not in (None, "") for v in r)]
assert list(rows[0]) == [n for n, _ in COLUMNS], rows[0]
assert len(rows) == len(SAMPLES) + 1, len(rows)
for got, want in zip(rows[1:], SAMPLES):
    assert got[0] == want[0] and got[3] == want[3] and got[3] in STATES and got[7] in PRIORITIES, got
    for i in (5, 6):
        assert want[i] is None and got[i] is None or isinstance(got[i], datetime) and got[i].date() == want[i], got
    assert got[8] == want[8], got[8]
    assert all(TASK.match(line) for line in got[8].split("\n")), got[8]
assert not any(isinstance(v, str) and v.startswith("=") for r in rows for v in r)
lists = {str(d.sqref): d.formula1 for d in ws.data_validations.dataValidation}
assert any(k.startswith("D2") and all(s in v for s in STATES) for k, v in lists.items()), lists
assert any(k.startswith("H2") for k in lists), lists
prompt = (Path(__file__).parent / "prompt.txt").read_text(encoding="utf-8").strip()
assert prompt in [r[1] for r in wb["使い方"].iter_rows(values_only=True)]
for name in [n for n, _ in COLUMNS] + STATES:
    assert name in prompt, name
print("OK: 見出し・見本・日付・タスクの書き方・プルダウン・指示文はすべて一致")
