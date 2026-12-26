// 画像（JPEG）を1ページに1枚ずつ置いた PDF を作る（外部ライブラリなし）。
//   pages: [{ w, h（ページの大きさ・pt）, x, y, iw, ih（画像を置く位置と大きさ・pt。y は上からの距離）, jpeg: Uint8Array, pw, ph（画像のピクセル数） }]
//   文字は画像の中にある（PDF の中の文字として選ぶ・検索することはできない）
const enc = s => new TextEncoder().encode(s);
const num = v => String(Math.round(v * 100) / 100);
// PDF の文字（題など）：UTF-16BE を 16 進で書く
const hexText = s => { let o = 'FEFF'; for (const ch of String(s ?? '')) { for (let k = 0; k < ch.length; k++) o += ch.charCodeAt(k).toString(16).toUpperCase().padStart(4, '0'); } return `<${o}>`; };

export function imagesToPdf(pages, { title = '' } = {}) {
  if (!pages?.length) throw new Error('PDF にするページがありません。');
  const parts = [], offs = [];
  let len = 0;
  const push = b => { const u = typeof b === 'string' ? enc(b) : b; parts.push(u); len += u.length; };
  const obj = (n, body, stream) => {
    offs[n] = len;
    push(`${n} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A])); // 「%PDF-1.4」と、バイナリが入っている印
  const n = pages.length, first = 4;                       // 1 カタログ　2 ページの一覧　3 文書の情報　4〜 ページごとに3つ（ページ・中身・画像）
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, k) => `${first + k * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${hexText(title)} /Producer ${hexText('施工管理資料ツール')} >>`);
  pages.forEach((p, k) => {
    const a = first + k * 3;
    obj(a, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Resources << /XObject << /Im0 ${a + 2} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${a + 1} 0 R >>`);
    const c = p.content || enc(pageContent(p));
    obj(a + 1, `<< ${p.content && p.flate ? '/Filter /FlateDecode ' : ''}/Length ${c.length} >>`, c);
    obj(a + 2, `<< /Type /XObject /Subtype /Image /Width ${p.pw} /Height ${p.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const total = first + n * 3, xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let k = 1; k < total; k++) x += `${String(offs[k]).padStart(10, '0')} 00000 n \n`;
  push(`${x}trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const u of parts) { out.set(u, at); at += u.length; }
  return out;
}

// 1ページの中身：画像を置き、その上に罫線を「塗りの長方形」で描く。
//   rects：[[x, y, w, h, 色(0xRRGGBB)], …]（pt。x・y はページの左上から）
//   罫線を絵の中に入れると、PDF を見る倍率によって、線ごとに太さ・濃さが変わる（絵を縮めるときに、にじむ）。長方形で描けば、どの倍率でも、印刷でも、同じ太さで出る。
//   長方形は、1本ずつ塗る（まとめて塗ると、PDF を表示するソフトが「長方形」と見なさず、にじませる）
const MIN_LINE = 0.4; // これより細い線（縮めた帳票）は、この太さにする（pt）
const n3 = v => String(Math.round(v * 1000) / 1000);
export function pageContent(p, rects = []) {
  let out = `q ${num(p.iw)} 0 0 ${num(p.ih)} ${num(p.x)} ${num(p.h - p.y - p.ih)} cm /Im0 Do Q`;
  if (!rects.length) return out;
  out += '\n';
  let color = -1;
  for (const [x0, y0, w0, h0, rgb] of [...rects].sort((a, b) => a[4] - b[4])) {
    let x = x0, y = y0, w = w0, h = h0;
    if (h < MIN_LINE && w > h * 3) { y -= (MIN_LINE - h) / 2; h = MIN_LINE; }
    else if (w < MIN_LINE && h > w * 3) { x -= (MIN_LINE - w) / 2; w = MIN_LINE; }
    if (rgb !== color) { color = rgb; out += `${n3((rgb >> 16 & 255) / 255)} ${n3((rgb >> 8 & 255) / 255)} ${n3((rgb & 255) / 255)} rg\n`; }
    out += `${num(x)} ${num(p.h - y - h)} ${num(w)} ${num(h)} re f\n`;
  }
  return out;
}

// 罫線だけを描いた絵（RGBA。罫線のない所は透明）から、同じ色の長方形を取り出す。
//   返す値：[[x, y, w, h, 色], …]（ピクセル）。近い色は、同じ色にまとめる（にじみで少し違う色になった所を、別の長方形にしない）
//   max 個を超えたら null（罫線でないものまで拾っている。呼ぶ側は、絵のままにする）
export function traceRects(data, w, h, { alpha = 128, max = 60000, near = 3 } = {}) {
  // 近い色（にじみで ±3 ほど違う色）は、先に出てきた色にそろえる
  const palette = [], seen = new Map();
  const snap = (r, g, b) => {
    const raw = r << 16 | g << 8 | b;
    let c = seen.get(raw);
    if (c === undefined) {
      c = palette.find(p => Math.abs((p >> 16 & 255) - r) <= near && Math.abs((p >> 8 & 255) - g) <= near && Math.abs((p & 255) - b) <= near);
      if (c === undefined) { c = raw; palette.push(c); }
      seen.set(raw, c);
    }
    return c;
  };
  const rects = [];
  let prev = new Map();
  for (let y = 0; y < h; y++) {
    const cur = new Map();
    let x = 0;
    while (x < w) {
      let k = (y * w + x) * 4;
      if (data[k + 3] < alpha) { x++; continue; }
      const rgb = snap(data[k], data[k + 1], data[k + 2]);
      const x0 = x;
      for (x++; x < w; x++) { k += 4; if (data[k + 3] < alpha || snap(data[k], data[k + 1], data[k + 2]) !== rgb) break; }
      const key = `${x0},${x},${rgb}`;
      let r = prev.get(key);
      if (r) r[3]++;
      else { r = [x0, y, x - x0, 1, rgb]; rects.push(r); if (rects.length > max) return null; }
      cur.set(key, r);
    }
    prev = cur;
  }
  return rects;
}

// ページの切れ目を決める。ひとまとまり（1つの欄・1枠）の途中では、できるだけ切らない。
//   total：全体の高さ　page：1ページに入る高さ　cuts：まとまりの境目（ここで切る）　forced：必ず切る位置（改ページ）
//   fine：まとまりの中の境目（表の行・文の行）。まとまりが1ページより長くて、境目で切れないときだけ使う
//   返す値：[[開始, 終了], …]。どの境目もない長いかたまりは、ページの高さで切る
export function pageSlices(total, page, cuts = [], forced = [], fine = []) {
  const norm = a => [...new Set(a.map(Math.round))].filter(y => y > 0 && y < total).sort((a, b) => a - b);
  const ok = norm(cuts), sub = norm(fine);
  const must = [...new Set(forced.map(Math.round))].filter(y => y > 0 && y < total).sort((a, b) => a - b);
  const out = [];
  let y0 = 0;
  while (total - y0 > 0.5) {
    const limit = Math.min(total, y0 + page, must.find(y => y > y0) ?? Infinity);
    let y1 = limit;
    if (limit < total && !must.includes(limit)) {
      let c = ok.filter(y => y > y0 && y <= limit).pop();
      // ページの上のほう（1/4 まで）で切るのは、次のまとまりが1ページに入るときだけ（入らないなら、どのみち途中で切るので、ほとんど空のページは作らない）
      if (c !== undefined && c - y0 < page * 0.25 && (ok.find(y => y > c) ?? total) - c > page) c = undefined;
      if (c === undefined) c = sub.filter(y => y > y0 + page * 0.25 && y <= limit).pop();
      if (c !== undefined) y1 = c;
    }
    out.push([y0, y1]);
    y0 = y1;
  }
  return out;
}
