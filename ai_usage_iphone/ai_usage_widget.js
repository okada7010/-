// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: chart-bar;

// AI 使用量ウィジェット（Scriptable 用） v1.0
//
// PC の ai_usage_collector.py が集計した値（Claude の利用枠、Claude Code と Gemini CLI の
// トークン量）を、iPhone のホーム画面・ロック画面・アプリ内で表示します。
// 値は PC の iphone_sync.py が書き出す ai_usage.json から読みます（README.md を参照）。

// ---------- 設定 ----------
const CFG = {
  // 値の読み込み元
  //   "url"      … Google ドライブ経由（Apps Script の URL。初回にアプリ内で貼り付け）
  //   "icloud"   … iCloud Drive の Scriptable フォルダ
  //   "bookmark" … Scriptable の「File Bookmarks」に登録したファイル
  source: "url",
  fileName: "ai_usage.json", // "icloud" のときのファイル名
  bookmark: "ai_usage",      // "bookmark" のときのブックマーク名
  urlKey: "ai_usage_url",    // URL を保存する Keychain の名前（URL はスクリプトに書かない）
  widgetRefreshMin: 5,       // ウィジェットの更新の希望間隔（分）。実際の間隔は iOS が決める
  appRefreshSec: 30,         // アプリ内の画面の更新間隔（秒）
  staleMin: 10,              // PC からの更新がこの分数ないと「PC からの更新なし」と表示
  warnPct: 70,               // この％以上で注意の色
  dangerPct: 90,             // この％以上で警告の色
};

// ---------- 色（暗い背景に合わせて選んだもの） ----------
const HEX = {
  surface: "#191919", text: "#efefef", sub: "#9c9c9c", grid: "#303030",
  accent: "#338ced", past: "#1b64be", warn: "#fbb315", danger: "#dc3c3d",
};

const SHORT_LABEL = {
  five_hour: "5時間", seven_day: "週間", seven_day_opus: "週間 Opus",
  seven_day_sonnet: "週間 Sonnet", seven_day_oauth_apps: "週間 連携", extra_usage: "追加利用",
};
const CACHE_NAME = "ai_usage_cache.json";

// ============================================================
// 値の整理（画面に依存しない部分）
// ============================================================

/** ai_usage.json、または usage.js（window.AI_USAGE = {...};）の文字列を読み取る */
function parseUsage(text) {
  if (typeof text !== "string") return null;
  let s = text.replace(/^\uFEFF/, "").trim();
  const m = s.match(/^window\.AI_USAGE\s*=\s*/);
  if (m) s = s.slice(m[0].length).replace(/;\s*$/, "");
  let data;
  try {
    data = JSON.parse(s);
  } catch (e) {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (!data.claude && !data.gemini) return null;
  return data;
}

/** "yyyy-MM-dd HH:mm:ss"（PC のローカル時刻）を Date にする */
function parseLocal(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(str || ""));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function dayKey(d) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function fmtClock(d) {
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

/** トークン量を短く表す（1234567 → 1.2M） */
function fmtTok(n) {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Math.round(n / 1e3) + "K";
  return String(Math.round(n));
}

/** リセット時刻。abs＝時刻そのもの（古くならない）、rel＝残り時間（アプリ内用） */
function fmtReset(iso, now) {
  const t = iso ? new Date(iso) : null;
  if (!t || isNaN(t.getTime())) return { abs: "", rel: "" };
  const sec = (t.getTime() - now.getTime()) / 1000;
  const sameDay = dayKey(t) === dayKey(now);
  const abs = (sameDay ? "" : (t.getMonth() + 1) + "/" + t.getDate() + " ") + fmtClock(t);
  if (sec <= 0) return { abs: abs, rel: "まもなくリセット" };
  const h = Math.floor(sec / 3600);
  const min = Math.floor((sec % 3600) / 60);
  const rel = h >= 24 ? "あと" + Math.floor(h / 24) + "日" + (h % 24) + "時間"
    : h > 0 ? "あと" + h + "時間" + min + "分" : "あと" + min + "分";
  return { abs: abs, rel: rel };
}

function levelOf(pct) {
  return pct >= CFG.dangerPct ? "danger" : pct >= CFG.warnPct ? "warn" : "ok";
}

/** 日別トークン（7日）を、表示用にまとめる。今日＝この iPhone の日付の行 */
function summarizeDaily(daily, now) {
  const rows = (Array.isArray(daily) ? daily : []).map(function (d) {
    const value = (Number(d.in) || 0) + (Number(d.out) || 0);
    const parts = String(d.date || "").split("-");
    return {
      date: String(d.date || ""),
      label: parts.length === 3 ? String(+parts[2]) : "",
      value: value,
      isToday: d.date === dayKey(now),
    };
  });
  let today = 0, total = 0;
  rows.forEach(function (r) {
    total += r.value;
    if (r.isToday) today = r.value;
  });
  return { rows: rows, today: today, total: total, hasData: total > 0 };
}

/** 読み込んだ値を、画面で使う形にまとめる */
function summarize(data, now) {
  const cl = (data && data.claude) || {};
  const gm = (data && data.gemini) || {};
  const limits = (Array.isArray(cl.limits) ? cl.limits : [])
    .filter(function (L) { return L && typeof L.pct === "number"; })
    .map(function (L) {
      const r = fmtReset(L.resets_at, now);
      return {
        key: L.key,
        label: L.label || L.key,
        short: SHORT_LABEL[L.key] || L.label || L.key,
        pct: Math.round(L.pct),
        level: levelOf(L.pct),
        resetAbs: r.abs,
        resetRel: r.rel,
      };
    });
  const updated = parseLocal(data && data.updated);
  const ageMin = updated ? (now.getTime() - updated.getTime()) / 60000 : null;
  return {
    limits: limits,
    code: summarizeDaily(cl.daily, now),
    gemini: summarizeDaily(gm.daily, now),
    updated: updated,
    updatedText: !updated ? "--:--"
      : (dayKey(updated) === dayKey(now) ? "" : (updated.getMonth() + 1) + "/" + updated.getDate() + " ")
        + fmtClock(updated),
    stale: ageMin === null || ageMin > CFG.staleMin,
    error: cl.error || "",
  };
}

// ============================================================
// 値の読み込み
// ============================================================

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.cacheDirectory(), CACHE_NAME);
}

