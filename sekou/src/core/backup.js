// バックアップ（「保存」「全現場を保存」でファイルにすること）の知らせ：現場ごとに、最後にファイルにした時刻と、そのあと最初に変更した時刻を覚える
//   store.backup = { 現場の id: { at, since } }。現場ファイルには入れない（このブラウザの中だけ）
const rec = (store, id) => { store.backup = store.backup && typeof store.backup === 'object' ? store.backup : {}; return (store.backup[id] = store.backup[id] || { at: '', since: '' }); };
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function noteChange(store, id, now = new Date()) { const r = rec(store, id); if (!r.since) r.since = now.toISOString(); }
export function noteSaved(store, id, now = new Date()) {
  Object.assign(rec(store, id), { at: now.toISOString(), since: '' });
  const ids = new Set(store.sites.map(s => s.id));
  for (const k of Object.keys(store.backup)) if (!ids.has(k)) delete store.backup[k];
}
// limit：変更してから何日で知らせるか（0 なら知らせない）。days：変更してからの日数
export function backupState(store, id, now = new Date(), limit = 3) {
  const { at = '', since = '' } = store.backup?.[id] || {};
  const t = since ? new Date(since) : null, days = t && !Number.isNaN(+t) ? Math.max(0, Math.round((midnight(now) - midnight(t)) / 86400000)) : 0;
  return { at, since, days, alert: !!since && limit > 0 && days >= limit };
}
