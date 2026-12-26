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
    const c = enc(`q ${num(p.iw)} 0 0 ${num(p.ih)} ${num(p.x)} ${num(p.h - p.y - p.ih)} cm /Im0 Do Q`);
    obj(a + 1, `<< /Length ${c.length} >>`, c);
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