async function readSource() {
  if (CFG.source === "url") {
    if (!Keychain.contains(CFG.urlKey)) throw new Error("URL が未設定です（アプリ内で一度実行してください）");
    const req = new Request(Keychain.get(CFG.urlKey));
    req.timeoutInterval = 15;
    const text = await req.loadString();
    const code = req.response && req.response.statusCode;
    if (code && code >= 400) throw new Error("取得できません（HTTP " + code + "）");
    return text;
  }
  if (CFG.source === "bookmark") {
    const fm = FileManager.local();
    if (!fm.bookmarkExists(CFG.bookmark)) throw new Error("File Bookmark「" + CFG.bookmark + "」がありません");
    return fm.readString(fm.bookmarkedPath(CFG.bookmark));
  }
  const fm = FileManager.iCloud();
  const path = fm.joinPath(fm.documentsDirectory(), CFG.fileName);
  if (!fm.fileExists(path)) throw new Error("iCloud Drive の Scriptable フォルダに " + CFG.fileName + " がありません");
  await fm.downloadFileFromiCloud(path);
  return fm.readString(path);
}

/** 読み込み元が {"error": "理由"} を返したときは、その理由を取り出す */
function serverError(text) {
  try {
    const o = JSON.parse(text);
    return o && typeof o.error === "string" ? o.error : "";
  } catch (e) {
    return "";
  }
}

/** 値を読む。読めないときは、前回読めた値を使う */
async function loadData() {
  let error = "";
  let data = null;
  try {
    const text = await readSource();
    data = parseUsage(text);
    if (data) {
      try {
        FileManager.local().writeString(cachePath(), text);
      } catch (e) { /* キャッシュは書けなくても続ける */ }
    } else {
      error = serverError(text) || "値の形式を読み取れません";
    }
  } catch (e) {
    error = String((e && e.message) || e);
  }
  if (!data) {
    try {
      const fm = FileManager.local();
      if (fm.fileExists(cachePath())) data = parseUsage(fm.readString(cachePath()));
    } catch (e) { /* 前回の値もなければ、なしで続ける */ }
  }
  return { data: data, error: error };
}

// ============================================================
// 図（メーター・棒グラフ）
// ============================================================

function col(hex, alpha) {
  return alpha === undefined ? new Color(hex) : new Color(hex, alpha);
}

