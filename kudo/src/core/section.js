// 断面の性質（mm）。すみの丸みは入れない（形鋼では、少し小さめ＝安全側に出る）
export const SHAPES = [['H', 'H形鋼'], ['C', '溝形鋼'], ['S', '角パイプ'], ['P', '丸パイプ'], ['F', '平鋼・角材']];

// 長方形を重ねた断面：[幅, 高さ, 下からの位置]
export function stack(rects) {
  const A = rects.reduce((s, [b, h]) => s + b * h, 0), y = rects.reduce((s, [b, h, y0]) => s + b * h * (y0 + h / 2), 0) / A;
  const I = rects.reduce((s, [b, h, y0]) => s + b * h ** 3 / 12 + b * h * (y0 + h / 2 - y) ** 2, 0), top = Math.max(...rects.map(([, h, y0]) => y0 + h)), low = Math.min(...rects.map(r => r[2]));
  return { A, I, y, Z: I / Math.max(top - y, y - low) };
}
// holes：フランジ1枚あたりの穴 { d, n }（曲げの断面から引く）
export function section(shape, H, B, t1, t2, holes) {
  if (shape === 'P') {
    const d = H - 2 * t1;
    if (d < 0) throw new Error('肉厚：外径の半分より小さい値を入れてください');
    const I = Math.PI * (H ** 4 - d ** 4) / 64, A = Math.PI * (H * H - d * d) / 4;
    return { A, I, Z: 2 * I / H, Imin: I, Aw: A / 2 };
  }
  if (shape === 'F') return { A: B * H, I: B * H ** 3 / 12, Z: B * H * H / 6, Imin: Math.min(B * H ** 3, H * B ** 3) / 12, Aw: B * H * 2 / 3 };
  const tf = shape === 'S' ? t1 : t2, hw = H - 2 * tf, webs = shape === 'S' ? 2 : 1;
  if (hw <= 0 || webs * t1 >= B) throw new Error('板厚：高さ・幅に対して、大きすぎます');
  const gross = (B * H ** 3 - (B - webs * t1) * hw ** 3) / 12, A = 2 * B * tf + webs * hw * t1;
  const cut = holes?.n ? holes.n * holes.d : 0;
  if (cut >= B) throw new Error('フランジの穴：幅より大きくなっています');
  const I = gross - 2 * cut * tf * ((H - tf) / 2) ** 2;
  let Imin;
  if (shape === 'H') Imin = (2 * tf * B ** 3 + hw * t1 ** 3) / 12;
  else if (shape === 'S') Imin = (H * B ** 3 - hw * (B - 2 * t1) ** 3) / 12;
  else { const x = (2 * B * tf * B / 2 + hw * t1 * t1 / 2) / A; Imin = .85 * (2 * (tf * B ** 3 / 12 + B * tf * (B / 2 - x) ** 2) + hw * t1 ** 3 / 12 + hw * t1 * (t1 / 2 - x) ** 2); }   // フランジの先細りの分、表の値より大きくなるので 0.85 倍
  return { A, I, Ig: gross, Z: 2 * I / H, Imin: Math.min(Imin, gross), Aw: webs * hw * t1 };
}
