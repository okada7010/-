// Shift_JIS（Windows の CP932）への変換。ブラウザは UTF-8 しか書き出せないため、
// TextDecoder('shift_jis') で全部の文字を一度だけ復号して、逆引きの表を作る。
let table = null;

function build() {
  table = new Map();
  const dec = new TextDecoder('shift_jis');
  for (let b = 0xa1; b <= 0xdf; b++) table.set(dec.decode(new Uint8Array([b])), [b]);   // 半角カナ
  const leads = [];
  for (let b = 0x81; b <= 0x9f; b++) leads.push(b);
  for (let b = 0xe0; b <= 0xfc; b++) leads.push(b);
  for (const l of leads) {
    for (let t = 0x40; t <= 0xfc; t++) {
      if (t === 0x7f) continue;
      const ch = dec.decode(new Uint8Array([l, t]));
      if (ch.length === 1 && ch !== '�' && !table.has(ch)) table.set(ch, [l, t]);
    }
  }
}

// Shift_JIS に無い文字を、Windows と同じく近い全角の文字に置き換える
const FALLBACK = { '〜': '～', '−': '－', '‖': '∥', '¥': '￥', '‾': '￣', '—': '―', '¢': '￠', '£': '￡', '¬': '￢' };

export function encodeSjis(str) {
  if (!table) build();
  const out = [];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c < 0x80) { out.push(c); continue; }
    const b = table.get(ch) || table.get(FALLBACK[ch]);
    if (b) out.push(...b); else out.push(0x3f);
  }
  return Uint8Array.from(out);
}