function levelHex(level) {
  return level === "danger" ? HEX.danger : level === "warn" ? HEX.warn : HEX.accent;
}

/** 利用枠のメーター。塗りは状態の色、残りは同じ色の薄い帯 */
function meterImage(pct, width, height, level) {
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const hex = levelHex(level);
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, width, height), height / 2, height / 2);
  dc.addPath(track);
  dc.setFillColor(col(hex, 0.25));
  dc.fillPath();
  const p = Math.max(0, Math.min(100, pct));
  if (p > 0) {
    const w = Math.max(height, width * p / 100);
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, w, height), height / 2, height / 2);
    dc.addPath(fill);
    dc.setFillColor(col(hex));
    dc.fillPath();
  }
  return dc.getImage();
}

/** 7日の棒グラフ。今日だけ明るい色。棒の上に今日の値、下に日付 */
function barsImage(rows, width, height) {
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const n = Math.max(rows.length, 1);
  const labelH = 12;
  const topH = 12;
  const plotH = height - labelH - topH - 2;
  const baseY = topH + plotH;
  const slot = width / n;
  const barW = Math.min(24, Math.max(6, slot - 8));
  let max = 1;
  rows.forEach(function (r) { if (r.value > max) max = r.value; });

  dc.setFillColor(col(HEX.grid));
  dc.fillRect(new Rect(0, baseY, width, 1));
  dc.setFont(Font.systemFont(9));
  dc.setTextAlignedCenter();

  rows.forEach(function (r, i) {
    const x = slot * i + (slot - barW) / 2;
    const h = r.value > 0 ? Math.max(2, plotH * r.value / max) : 0;
    if (h > 0) {
      const rad = Math.min(4, barW / 2, h);
      const bar = new Path();
      bar.addRoundedRect(new Rect(x, baseY - h, barW, h), rad, rad);
      if (h > rad) bar.addRect(new Rect(x, baseY - h + rad, barW, h - rad)); // 根元は四角
      dc.addPath(bar);
      dc.setFillColor(col(r.isToday ? HEX.accent : HEX.past));
      dc.fillPath();
    }
    if (r.isToday && r.value > 0) {
      dc.setTextColor(col(HEX.text));
      dc.drawTextInRect(fmtTok(r.value), new Rect(slot * i - 10, baseY - h - topH, slot + 20, topH));
    }
    dc.setTextColor(col(r.isToday ? HEX.text : HEX.sub));
    dc.drawTextInRect(r.label, new Rect(slot * i, baseY + 2, slot, labelH));
  });
  return dc.getImage();
}

// ============================================================
// ウィジェット
// ============================================================

/** ウィジェットの幅のめやす（機種ごとの実寸より、わずかに小さめに見積もる） */
function widgetWidths() {
  let medium = 329;
  try {
    if (!Device.isPad()) {
      const s = Device.screenSize();
      medium = Math.max(292, Math.min(364, Math.round(Math.min(s.width, s.height) * 0.846)));
    }
  } catch (e) { /* 取れなければ既定の幅 */ }
  return { small: Math.floor((medium - 22) / 2), medium: medium };
}

function addText(parent, str, font, hex, opt) {
  const t = parent.addText(str);
  t.font = font;
  t.textColor = col(hex);
  t.lineLimit = 1;
  t.minimumScaleFactor = (opt && opt.scale) || 0.7;
  return t;
}

function baseWidget(pad) {
  const w = new ListWidget();
  w.backgroundColor = col(HEX.surface);
  w.setPadding(pad, pad, pad, pad);
  w.refreshAfterDate = new Date(Date.now() + CFG.widgetRefreshMin * 60000);
  return w;
}

/** 見出しの行：左に題名、右に「更新 14:32」（古いときは注意の印と色） */
function addHeader(parent, title, view, width) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.size = new Size(width, 0);
  addText(row, title, Font.semiboldSystemFont(12), HEX.text);
  row.addSpacer();
  if (view.stale) {
    const sym = SFSymbol.named("exclamationmark.triangle.fill");
    sym.applyFont(Font.systemFont(9));
    const img = row.addImage(sym.image);
    img.imageSize = new Size(10, 10);
    img.tintColor = col(HEX.warn);
    row.addSpacer(3);
  }
  addText(row, (view.stale ? "PC停止? " : "更新 ") + view.updatedText, Font.systemFont(10),
    view.stale ? HEX.warn : HEX.sub);
}

