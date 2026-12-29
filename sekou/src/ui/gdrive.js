// Google へのログインと、ドライブの「アプリ専用の場所」（appDataFolder。その人のドライブの中で、このツールだけが読み書きできる）への読み書き
//   使う権限は drive.appdata だけ（ドライブのほかのファイルは、見えない）。Google の部品（gsi/client）は、同期を使うときだけ読み込む
const GID = '';   // Google Cloud で作った「クライアント ID」（公開してよい番号。秘密の鍵ではない）。空の間は、同期の画面を出さない
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata', API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3', KEY = 'sekou.gtoken';
const FIELDS = 'id,name,createdTime,appProperties';
const gid = () => window.__SEKOU_GID || GID;
export const canSync = () => !!gid();
export const onWeb = () => /^https?:$/.test(location.protocol);

// ログインの札（約1時間で切れる）。このタブを閉じるまで覚える
let token = null;
try { token = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* 使えない設定のブラウザ */ }
export const signedIn = () => !!token && token.until > Date.now();
export function forget() { token = null; try { sessionStorage.removeItem(KEY); } catch { /* 同上 */ } }

let lib = null;
// Google の部品を読み込む（ログインの窓は、ボタンを押した直後でないと出せないので、先に読んでおく）
export function prepare() {
  lib ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { lib = null; s.remove(); rej(new Error('Google につながりません。電波の届く所で、もう一度押してください。')); };
    document.head.append(s);
  });
  return lib;
}
// ログインの窓を出す。やめたら null
export async function login(mail = '') {
  if (!window.google?.accounts?.oauth2) await prepare();
  const r = await new Promise((res, rej) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: gid(), scope: SCOPE, prompt: '', ...(mail ? { login_hint: mail } : {}), callback: res,
      error_callback: e => (e?.type === 'popup_closed' ? res(null) : rej(new Error(e?.type === 'popup_failed_to_open' ? 'ログインの窓を開けませんでした。ブラウザの「ポップアップを許可」をしてから、もう一度押してください。' : 'ログインできませんでした。もう一度押してください。')))
    }).requestAccessToken();
  });
  if (!r || r.error === 'access_denied') return null;
  if (!r.access_token) throw new Error('ログインできませんでした。もう一度押してください。');
  if (r.scope && !r.scope.split(' ').includes(SCOPE)) throw new Error('ドライブを使う許可が入っていません。もう一度ログインして、許可の欄に印を付けてください。');
  token = { t: r.access_token, until: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 60000 };
  try { sessionStorage.setItem(KEY, JSON.stringify(token)); } catch { /* 使えない設定のブラウザ */ }
  return true;
}

export class NeedLogin extends Error {}
async function call(url, opt = {}) {
  for (let k = 0; ; k++) {
    if (!signedIn()) throw new NeedLogin('ログインが切れました。「同期」を押してください。');
    let r;
    try { r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: `Bearer ${token.t}` } }); }
    catch { throw new Error('Google につながりません（電波を確かめてください）。変更は、この端末に残っています。'); }
    if (r.ok) return r;
    if (r.status === 401) { forget(); continue; }
    const why = await r.json().then(j => j.error?.errors?.[0]?.reason || '', () => '');
    if ((r.status === 429 || r.status >= 500 || /ateLimitExceeded/.test(why)) && k < 4) { await new Promise(w => setTimeout(w, 2 ** k * 1000)); continue; }   // 混んでいるときは、待ってやり直す
    if (why === 'storageQuotaExceeded') throw new Error('Google ドライブの空きが足りません。空けてから、もう一度押してください。');
    throw Object.assign(new Error(`Google ドライブに読み書きできませんでした（${r.status}${why ? ` ${why}` : ''}）。`), { status: r.status });
  }
}
const meta = f => ({ id: f.id, name: f.name, created: f.createdTime, props: f.appProperties || {} });
const json = async (url, method, body) => (await call(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
// 中身を送る：場所をもらってから、中身を送る（大きな写真・図面でも送れるやり方）
async function send(url, method, head, body) {
  const blob = body instanceof Blob ? body : new Blob([body], { type: 'application/json' });
  const at = (await call(`${url}${url.includes('?') ? '&' : '?'}uploadType=resumable&fields=${FIELDS}`, { method, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' }, body: JSON.stringify(head) })).headers.get('Location');
  if (!at) throw new Error('Google ドライブに送れませんでした（送り先が返ってきません）。');
  return meta(await (await call(at, { method: 'PUT', body: blob })).json());
}
export const drive = {
  async who() { return (await (await call(`${API}/about?fields=user(permissionId,emailAddress)`)).json()).user; },
  async list(name) {
    const out = []; let page = '';
    do {
      const q = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '1000', fields: `nextPageToken,files(${FIELDS})`, ...(name ? { q: `name = '${name.replace(/[\\']/g, '\\$&')}'` } : {}), ...(page ? { pageToken: page } : {}) });
      const r = await (await call(`${API}/files?${q}`)).json();
      out.push(...r.files.map(meta)); page = r.nextPageToken || '';
    } while (page);
    return out;
  },
  async get(id) { try { return meta(await (await call(`${API}/files/${id}?fields=${FIELDS}`)).json()); } catch (e) { if (e.status === 404) return null; throw e; } },
  async read(id) { return (await call(`${API}/files/${id}?alt=media`)).blob(); },
  create: (name, props, body) => send(`${UP}/files`, 'POST', { name, parents: ['appDataFolder'], appProperties: props }, body),
  update: async (id, props, body) => (body === undefined ? meta(await json(`${API}/files/${id}?fields=${FIELDS}`, 'PATCH', { appProperties: props })) : send(`${UP}/files/${id}`, 'PATCH', { appProperties: props }, body)),
  async del(id) { try { await call(`${API}/files/${id}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; } }
};
