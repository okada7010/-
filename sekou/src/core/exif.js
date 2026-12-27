// 写真（JPEG）の撮影日時を、Exif から読む。返す値：'2026-12-26T16:40'。無い・読めないときは ''
export function exifDate(u8) {
  try {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (v.getUint16(0) !== 0xffd8) return '';
    // 区切り（マーカー）を順に見て、APP1（Exif）を探す。絵の本体（FFDA）まで来たら、無い
    for (let p = 2; p + 4 <= v.byteLength;) {
      const m = v.getUint16(p), len = v.getUint16(p + 2);
      if ((m & 0xff00) !== 0xff00 || m === 0xffda || len < 2) return '';
      if (m === 0xffe1 && v.getUint32(p + 4) === 0x45786966) return fromTiff(v, p + 10);
      p += 2 + len;
    }
  } catch { /* 途中で切れている・壊れている */ }
  return '';
}
function fromTiff(v, base) {
  const le = v.getUint16(base) === 0x4949, u16 = o => v.getUint16(base + o, le), u32 = o => v.getUint32(base + o, le);
  // 1つの表（IFD）から、欲しい番号の値の場所を探す
  const find = (dir, tag) => { for (let k = 0, n = u16(dir); k < n; k++) { const o = dir + 2 + k * 12; if (u16(o) === tag) return u32(o + 8); } return 0; };
  const top = u32(4), sub = find(top, 0x8769);                      // 0x8769：撮影の情報の表　0x9003：撮影日時　0x0132：ファイルの日時（撮影日時が無いとき）
  const at = (sub && find(sub, 0x9003)) || find(top, 0x0132);
  if (!at) return '';
  let s = '';
  for (let k = 0; k < 19; k++) s += String.fromCharCode(v.getUint8(base + at + k));
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(s);
  return m && +m[1] > 1980 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : '';
}