/** 利用枠 1 つ分：名前と％、メーター、リセット時刻 */
function addLimit(parent, L, width, opt) {
  const big = opt && opt.big;
  const row = parent.addStack();
  row.layoutHorizontally();
  row.bottomAlignContent();
  row.size = new Size(width, 0);
  addText(row, opt && opt.long ? L.label : L.short, Font.systemFont(11), HEX.sub);
  row.addSpacer();
  if (L.level !== "ok") {
    const sym = SFSymbol.named(L.level === "danger" ? "exclamationmark.triangle.fill" : "exclamationmark.circle");
    sym.applyFont(Font.systemFont(11));
    const img = row.addImage(sym.image);
    img.imageSize = new Size(12, 12);
    img.tintColor = col(levelHex(L.level));
    row.addSpacer(3);
  }
  addText(row, L.pct + "%", Font.semiboldSystemFont(big ? 20 : 17), HEX.text);
  parent.addSpacer(2);
  const m = parent.addImage(meterImage(L.pct, width, 6, L.level));
  m.imageSize = new Size(width, 6);
  parent.addSpacer(2);
  addText(parent, L.resetAbs ? L.resetAbs + " リセット" : " ", Font.systemFont(9), HEX.sub);
}

/** 数値のタイル：名前、今日の値、7日の合計 */
function addTile(parent, name, s, width) {
  const box = parent.addStack();
  box.layoutVertically();
  box.size = new Size(width, 0);
  addText(box, name + " 今日", Font.systemFont(10), HEX.sub);
  addText(box, s.hasData ? fmtTok(s.today) : "—", Font.semiboldSystemFont(20), HEX.text);
  addText(box, s.hasData ? "7日 " + fmtTok(s.total) : "記録なし", Font.systemFont(9), HEX.sub);
}

function addNoLimits(parent, view) {
  addText(parent, view.error || "利用枠を取得できていません", Font.systemFont(10), HEX.sub, { scale: 0.6 });
}

function buildSmall(view) {
  const cw = widgetWidths().small - 24;
  const w = baseWidget(12);
  addHeader(w, "Claude", view, cw);
  w.addSpacer(6);
  const lim = view.limits.slice(0, 2);
  if (!lim.length) addNoLimits(w, view);
  lim.forEach(function (L, i) {
    if (i) w.addSpacer(4);
    addLimit(w, L, cw);
  });
  w.addSpacer();
  addText(w, "Code " + (view.code.hasData ? fmtTok(view.code.today) : "—")
    + " ・ Gemini " + (view.gemini.hasData ? fmtTok(view.gemini.today) : "—"),
  Font.systemFont(10), HEX.sub, { scale: 0.6 });
  return w;
}

function buildMedium(view) {
  const cw = widgetWidths().medium - 28;
  const gap = 16;
  const leftW = Math.floor((cw - gap) * 0.56);
  const rightW = cw - gap - leftW;
  const w = baseWidget(14);
  addHeader(w, "AI 使用量", view, cw);
  w.addSpacer(6);
  const body = w.addStack();
  body.layoutHorizontally();
  body.topAlignContent();
  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(leftW, 0);
  const lim = view.limits.slice(0, 2);
  if (!lim.length) addNoLimits(left, view);
  lim.forEach(function (L, i) {
    if (i) left.addSpacer(4);
    addLimit(left, L, leftW);
  });
  body.addSpacer(gap);
  const right = body.addStack();
  right.layoutVertically();
  right.size = new Size(rightW, 0);
  addTile(right, "Claude Code", view.code, rightW);
  right.addSpacer(6);
  addTile(right, "Gemini CLI", view.gemini, rightW);
  w.addSpacer();
  return w;
}

function addChart(parent, name, s, width) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.bottomAlignContent();
  row.size = new Size(width, 0);
  addText(row, name, Font.semiboldSystemFont(11), HEX.text);
  row.addSpacer();
  addText(row, s.hasData ? "今日 " + fmtTok(s.today) + " ・ 7日 " + fmtTok(s.total) : "記録なし",
    Font.systemFont(10), HEX.sub);
  if (s.hasData) {
    parent.addSpacer(2);
    const img = parent.addImage(barsImage(s.rows, width, 58));
    img.imageSize = new Size(width, 58);
  }
}

