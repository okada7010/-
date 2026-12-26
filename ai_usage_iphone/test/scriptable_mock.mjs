// Scriptable の API の代わり（テスト用）。画面の部品を、ただのデータの木として記録する。
// 本物の Scriptable の描画とは一致しない。呼び出しの流れと、組み上がった中身を確かめるためのもの。
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT_PATH = path.join(HERE, "..", "ai_usage_widget.js");
export const OPEN_SCRIPT_PATH = path.join(HERE, "..", "ai_usage_open.js");

class Color { constructor(hex, alpha) { this.hex = hex; this.alpha = alpha === undefined ? 1 : alpha; } }
class Size { constructor(w, h) { this.width = w; this.height = h; } }
class Point { constructor(x, y) { this.x = x; this.y = y; } }
class Rect { constructor(x, y, w, h) { this.x = x; this.y = y; this.width = w; this.height = h; } }

const Font = {};
for (const [name, weight] of [["systemFont", 400], ["mediumSystemFont", 500],
  ["semiboldSystemFont", 600], ["boldSystemFont", 700]]) {
  Font[name] = (size) => ({ size, weight });
}

class Path {
  constructor() { this.cmds = []; }
  addRoundedRect(r, cw, ch) { this.cmds.push({ op: "rrect", r, rad: Math.min(cw, ch) }); }
  addRect(r) { this.cmds.push({ op: "rect", r }); }
}

class DrawContext {
  constructor() { this.size = new Size(0, 0); this.cmds = []; this.align = "left"; }
  addPath(p) { this.path = p; }
  setFillColor(c) { this.fill = c; }
  fillPath() { this.cmds.push({ op: "path", path: this.path.cmds, color: this.fill }); }
  fillRect(r) { this.cmds.push({ op: "path", path: [{ op: "rect", r }], color: this.fill }); }
  setFont(f) { this.font = f; }
  setTextColor(c) { this.textColor = c; }
  setTextAlignedCenter() { this.align = "center"; }
  drawTextInRect(text, r) {
    this.cmds.push({ op: "text", text, r, font: this.font, color: this.textColor, align: this.align });
  }
  getImage() { return { kind: "drawing", size: this.size, cmds: this.cmds }; }
}

class Node {
  constructor(type) { this.type = type; this.children = []; }
  add(child) { this.children.push(child); return child; }
  addText(text) { return this.add(Object.assign(new Leaf("text"), { text })); }
  addImage(image) { return this.add(Object.assign(new Leaf("image"), { image })); }
  addSpacer(length) { return this.add(Object.assign(new Leaf("spacer"), { length: length ?? null })); }
  addStack() { return this.add(new Stack()); }
  setPadding(t, l, b, r) { this.padding = [t, l, b, r]; }
}
class Leaf {
  constructor(type) { this.type = type; }
  rightAligned() { this.align = "right"; }
}
class Stack extends Node {
  constructor() { super("stack"); this.dir = "h"; this.alignContent = "top"; }
  layoutHorizontally() { this.dir = "h"; }
  layoutVertically() { this.dir = "v"; }
  topAlignContent() { this.alignContent = "top"; }
  centerAlignContent() { this.alignContent = "center"; }
  bottomAlignContent() { this.alignContent = "bottom"; }
}
class ListWidget extends Node {
  constructor() { super("widget"); this.dir = "v"; }
  async presentSmall() { this.presented = "small"; }
  async presentMedium() { this.presented = "medium"; }
  async presentLarge() { this.presented = "large"; }
}

class UITableRow {
  constructor() { this.cells = []; }
  addText(title, subtitle) {
    const c = Object.assign(new Leaf("cell"), { title: title || "", subtitle: subtitle || "" });
    this.cells.push(c);
    return c;
  }
}

