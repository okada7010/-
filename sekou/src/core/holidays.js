// 国民の祝日（いまの法律の決まりで計算する。2022年以降の暦に合う）
// 春分・秋分は、1980〜2099年に使える略算式。振替休日・国民の休日も入れる
const p2 = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const nthMonday = (y, m, n) => 1 + ((8 - dow(y, m, 1)) % 7) + (n - 1) * 7;
const next = d => { const t = new Date(Date.parse(d + 'T00:00:00Z') + 86400000); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };

const cache = new Map();

// その年の祝日：[{date, name}]（日付順）
export function holidaysOfYear(y) {
  if (cache.has(y)) return cache.get(y);
  const leap = Math.floor((y - 1980) / 4);
  const shunbun = Math.floor(20.8431 + 0.242194 * (y - 1980) - leap);
  const shubun = Math.floor(23.2488 + 0.242194 * (y - 1980) - leap);
  const base = new Map([
    [iso(y, 1, 1), '元日'], [iso(y, 1, nthMonday(y, 1, 2)), '成人の日'], [iso(y, 2, 11), '建国記念の日'], [iso(y, 2, 23), '天皇誕生日'],
    [iso(y, 3, shunbun), '春分の日'], [iso(y, 4, 29), '昭和の日'], [iso(y, 5, 3), '憲法記念日'], [iso(y, 5, 4), 'みどりの日'], [iso(y, 5, 5), 'こどもの日'],
    [iso(y, 7, nthMonday(y, 7, 3)), '海の日'], [iso(y, 8, 11), '山の日'], [iso(y, 9, nthMonday(y, 9, 3)), '敬老の日'], [iso(y, 9, shubun), '秋分の日'],
    [iso(y, 10, nthMonday(y, 10, 2)), 'スポーツの日'], [iso(y, 11, 3), '文化の日'], [iso(y, 11, 23), '勤労感謝の日']
  ]);
  const all = new Map(base);
  // 振替休日：祝日が日曜なら、そのあとの、祝日でない最初の日
  for (const d of base.keys()) {
    const [yy, mm, dd] = d.split('-').map(Number);
    if (dow(yy, mm, dd) !== 0) continue;
    let n = next(d);
    while (base.has(n)) n = next(n);
    all.set(n, '振替休日');
  }
  // 国民の休日：前の日と次の日が祝日の、平日
  for (const d of base.keys()) {
    const mid = next(d), after = next(mid);
    const [yy, mm, dd] = mid.split('-').map(Number);
    if (base.has(after) && !all.has(mid) && dow(yy, mm, dd) !== 0) all.set(mid, '国民の休日');
  }
  const out = [...all].map(([date, name]) => ({ date, name })).sort((a, b) => a.date.localeCompare(b.date));
  cache.set(y, out);
  return out;
}

// 祝日の名前。祝日でなければ ''
export function holidayName(d) {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(d || '');
  if (!m) return '';
  return holidaysOfYear(+m[1]).find(h => h.date === d)?.name || '';
}