function buildLarge(view) {
  const cw = widgetWidths().medium - 32;
  const w = baseWidget(16);
  addHeader(w, "AI 使用量", view, cw);
  w.addSpacer(8);
  const lim = view.limits.slice(0, 3);
  if (!lim.length) addNoLimits(w, view);
  lim.forEach(function (L, i) {
    if (i) w.addSpacer(5);
    addLimit(w, L, cw, { long: true });
  });
  w.addSpacer();
  addChart(w, "Claude Code（このPC）", view.code, cw);
  w.addSpacer(8);
  addChart(w, "Gemini CLI", view.gemini, cw);
  if (view.error && lim.length) {
    w.addSpacer(4);
    addText(w, view.error, Font.systemFont(9), HEX.warn, { scale: 0.5 });
  }
  return w;
}

/** ロック画面（横長） */
function buildLock(view) {
  const w = new ListWidget();
  w.refreshAfterDate = new Date(Date.now() + CFG.widgetRefreshMin * 60000);
  const lim = view.limits.slice(0, 2);
  const t1 = w.addText("Claude " + (lim.length
    ? lim.map(function (L) { return L.short + " " + L.pct + "%"; }).join("  ") : "取得なし"));
  t1.font = Font.semiboldSystemFont(13);
  t1.lineLimit = 1;
  t1.minimumScaleFactor = 0.6;
  const t2 = w.addText("Code " + (view.code.hasData ? fmtTok(view.code.today) : "—")
    + "  Gemini " + (view.gemini.hasData ? fmtTok(view.gemini.today) : "—"));
  t2.font = Font.systemFont(12);
  t2.lineLimit = 1;
  t2.minimumScaleFactor = 0.6;
  const t3 = w.addText((view.stale ? "PC停止? " : "更新 ") + view.updatedText);
  t3.font = Font.systemFont(11);
  t3.lineLimit = 1;
  return w;
}

/** 値が一度も読めていないとき */
function buildEmpty(error, family) {
  const lock = String(family || "").indexOf("accessory") === 0;
  const w = lock ? new ListWidget() : baseWidget(14);
  const a = w.addText("AI 使用量");
  a.font = Font.semiboldSystemFont(13);
  const b = w.addText(error || "値がありません");
  b.font = Font.systemFont(11);
  b.minimumScaleFactor = 0.6;
  if (!lock) {
    a.textColor = col(HEX.text);
    b.textColor = col(HEX.sub);
  }
  return w;
}

function buildWidget(view, family) {
  if (family === "small") return buildSmall(view);
  if (family === "large" || family === "extraLarge") return buildLarge(view);
  if (String(family || "").indexOf("accessory") === 0) return buildLock(view);
  return buildMedium(view);
}

// ============================================================
// アプリ内の画面（開いている間、自動で読み直す）
// ============================================================

function fillTable(table, loaded, actions) {
  table.removeAllRows();
  const now = new Date();
  const head = function (title) {
    const r = new UITableRow();
    r.isHeader = true;
    r.addText(title);
    table.addRow(r);
  };
  const line = function (left, right, sub) {
    const r = new UITableRow();
    const a = r.addText(left, sub || "");
    a.widthWeight = 65;
    const b = r.addText(right || "");
    b.widthWeight = 35;
    b.rightAligned();
    if (sub) r.height = 56;
    table.addRow(r);
    return b;
  };

  if (!loaded.data) {
    head("値がありません");
    line(loaded.error || "PC 側の準備を確認してください", "");
  } else {
    const view = summarize(loaded.data, now);
    head("Claude 利用枠（claude.ai と Claude Code の合計）");
    if (!view.limits.length) line(view.error || "取得できていません", "");
    view.limits.forEach(function (L) {
      const cell = line(L.label, L.pct + "%",
        L.resetRel ? L.resetRel + "（" + L.resetAbs + " リセット）" : "");
      cell.titleFont = Font.semiboldSystemFont(20);
      if (L.level !== "ok") cell.titleColor = col(levelHex(L.level));
    });
    [{ title: "Claude Code（このPC・入力＋出力トークン）", s: view.code },
      { title: "Gemini CLI（このPC）", s: view.gemini }]
      .forEach(function (item) {
        const s = item.s;
        head(item.title);
        if (!s.hasData) {
          line("この7日の記録はありません", "");
          return;
        }
        line("今日", fmtTok(s.today));
        line("7日の合計", fmtTok(s.total));
        s.rows.slice().reverse().forEach(function (r) {
          line(r.date.slice(5).replace("-", "/") + (r.isToday ? "（今日）" : ""), fmtTok(r.value));
        });
      });
    head("状態");
    line("PC での集計時刻", view.updatedText,
      view.stale ? "PC からの更新が " + CFG.staleMin + " 分以上ありません" : "");
    if (view.error) line(view.error, "");
    if (loaded.error) line("読み込みエラー（前回の値を表示）", "", loaded.error);
  }
  line("この画面の読み込み", fmtClock(now) + ":" + pad2(now.getSeconds()),
    CFG.appRefreshSec + " 秒ごとに読み直します");

  head("確認・設定");
  actions.forEach(function (a) {
    const r = new UITableRow();
    r.dismissOnSelect = false;
    r.addText(a.title);
    r.onSelect = a.run;
    table.addRow(r);
  });
}

