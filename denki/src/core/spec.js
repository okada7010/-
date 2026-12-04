// 配線仕様書：項目と選択肢（番号は 1 から）、ページの描き方。
// 選択は project.spec（項目ID → 選んだ番号の配列）、補足は project.specNote。

const I = (id, label, options, multi = false) => ({ id, label, options, ...(multi ? { multi: true } : {}) });

export const SPEC_ITEMS = [
  // 左の列
  I('mainVolt', '主回路の電圧', ['AC220V60Hz', 'AC440V60Hz', 'AC220V50Hz', 'AC440V50Hz', 'AC100V60Hz']),
  I('ctrlVolt', '制御回路の電圧', ['AC110V60Hz', 'AC220V60Hz', 'AC24V', 'DC12V', 'DC24V', 'DC48V', 'DC100V', 'DC200V', 'AC100V60Hz', 'AC200V50Hz', 'DC5V'], true),
  I('colorMain', '電線色（主回路 R・S・T・E）', ['赤・白・青・緑', '赤・白・黒・緑黄', '黒・黒・黒・緑', '黄・黄・黄・緑', '赤・青・青・緑', '黄・―・黄・―']),
  I('colorCtrlAc', '電線色（制御 交流）', ['黄', '赤', '白', '青']),
  I('colorCtrlDc', '電線色（制御 直流）', ['黄', '赤', '赤(＋) 青(－)', '青(＋) 青(－)']),
  I('makerSpec', '電線メーカー指定', ['指定有', '指定無']),
  I('endCap', 'エンドキャップ', ['有', '無']),
  I('capMain', 'エンドキャップの色（主回路）', ['赤・白・青・緑', '赤・白・黒・緑黄', '黒・黒・黒・緑', '黄・黄・黄・緑', '無']),
  I('capCtrlAc', 'エンドキャップの色（制御 交流）', ['黄', '赤', '白', '青', 'マークチューブ']),
  I('capCtrlDc', 'エンドキャップの色（制御 直流）', ['黄', '赤', '赤(＋) 青(－)', 'マークチューブ']),
  I('markTube', 'マークチューブの向き', ['読み上げ（外向き）', '一方向']),
  I('wireMain', '電線種類（主回路）', ['IV', 'HIV', 'KIV']),
  I('wireCtrl', '電線種類（制御回路）', ['IV', 'HIV', 'KIV', 'KV'], true),
  I('shield', 'シールド配線', ['MVVS', 'その他', '無']),
  I('twist', 'ツイスト配線', ['KQE', 'その他', '無']),
  // 右の列
  I('twistShield', 'ツイストシールド配線', ['MVVS', 'その他', '無']),
  I('lugMain', '圧着端子（主回路）', ['丸形端子', 'Y型端子']),
  I('lugCtrl', '圧着端子（制御回路）', ['丸形端子', 'Y型端子']),
  I('marker', 'マーカー', ['焼付きプリント', 'Cマーカー']),
  I('plate', '銘板（白地 裏彫り 黒文字）貼付箇所', ['本体・ダクト・中板', '中板・ダクト']),
  I('duct', 'ダクト', ['一任', '指定']),
  I('doorRelay', '扉への中継', ['有', '無']),
  I('tbMaker', '端子台メーカー', ['IDEC', '日東工業', '東洋技研', 'その他']),
  I('tbCap', '端子台容量', ['15A以上', '20A以上', '30A以上']),
  I('tbCover', '端子台カバー', ['有', '無']),
  I('sizeCommon', '電線サイズ（コモン線）', ['2sq', '1.25sq', '0.75sq', '0.5sq']),
  I('sizeGeneral', '電線サイズ（一般線）', ['2sq', '1.25sq', '0.75sq', '0.5sq', '0.3sq']),
  I('sizeMain', '電線サイズ（主回路）', ['3.5sq以上', '2sq以上']),
  I('sizeEarth', '電線サイズ（アース）', ['3.5sq以上', '2sq以上'])
];
export const SPEC_LEFT = 15; // 左の列に並べる項目の数

// 文字の幅の見積もり（全角 1、半角 0.55）
export const textW = (s, h) => [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) < 0x100 ? 0.55 : 1), 0) * h;

const ROW_H = 9, LABEL_W = 46, TOP = 50;

export function specShapes(project) {
  const P = [];
  const line = (x1, y1, x2, y2, lw = 0.25) => P.push({ k: 'line', x1, y1, x2, y2, lw, layer: 'aux', color: 'k' });
  const text = (x, y, s, h, anchor = 'start') => { if (s !== '' && s != null) P.push({ k: 'text', x, y, s: String(s), h, rot: 0, anchor, layer: 'text', color: 'k' }); };
  text(210, 40, '配線仕様', 6, 'middle');
  const spec = project.spec || {}, note = project.specNote || {};
  const col = (items, x0, x1) => {
    const bottom = TOP + ROW_H * items.length;
    P.push({ k: 'rect', x: x0, y: TOP, w: x1 - x0, h: bottom - TOP, lw: 0.35, layer: 'aux', color: 'k' });
    line(x0 + LABEL_W, TOP, x0 + LABEL_W, bottom);
    items.forEach((item, r) => {
      const yc = TOP + ROW_H * r + ROW_H / 2;
      if (r) line(x0, TOP + ROW_H * r, x1, TOP + ROW_H * r);
      text(x0 + 1.5, yc, item.label, Math.min(2.5, (LABEL_W - 3) / (textW(item.label, 1) || 1)));
      const sel = new Set(Array.isArray(spec[item.id]) ? spec[item.id] : []);
      const nt = note[item.id] || '';
      const avail = x1 - (x0 + LABEL_W) - 4 - (nt ? textW(nt, 1.8) + 3 : 0);
      // 選択肢を並べる。入りきらなければ2段にし、それでも足りなければ字を小さくする
      const widths = h => item.options.map(o => 4.5 + textW(o, h) + 3.5);
      let h = 2.2, lines;
      for (;;) {
        const w = widths(h);
        const total = w.reduce((a, b) => a + b, 0);
        if (total <= avail) { lines = [item.options.map((_, i) => i)]; break; }
        lines = [[], []];
        let acc = 0;
        w.forEach((v, i) => { if (acc + v <= avail && !lines[1].length) { lines[0].push(i); acc += v; } else lines[1].push(i); });
        if (lines[1].reduce((a, i) => a + w[i], 0) <= avail || h <= 1.3) break;
        h -= 0.15;
      }
      lines.forEach((idxs, li) => {
        const y = lines.length === 1 ? yc : yc + (li ? 2.2 : -2.2);
        let x = x0 + LABEL_W + 2;
        const w = widths(h);
        for (const i of idxs) {
          text(x + 2, y, i + 1, h, 'middle');
          if (sel.has(i + 1)) P.push({ k: 'circle', cx: x + 2, cy: y, r: 2, layer: 'text', color: 'k' });
          text(x + 4.5, y, item.options[i], h);
          x += w[i];
        }
      });
      if (nt) text(x1 - 1.5, yc, nt, 1.8, 'end');
    });
  };
  col(SPEC_ITEMS.slice(0, SPEC_LEFT), 30, 205);
  col(SPEC_ITEMS.slice(SPEC_LEFT), 215, 390);
  return P;
}
