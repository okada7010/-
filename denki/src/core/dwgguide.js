// DWG ⇔ DXF の変換の手順（このCADは DXF を読み書きする。DWG は AutoCAD か ODA File Converter で変換する）

export const DWG_TO_DXF = [
  'AutoCAD で1枚ずつ：DWG を開く →「名前を付けて保存」→ ファイルの種類で「AutoCAD 2018 DXF（*.dxf）」などの DXF を選んで保存する',
  'まとめて変換：無料の「ODA File Converter」（Open Design Alliance）を入れる → Input Folder に DWG のフォルダ、Output Folder に出力先のフォルダを選ぶ → Output version で「2018 ASCII DXF」など ASCII DXF を選ぶ →「Start」',
  'できた DXF を、電気図面CAD の「DXF読込」で選ぶ（用紙へのドラッグでもよい）'
];

export const DXF_TO_DWG = [
  'この zip を展開する（ページごとに「ページコード.dxf」が入っています。例 01.dxf、21.dxf、BOM001.dxf）',
  'AutoCAD で1枚ずつ：DXF を開く →「名前を付けて保存」→ ファイルの種類で DWG を選んで保存する',
  'まとめて変換：無料の「ODA File Converter」（Open Design Alliance）を入れる → Input Folder に展開したフォルダ、Output Folder に出力先のフォルダを選ぶ → Input files filter を「*.DXF」、Output version を「2018 DWG」などにして「Start」',
  'できた DWG は「01.dwg」「21.dwg」のように、ページコードがファイル名になります（社内の図面フォルダの置き方と同じ）'
];

export const DWG_NOTES = [
  'DXF は R12 形式（単位 mm、用紙と同じ 1:1）です。日本語は AutoCAD 向けの書き方（\\U+XXXX）で入っています',
  '会社ロゴの画像は DXF に入りません（会社名の文字になります）',
  '変換のあと、AutoCAD で開いて、文字・線が欠けていないか確かめてください'
];

export function dwgReadme(title) {
  const L = [`${title}`, '', '■ DWG にする手順', ...DXF_TO_DWG.map((s, i) => `${i + 1}. ${s}`), '', '■ 注意', ...DWG_NOTES.map(s => `・${s}`), ''];
  return '﻿' + L.join('\r\n');
}