async function askUrl() {
  const a = new Alert();
  a.title = "読み込み元の URL";
  a.message = "Apps Script の「ウェブアプリ」の URL を貼り付けてください。URL はこの iPhone の Keychain に保存します。";
  a.addTextField("https://script.google.com/macros/s/…/exec",
    Keychain.contains(CFG.urlKey) ? Keychain.get(CFG.urlKey) : "");
  a.addAction("保存");
  a.addCancelAction("やめる");
  if ((await a.presentAlert()) !== 0) return false;
  const url = a.textFieldValue(0).trim();
  if (!/^https:\/\//.test(url)) return false;
  Keychain.set(CFG.urlKey, url);
  return true;
}

async function showApp() {
  if (CFG.source === "url" && !Keychain.contains(CFG.urlKey)) await askUrl();
  const table = new UITable();
  table.showSeparators = true;
  let loaded = await loadData();
  const preview = async function (family) {
    const w = loaded.data ? buildWidget(summarize(loaded.data, new Date()), family)
      : buildEmpty(loaded.error, family);
    if (family === "small") await w.presentSmall();
    else if (family === "large") await w.presentLarge();
    else await w.presentMedium();
  };
  const refresh = async function () {
    loaded = await loadData();
    fillTable(table, loaded, actions);
    table.reload();
  };
  const actions = [
    { title: "ウィジェットの見た目を確認（小）", run: function () { preview("small"); } },
    { title: "ウィジェットの見た目を確認（中）", run: function () { preview("medium"); } },
    { title: "ウィジェットの見た目を確認（大）", run: function () { preview("large"); } },
  ];
  if (CFG.source === "url") {
    actions.push({
      title: "読み込み元の URL を設定し直す",
      run: function () { askUrl().then(function (ok) { if (ok) refresh(); }); },
    });
  }
  fillTable(table, loaded, actions);
  const timer = new Timer();
  timer.timeInterval = CFG.appRefreshSec * 1000;
  timer.repeats = true;
  timer.schedule(function () { refresh(); });
  await table.present(true);
  timer.invalidate();
}

// ============================================================
// 実行
// ============================================================

async function main() {
  if (config.runsInApp) {
    await showApp();
  } else {
    const loaded = await loadData();
    const family = config.widgetFamily || "medium";
    const view = loaded.data ? summarize(loaded.data, new Date()) : null;
    Script.setWidget(view ? buildWidget(view, family) : buildEmpty(loaded.error, family));
    if (view && !config.runsInWidget && !config.runsInAccessoryWidget) {
      // ショートカットや Siri から呼んだときは、文章で返す
      Script.setShortcutOutput(view.limits.map(function (L) { return L.label + " " + L.pct + "%"; })
        .concat(["Claude Code 今日 " + fmtTok(view.code.today), "Gemini CLI 今日 " + fmtTok(view.gemini.today)])
        .join("、"));
    }
  }
  Script.complete();
}

// テストからは main を動かさず、関数だけを取り出す
if (typeof __AI_USAGE_TEST__ !== "undefined") {
  __AI_USAGE_TEST__.exports = {
    CFG, parseUsage, parseLocal, fmtTok, fmtReset, levelOf, summarizeDaily, summarize,
    loadData, buildWidget, buildEmpty, fillTable, main,
  };
} else {
  await main();
}