/** テスト 1 回分の環境を作る。opt で読み込み元の中身や画面の種類を決める */
export function makeEnv(opt = {}) {
  const files = new Map(Object.entries(opt.files || {}));    // この iPhone の中
  const icloud = new Map(Object.entries(opt.icloud || {}));  // iCloud Drive
  const keychain = new Map(Object.entries(opt.keychain || {}));
  const out = { widget: null, shortcut: null, tables: [], timers: [], alerts: [], requests: [], opened: [] };

  const fmOf = (store, root, isCloud) => ({
    joinPath: (a, b) => a + "/" + b,
    cacheDirectory: () => root + "/cache",
    documentsDirectory: () => root + "/docs",
    fileExists: (p) => store.has(p),
    readString: (p) => {
      if (!store.has(p)) throw new Error("no file " + p);
      return store.get(p);
    },
    writeString: (p, s) => { store.set(p, s); },
    downloadFileFromiCloud: async () => {},
    bookmarkExists: (n) => !isCloud && !!(opt.bookmarks && n in opt.bookmarks),
    bookmarkedPath: (n) => opt.bookmarks[n],
  });

  class Request {
    constructor(url) { this.url = url; out.requests.push(this); }
    async loadString() {
      if (opt.requestError) throw new Error(opt.requestError);
      this.response = { statusCode: opt.status || 200 };
      return opt.body ?? "";
    }
  }
  class UITable {
    constructor() { this.rows = []; this.reloads = 0; out.tables.push(this); }
    addRow(r) { this.rows.push(r); }
    removeAllRows() { this.rows = []; }
    reload() { this.reloads++; }
    async present() { if (opt.onPresent) await opt.onPresent(out); }
  }
  class Timer {
    constructor() { out.timers.push(this); }
    schedule(fn) { this.fn = fn; }
    invalidate() { this.stopped = true; }
  }
  class Alert {
    constructor() { this.fields = []; this.actions = []; out.alerts.push(this); }
    addTextField(ph, text) { this.fields.push(text || ""); }
    addAction(t) { this.actions.push(t); }
    addCancelAction(t) { this.cancel = t; }
    async presentAlert() { return opt.alertAnswer === undefined ? -1 : 0; }
    async presentSheet() { return opt.sheetAnswer === undefined ? -1 : opt.sheetAnswer; }
    textFieldValue() { return opt.alertAnswer || ""; }
  }

  const ctx = {
    Color, Size, Point, Rect, Font, Path, DrawContext, ListWidget, UITable, UITableRow, Timer, Alert, Request,
    SFSymbol: { named: (name) => ({ image: { kind: "symbol", name }, applyFont() {} }) },
    FileManager: {
      local: () => fmOf(files, "/local", false),
      iCloud: () => {
        if (opt.noICloud) throw new Error("iCloud is not available");
        return fmOf(icloud, "/icloud", true);
      },
    },
    Keychain: {
      contains: (k) => keychain.has(k),
      get: (k) => keychain.get(k),
      set: (k, v) => { keychain.set(k, v); },
    },
    Device: {
      isPad: () => false,
      screenSize: () => new Size(opt.screenW || 390, 844),
    },
    config: Object.assign({
      runsInApp: false, runsInWidget: true, runsInAccessoryWidget: false, widgetFamily: "medium",
    }, opt.config || {}),
    Safari: { open: (url) => { out.opened.push(url); } },
    args: { widgetParameter: opt.param === undefined ? null : opt.param },
    Script: {
      setWidget: (w) => { out.widget = w; },
      setShortcutOutput: (v) => { out.shortcut = v; },
      complete: () => { out.completed = true; },
    },
    console, Date: opt.Date || Date, JSON, Math, Number, String, Array, Object, Error, RegExp, isNaN, Promise,
    __AI_USAGE_TEST__: opt.run ? undefined : {},
  };
  if (opt.run) delete ctx.__AI_USAGE_TEST__;
  return { ctx, out, files, icloud, keychain };
}

/** スクリプトを読み込む。opt.run が真なら main まで動かし、偽なら関数だけ取り出す */
export async function load(opt = {}) {
  const env = makeEnv(opt);
  const src = fs.readFileSync(opt.script || SCRIPT_PATH, "utf8");
  // Scriptable はファイル全体を async の中で動かす（一番外で await が使える）
  const wrapped = "(async () => {\n" + src + "\n})()";
  await vm.runInNewContext(wrapped, env.ctx, { filename: path.basename(opt.script || SCRIPT_PATH) });
  return Object.assign(env, { api: opt.run ? null : env.ctx.__AI_USAGE_TEST__.exports });
}

/** 木の中の文字をすべて集める（確認用） */
export function texts(node, acc = []) {
  if (!node) return acc;
  if (node.type === "text") acc.push(node.text);
  for (const c of node.children || []) texts(c, acc);
  return acc;
}

/** 決まった時刻を返す Date（テストで「今」を固定する） */
export function fixedDate(iso) {
  const fixed = new Date(iso).getTime();
  return class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(fixed); }
    static now() { return fixed; }
  };
}

/** PC の集計プログラムが出す形の見本 */
export function sample(over = {}) {
  const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
  const cc = [820000, 1450000, 310000, 0, 2240000, 1730000, 1260000];
  const gm = [0, 120000, 0, 40000, 260000, 90000, 340000];
  return Object.assign({
    updated: "2026-12-26 14:32:10",
    claude: {
      limits: [
        { key: "five_hour", label: "5時間枠", pct: 42.0, resets_at: "2026-12-26T19:30:00+09:00" },
        { key: "seven_day", label: "週間（全モデル）", pct: 18.4, resets_at: "2026-12-29T09:00:00+09:00" },
        { key: "seven_day_opus", label: "週間（Opus）", pct: 73.0, resets_at: "2026-12-29T09:00:00+09:00" },
      ],
      daily: days.map((d, i) => ({ date: d, in: Math.round(cc[i] * 0.3), out: Math.round(cc[i] * 0.7), cache: 5e6 })),
      files: 12,
      stats: {},
    },
    gemini: {
      daily: days.map((d, i) => ({ date: d, in: Math.round(gm[i] * 0.6), out: Math.round(gm[i] * 0.4), cache: 0 })),
      sources: ["会話記録 3件"],
    },
  }, over);
}
