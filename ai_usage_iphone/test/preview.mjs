// ウィジェットの見本を PC 上で描いて、画像にする（node test/preview.mjs [出力先.png] [開くウィジェットの出力先.png]）
// Scriptable の代わりの部品（scriptable_mock.mjs）が記録した中身を、ブラウザで並べ直しているだけなので、
// 文字の幅や間隔は実機と少し違う。配置の崩れや、はみ出しの見当をつけるためのもの。
process.env.TZ = "Asia/Tokyo";
import path from "node:path";
import { createRequire } from "node:module";
import { load, fixedDate, sample, OPEN_SCRIPT_PATH } from "./scriptable_mock.mjs";

const NOW = "2026-12-26T14:35:00+09:00";
const out = path.resolve(process.argv[2] || "preview.png");
const outOpen = path.resolve(process.argv[3] || "preview_open.png");

async function tree(data, family, now) {
  const r = await load({ Date: fixedDate(now || NOW) });
  const view = r.api.summarize(data, new Date(now || NOW));
  return JSON.parse(JSON.stringify(r.api.buildWidget(view, family)));
}

const busy = sample();
busy.claude.limits[0].pct = 93;
busy.claude.limits[1].pct = 71;
const noGemini = sample();
noGemini.gemini = { daily: [], sources: [] };

const cases = [
  { title: "小", family: "small", tree: await tree(sample(), "small") },
  { title: "小（残りわずか）", family: "small", tree: await tree(busy, "small") },
  { title: "中", family: "medium", tree: await tree(sample(), "medium") },
  { title: "中（PC が止まっているとき）", family: "medium", tree: await tree(noGemini, "medium", "2026-12-26T18:00:00+09:00") },
  { title: "大", family: "large", tree: await tree(busy, "large") },
];

async function openTree(family, param) {
  const r = await load({ script: OPEN_SCRIPT_PATH });
  return JSON.parse(JSON.stringify(r.api.buildWidget(family, param)));
}
const openCases = [
  { title: "中（ボタンをタップすると、それぞれのページが開く）", family: "medium", tree: await openTree("medium") },
  { title: "小（Parameter：claude）", family: "small", tree: await openTree("small", "claude") },
  { title: "小（Parameter：gemini）", family: "small", tree: await openTree("small", "gemini") },
];

