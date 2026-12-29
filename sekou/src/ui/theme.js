// 画面の設定を、画面に当てる（色は style.css が、html の data-theme・data-tone・data-bg を見て替える）。このブラウザに覚えておく
import { PREF_KEY, ZOOM, readPrefs } from '../core/prefs.js';
const dark = matchMedia('(prefers-color-scheme: dark)');
const load = () => { let t = null; try { t = localStorage.getItem(PREF_KEY); } catch { /* 使えない設定のブラウザ */ } return readPrefs(t); };
let cur = load();
export const prefsSaved = () => { try { return !!localStorage.getItem(PREF_KEY); } catch { return true; } };   // この PC で、画面の設定を決めたことがあるか
export const prefs = () => cur;

export function applyPrefs() {
  const el = document.documentElement;
  Object.assign(el.dataset, { theme: cur.theme === 'auto' ? (dark.matches ? 'dark' : 'light') : cur.theme, tone: cur.tone, bg: cur.bg, motion: cur.motion });
  el.style.setProperty('--z', ZOOM[cur.size]);
}
// 変えて、すぐ画面に当てる。覚えられたら true
export function setPrefs(part) {
  cur = readPrefs(JSON.stringify({ ...cur, ...part }));
  applyPrefs();
  try { localStorage.setItem(PREF_KEY, JSON.stringify(cur)); return true; } catch { return false; }
}
// PC の明るさの設定が替わった・ほかのタブで設定を変えたときに、合わせる
export function watchPrefs(onChange) {
  dark.addEventListener('change', applyPrefs);
  addEventListener('storage', e => { if (e.key === PREF_KEY || e.key === null) { cur = load(); applyPrefs(); onChange(); } });
}
