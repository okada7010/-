"""キャンバス（Sheets canvas）用の「案件管理ボード」スプレッドシートの元になる xlsx を作る。

使い方: python3 build_sheet.py 出力先.xlsx
できた xlsx を Google ドライブに入れ、Google スプレッドシートとして開く。
"""
import sys
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

STATES = ["引合い", "見積", "受注", "設計・手配", "施工中", "完了"]
PRIORITIES = ["高", "中", "低"]
COLUMNS = [  # 見出し, 列幅
    ("案件名", 32), ("顧客", 14), ("管理番号", 14), ("状態", 13), ("担当者", 12),
    ("開始日", 13), ("納期", 13), ("優先度", 9), ("タスク", 46), ("備考", 30),
]
LAST_ROW = 1000

# 見本（架空）。キャンバスを作ったあとに消してよい
SAMPLES = [
    ("【見本】コンベヤ増設", "A社", "S-001", "引合い", "担当A", None, date(2027, 3, 31), "中",
     "[ ] 現地調査の日程調整｜担当A｜2027/01/15\n[ ] 要望の聞き取り｜担当A｜", ""),
    ("【見本】制御盤の更新", "B社", "S-002", "見積", "担当B", date(2026, 12, 1), date(2027, 2, 26), "高",
     "[x] 既設盤の調査｜担当B｜2026/12/10\n[ ] 部品の見積依頼｜担当B｜2026/12/25\n[ ] 見積書の提出｜担当A｜2027/01/08", ""),
    ("【見本】在庫管理システム改修", "C社", "S-003", "受注", "担当C", date(2026, 12, 15), date(2027, 4, 30), "中",
     "[x] 要件の確認｜担当C｜2026/12/20\n[ ] 設計書の作成｜担当C｜2027/01/29", ""),
    ("【見本】移動棚の新設", "D社", "S-004", "設計・手配", "担当A", date(2026, 11, 2), date(2027, 1, 4), "高",
     "[x] レイアウト確定｜担当A｜2026/11/20\n[x] 製作図の承認｜担当A｜2026/12/04\n[ ] 部材の納入確認｜担当B｜2027/01/04", "納期7日以内の表示の確認用"),
    ("【見本】リフター更新工事", "E社", "S-005", "施工中", "担当B", date(2026, 10, 5), date(2026, 12, 25), "高",
     "[x] 搬入｜担当B｜2026/12/07\n[x] 据付｜担当B｜2026/12/18\n[ ] 試運転｜担当C｜2026/12/24\n[ ] 引き渡し｜担当A｜2026/12/25", "納期超過の表示の確認用"),
    ("【見本】センサー交換", "F社", "S-006", "完了", "担当C", date(2026, 11, 9), date(2026, 11, 30), "低",
     "[x] 部品手配｜担当C｜2026/11/13\n[x] 交換作業｜担当C｜2026/11/27", ""),
]

GUIDE = [
    ("作り方", None),
    ("1", "下のタブで「案件」シートを開く（パソコンのブラウザで。スマホのアプリでは使えません）"),
    ("2", "メニューの「挿入」→「キャンバスを作成」を選ぶ。右に Gemini の入力欄が開く"),
    ("3", "この下の「貼り付ける文」のセルをダブルクリックし、中の文をすべてコピーして貼り付け、送信する"),
    ("4", "できたボードで、カードを1枚ドラッグする → 「案件」シートの「状態」が変わることを確認する"),
    ("5", "見本の行（【見本】で始まる行）を「案件」シートから削除して、使い始める"),
    ("貼り付ける文", "PROMPT"),
    ("タスクの書き方", None),
    ("形", "[ ] タスク名｜担当者｜期限　（完了は [x]。1行に1タスク。セル内の改行は Alt+Enter、Mac は Option+Enter）"),
    ("例", "[x] 現地調査｜担当A｜2027/01/15\n[ ] 見積書の提出｜担当B｜2027/01/29"),
    ("注意", None),
    ("・", "「案件」シートの見出し（1行目）の名前と並びは変えない"),
    ("・", "ボードを直すときは Gemini に文で頼む。作り直しになることがあるので、案件のデータは必ず「案件」シート側に残す"),
    ("・", "同じ案件のタスクを2人が同時に直すと、後から保存した内容だけが残る（タスクは1つのセルに入っているため）"),
    ("・", "ボードを操作する人には、このスプレッドシートの編集権限が必要"),
]

HEAD = PatternFill("solid", fgColor="1F4E78")
SECTION = PatternFill("solid", fgColor="D9E2F3")


def build(path):
    wb = Workbook()
    ws = wb.active
    ws.title = "案件"
    ws.append([name for name, _ in COLUMNS])
    for row in SAMPLES:
        ws.append([v if v != "" else None for v in row])
    for i, (_, width) in enumerate(COLUMNS, 1):
        c = ws.cell(1, i)
        c.font, c.fill = Font(bold=True, color="FFFFFF"), HEAD
        c.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[c.column_letter].width = width
    for row in ws.iter_rows(min_row=2, max_row=len(SAMPLES) + 1):
        for c in row:
            c.alignment = Alignment(vertical="top", wrap_text=True)
    for col in ("F", "G"):
        for r in range(2, LAST_ROW + 1):
            ws[f"{col}{r}"].number_format = "yyyy/mm/dd"
    for col, items in (("D", STATES), ("H", PRIORITIES)):
        dv = DataValidation(type="list", formula1='"' + ",".join(items) + '"', allow_blank=True)
        dv.add(f"{col}2:{col}{LAST_ROW}")
        ws.add_data_validation(dv)
    ws.freeze_panes = "B2"

    guide = wb.create_sheet("使い方")
    guide.column_dimensions["A"].width = 16
    guide.column_dimensions["B"].width = 110
    prompt = (Path(__file__).parent / "prompt.txt").read_text(encoding="utf-8").strip()
    for label, text in GUIDE:
        guide.append([label, prompt if text == "PROMPT" else text])
        a, b = guide.cell(guide.max_row, 1), guide.cell(guide.max_row, 2)
        a.alignment = b.alignment = Alignment(vertical="top", wrap_text=True)
        if text is None or text == "PROMPT":
            a.font, a.fill = Font(bold=True), SECTION
    wb.save(path)


if __name__ == "__main__":
    build(sys.argv[1])