const page = (cases) => `<!doctype html><meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #0b0b0b; font-family: -apple-system, "Hiragino Sans", "Noto Sans CJK JP", sans-serif; }
  .grid { padding: 8px 0 0; display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; width: 760px; }
  .case p { margin: 0 0 8px; color: #9c9c9c; font-size: 12px; }
  .widget { box-sizing: border-box; border-radius: 22px; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start; }
  .stack { display: flex; flex: none; }
  .text { white-space: nowrap; flex: none; line-height: 1.2; }
</style>
<div class="grid" id="grid"></div>
<script>
const SIZES = { small: [158, 158], medium: [338, 158], large: [338, 354] };
const cases = ${JSON.stringify(cases)};
const rgba = (c) => {
  const n = parseInt(c.hex.slice(1), 16);
  return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + c.alpha + ")";
};
function drawing(node) {
  const img = node.image, w = node.imageSize.width, h = node.imageSize.height;
  const cv = document.createElement("canvas");
  cv.width = w * 2; cv.height = h * 2;
  cv.style.cssText = "width:" + w + "px;height:" + h + "px;flex:none";
  const g = cv.getContext("2d");
  g.scale(2 * w / img.size.width, 2 * h / img.size.height);
  for (const c of img.cmds) {
    if (c.op === "path") {
      g.fillStyle = rgba(c.color);
      g.beginPath();
      for (const p of c.path) {
        if (p.op === "rrect") g.roundRect(p.r.x, p.r.y, p.r.width, p.r.height, p.rad);
        else g.rect(p.r.x, p.r.y, p.r.width, p.r.height);
      }
      g.fill();
    } else if (c.op === "text") {
      g.fillStyle = rgba(c.color);
      g.font = c.font.weight + " " + c.font.size + "px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "top";
      g.fillText(c.text, c.r.x + c.r.width / 2, c.r.y + 1);
    }
  }
  return cv;
}
function symbol(node) {
  const s = node.imageSize.width;
  const el = document.createElement("div");
  if (node.image.name.indexOf("arrow") === 0) {
    el.style.cssText = "flex:none;width:" + s + "px;height:" + s + "px;font-size:" + (s + 1) + "px;line-height:" + s
      + "px;text-align:center;color:" + rgba(node.tintColor);
    el.textContent = "↗";
    return el;
  }
  const tri = node.image.name.indexOf("triangle") >= 0;
  el.style.cssText = "flex:none;width:" + s + "px;height:" + s + "px;font-size:" + (s - 3) + "px;line-height:" + s
    + "px;text-align:center;font-weight:700;color:#191919;background:" + rgba(node.tintColor) + ";"
    + (tri ? "clip-path:polygon(50% 0,100% 100%,0 100%)" : "border-radius:50%");
  el.textContent = "!";
  return el;
}
function render(node, parentDir) {
  if (node.type === "text") {
    const el = document.createElement("div");
    el.className = "text";
    el.textContent = node.text;
    el.style.fontSize = node.font.size + "px";
    el.style.fontWeight = node.font.weight;
    el.style.color = rgba(node.textColor);
    return el;
  }
  if (node.type === "spacer") {
    const el = document.createElement("div");
    if (node.length === null) el.style.flex = "1 1 0";
    else el.style.cssText = "flex:none;" + (parentDir === "h" ? "width:" : "height:") + node.length + "px";
    return el;
  }
  if (node.type === "image") return node.image.kind === "symbol" ? symbol(node) : drawing(node);
  const el = document.createElement("div");
  el.className = "stack";
  el.style.flexDirection = node.dir === "h" ? "row" : "column";
  el.style.alignItems = node.dir === "v" ? "flex-start"
    : { top: "flex-start", center: "center", bottom: "flex-end" }[node.alignContent];
  el.style.boxSizing = "border-box";
  if (node.size && node.size.width) el.style.width = node.size.width + "px";
  if (node.size && node.size.height) el.style.height = node.size.height + "px";
  if (node.backgroundColor) el.style.background = rgba(node.backgroundColor);
  if (node.cornerRadius) el.style.borderRadius = node.cornerRadius + "px";
  if (node.padding) el.style.padding = node.padding[0] + "px " + node.padding[3] + "px " + node.padding[2] + "px " + node.padding[1] + "px";
  for (const c of node.children) el.appendChild(render(c, node.dir));
  return el;
}
for (const c of cases) {
  const box = document.createElement("div");
  box.className = "case";
  const p = document.createElement("p");
  p.textContent = c.title;
  const w = document.createElement("div");
  w.className = "widget";
  const [ww, hh] = SIZES[c.family];
  const pad = c.tree.padding;
  w.style.cssText = "width:" + ww + "px;height:" + hh + "px;background:" + rgba(c.tree.backgroundColor)
    + ";padding:" + pad[0] + "px " + pad[3] + "px " + pad[2] + "px " + pad[1] + "px";
  for (const ch of c.tree.children) w.appendChild(render(ch, "v"));
  box.append(p, w);
  document.getElementById("grid").appendChild(box);
  // はみ出しの確認：中身が枠より大きければ、題名に印を付ける
  if (w.scrollHeight > w.clientHeight + 1 || w.scrollWidth > w.clientWidth + 1) p.textContent += "  ※はみ出し";
}
</script>`;

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch();
for (const [list, file] of [[cases, out], [openCases, outOpen]]) {
  const tab = await browser.newPage({ deviceScaleFactor: 2 });
  await tab.setContent(page(list));
  const overflow = await tab.$$eval(".case p", (ps) => ps.map((p) => p.textContent).filter((t) => t.includes("はみ出し")));
  await tab.locator("#grid").screenshot({ path: file });
  await tab.close();
  console.log("書き出しました:", file);
  if (overflow.length) {
    console.log("はみ出しあり:", overflow.join(" / "));
    process.exitCode = 1;
  }
}
await browser.close();
