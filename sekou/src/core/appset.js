// 「全現場を保存」に入れる、現場ではないもの（送信者・署名・メールの開き方・ZAC の URL・画面の設定）
import { zacUrl } from './zac.js';

const OK = { sender: v => typeof v === 'string' && v.trim(), sign: v => typeof v === 'string' && v.trim(), mailLong: v => ['eml', 'paste'].includes(v), zacUrl: v => typeof v === 'string' && zacUrl(v) };
export const appOf = (store, prefs) => ({ ...Object.fromEntries(Object.keys(OK).filter(k => OK[k](store[k])).map(k => [k, store[k]])), prefs });

// 読んだ設定を、いま空の所だけに入れる（この PC で決めたものは、替えない）。返す値：入れた数
export function fillApp(store, app) {
  const ks = Object.keys(OK).filter(k => !store[k] && OK[k](app?.[k]));
  for (const k of ks) store[k] = app[k].trim();
  return ks.length;
}
