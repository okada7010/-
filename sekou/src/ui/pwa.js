// アプリとして使う（Ver1.46〜）：公開ページ（https）で開いたときだけ。端末に入れる・電波のない所で開くための準備をする
//   ファイル（index.html）を直接開いたときは、何もしない（もともと、電波がなくても開ける）
import { h } from './ui.js';

export const canPwa = () => /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator;
let ask = null;                                             // 「入れますか」を出すための、ブラウザからの知らせ（Chrome・Edge）
const subs = new Set();
export const onInstall = f => { subs.add(f); f(!!ask); };   // 入れられる状態になったら知らせる
const tell = () => { for (const f of subs) f(!!ask); };
export async function install() { if (!ask) return; const a = ask; ask = null; await a.prompt(); tell(); }

export function startPwa() {
  if (!canPwa()) return;
  document.head.append(h('link', { rel: 'manifest', href: 'manifest.webmanifest' }), h('link', { rel: 'apple-touch-icon', href: 'icon-192.png' }), h('meta', { name: 'theme-color', content: '#17323f' }));
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; tell(); });
  window.addEventListener('appinstalled', () => { ask = null; tell(); });
  navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));   // 使えない設定のブラウザでも、画面は使える
}
