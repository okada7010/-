// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: external-link-alt;

// AI 使用量を開くウィジェット（Scriptable 用） v1.0
//
// タップすると、Claude と Gemini の公式の使用量ページを Safari で開きます。
// iPhone だけで使えます（PC の準備は要りません）。数字そのものは、ウィジェットには出ません。
//
// ウィジェットの大きさと動き
//   中・大 … 「Claude」「Gemini」の 2 つのボタン。タップしたほうのページが開く
//   小・ロック画面 … ボタンを分けられないため、ウィジェット全体で 1 つのページを開く。
//                     ウィジェットの設定の Parameter に claude か gemini と書く（空なら選ぶ画面を出す）

// ---------- 設定 ----------
const CFG = {
  pages: [
    { key: "claude", name: "Claude", note: "5時間・週間の使用率", url: "https://claude.ai/settings/usage" },
    { key: "gemini", name: "Gemini", note: "使用量と上限", url: "https://gemini.google.com/usage" },
  ],
};

// ---------- 色（ai_usage_widget.js と同じ） ----------
const HEX = { surface: "#191919", tile: "#262626", text: "#efefef", sub: "#9c9c9c", accent: "#338ced" };

/** Parameter に書かれた名前のページを返す（大文字・前後の空白は気にしない）。なければ null */
function pageOf(param) {
  const key = String(param || "").trim().toLowerCase();
  return CFG.pages.find(function (p) { return p.key === key; }) || null;
}

function widgetWidth() {
  let medium = 329;
  try {
    if (!Device.isPad()) {
      const s = Device.screenSize();
      medium = Math.max(292, Math.min(364, Math.round(Math.min(s.width, s.height) * 0.846)));
    }
  } catch (e) { /* 取れなければ既定の幅 */ }
  return medium;
}

function addText(parent, str, font, hex) {
  const t = parent.addText(str);
  t.font = font;
  t.textColor = new Color(hex);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

function baseWidget(pad) {
  const w = new ListWidget();
  w.backgroundColor = new Color(HEX.surface);
  w.setPadding(pad, pad, pad, pad);
  return w;
}

/** ボタン 1 つ：名前、説明、「開く」の印 */
function addTile(parent, page, width, height) {
  const tile = parent.addStack();
  tile.layoutVertically();
  tile.size = new Size(width, height);
  tile.backgroundColor = new Color(HEX.tile);
  tile.cornerRadius = 12;
  tile.setPadding(10, 12, 10, 12);
  tile.url = page.url;
  addText(tile, page.name, Font.semiboldSystemFont(17), HEX.text);
  addText(tile, page.note, Font.systemFont(10), HEX.sub);
  tile.addSpacer();
  const row = tile.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  addText(row, "使用量を開く", Font.mediumSystemFont(11), HEX.accent);
  row.addSpacer(4);
  const sym = SFSymbol.named("arrow.up.right");
  sym.applyFont(Font.systemFont(10));
  const img = row.addImage(sym.image);
  img.imageSize = new Size(10, 10);
  img.tintColor = new Color(HEX.accent);
  row.addSpacer();
}

/** 中・大：ボタンを 2 つ並べる */
function buildWide() {
  const cw = widgetWidth() - 28;
  const gap = 10;
  const tileW = Math.floor((cw - gap) / 2);
  const w = baseWidget(14);
  addText(w, "AI 使用量", Font.semiboldSystemFont(12), HEX.text);
  w.addSpacer(8);
  const row = w.addStack();
  row.layoutHorizontally();
  CFG.pages.forEach(function (p, i) {
    if (i) row.addSpacer(gap);
    addTile(row, p, tileW, 92);
  });
  w.addSpacer();
  return w;
}

/** 小：全体で 1 つのページを開く。ページが決まっていなければ、タップでこのスクリプトを開いて選ぶ */
function buildSmall(page) {
  const w = baseWidget(14);
  addText(w, page ? page.name : "AI 使用量", Font.semiboldSystemFont(17), HEX.text);
  addText(w, page ? page.note : "Claude / Gemini", Font.systemFont(10), HEX.sub);
  w.addSpacer();
  addText(w, page ? "使用量を開く" : "タップして選ぶ", Font.mediumSystemFont(11), HEX.accent);
  if (page) w.url = page.url;
  return w;
}

/** ロック画面 */
function buildLock(page) {
  const w = new ListWidget();
  const a = w.addText(page ? page.name : "AI 使用量");
  a.font = Font.semiboldSystemFont(13);
  a.lineLimit = 1;
  a.minimumScaleFactor = 0.6;
  const b = w.addText(page ? "使用量を開く" : "タップして選ぶ");
  b.font = Font.systemFont(11);
  b.lineLimit = 1;
  b.minimumScaleFactor = 0.6;
  if (page) w.url = page.url;
  return w;
}

function buildWidget(family, param) {
  const f = String(family || "medium");
  if (f.indexOf("accessory") === 0) return buildLock(pageOf(param));
  if (f === "small") return buildSmall(pageOf(param));
  return buildWide();
}

/** アプリ内で実行したとき：開くページを選ぶ */
async function chooseAndOpen() {
  const a = new Alert();
  a.title = "AI 使用量";
  a.message = "開くページを選んでください";
  CFG.pages.forEach(function (p) { a.addAction(p.name + " の使用量"); });
  a.addCancelAction("やめる");
  const i = await a.presentSheet();
  if (i >= 0 && i < CFG.pages.length) Safari.open(CFG.pages[i].url);
}

async function main() {
  if (config.runsInApp) {
    await chooseAndOpen();
  } else {
    Script.setWidget(buildWidget(config.widgetFamily, args.widgetParameter));
  }
  Script.complete();
}

// テストからは main を動かさず、関数だけを取り出す
if (typeof __AI_USAGE_TEST__ !== "undefined") {
  __AI_USAGE_TEST__.exports = { CFG, pageOf, buildWidget, main };
} else {
  await main();
}
