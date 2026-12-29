// ZAC の案件との紐づけ（現場情報の画面）：案件を読んで選ぶ・手で足す・ZAC の画面へのリンク。ZAC へは、送らない・書き込まない
import { h, dialog, toast, pickFiles, formGrid } from './ui.js';
import { readTableFile } from './importer.js';
import { copyPart } from './ask.js';
import { noteChange } from '../core/backup.js';
import { siteLabel } from '../core/model.js';
import { fmtDate } from '../core/util.js';
import { readZac, zacText, zacFound, zacOf, zacMore, zacRows, unlinkZac, dropZac, setZacUrl, refreshZac, searchZac, stageName, STAGES, zacPrompt, zacUrl, zacUrls, caseUrl, zacTalk, cleanZac, jobNo } from '../core/zac.js';
import { zacPage, textRows, domRows } from '../core/zac_page.js';

const SHOW = 50;                                                                    // 一度に並べる案件の数
const ZAC_KEYS = ['no', 'name', 'user', 'kyaku', 'tanto', 'stage', 'juchuY', 'juchu', 'uriageY', 'kanryoY', 'naiyo'];
const link = (url, label, act) => h('a', { class: 'btn', 'data-act': act, href: url, target: '_blank', rel: 'noopener noreferrer' }, label);

// ZAC の画面のダイアログ。Chrome のボタンから次の案件が届いたら、前のものは閉じる（古い画面が下に残って、あとの内容を上書きしないように）
let opened = [];
const zdialog = o => track(dialog(o)), track = d => { opened = [...opened.filter(x => x.el.isConnected), d]; return d; };
const closeAll = () => { for (const d of opened.reverse()) if (d.el.isConnected) d.close(); opened = []; };

// URL の欄：貼り付けたら、前の内容に続けず、URL だけに入れ替える。題だけが見えるリンク（Teams など）は、リンク先を使う
export function urlBox(el) {
  const i = el.querySelector('input[placeholder="https://"]');
  i.addEventListener('paste', e => {
    const get = t => e.clipboardData?.getData(t) || '', links = () => [...new DOMParser().parseFromString(get('text/html'), 'text/html').querySelectorAll('a[href]')].map(a => a.getAttribute('href')).join('\n');
    const text = zacUrls(get('text/plain')), urls = text.length ? text : zacUrls(links());
    if (urls.length !== 1) return;
    e.preventDefault(); i.value = urls[0]; i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return el;
}
// 入れた URL を確かめる。使えないときは、理由を知らせて ''
function takeUrl(v) {
  const a = zacUrls(v); if (a.length === 1) return a[0];
  toast(a.length ? 'URL が2つ以上入っています。欄を空にして、1つだけ貼り付けてください。' : 'https:// で始まる URL が見つかりません。ZAC の上のアドレス欄の文字を、全部コピーして貼り付けてください。', 'err');
  return '';
}

// ZAC へ飛ぶボタン。URL は会社ごとに違うので、はじめの1回だけ貼り付けてもらい、このブラウザに覚える（設定の「ZAC の URL」と同じもの）
function goZac(ctx, done) {
  const top = zacUrl(ctx.store.zacUrl);
  return top ? link(top, 'ZAC を開く', 'zacOpen') : h('button', { 'data-act': 'zacHome', onclick: () => homeDlg(ctx, done) }, 'ZAC を開く');
}
function homeDlg(ctx, done) {
  const v = { url: '' };
  zdialog({
    title: 'ZAC を開く',
    body: h('div', {}, h('p', { class: 'msg' }, 'はじめの1回だけ、ZAC の場所を入れます。いつもの方法で ZAC を開き、上のアドレス欄の https:// から始まる文字をコピーして、貼り付けてください。次からは、押すだけで開きます。'),
      urlBox(formGrid([{ k: 'url', label: 'ZAC の URL', ph: 'https://' }], v)),
      h('p', { class: 'cap' }, 'このブラウザだけに覚えます（あとで「設定」で直せます）。ログインは ZAC の画面で行います。ID・パスワードは、ここに入れません。')),
    buttons: [{ label: 'やめる' }, { label: '覚えて、ZAC を開く', primary: true, onClick: () => {
      const u = takeUrl(v.url); if (!u) return false;
      ctx.store.zacUrl = u; ctx.saveApp(); window.open(u, '_blank', 'noopener,noreferrer'); done();
    } }]
  });
}

// 現場情報の「ZAC の案件」。pick(ctx, 読んだ内容, 閉じる)：入れる項目を選ぶ画面（tab_info）
export function zacCard(ctx, pick) {
  const box = h('section', { class: 'card', id: 'infoZac' });
  box.redraw = () => {
    const site = ctx.site, no = jobNo(site.info.jobNo), z = zacOf(site), rows = zacRows(site), more = zacMore(site), top = zacUrl(ctx.store.zacUrl);
    const open = (label, primary) => h('button', { 'data-act': 'zacLink', class: primary ? 'primary' : '', onclick: () => zacDlg(ctx, pick, box.redraw) }, label);
    const hand = () => h('button', { 'data-act': 'zacHand', onclick: () => handDlg(ctx, pick) }, '案件を手で足す');
    const urlBtn = (n, has) => h('button', { 'data-act': 'zacUrl', 'data-no': n, 'aria-label': `JOBNo. ${n} の${has ? 'リンクを直す' : 'リンクを張る'}`, onclick: () => urlDlg(ctx, n, box.redraw) }, has ? 'リンクを直す' : 'リンクを張る');
    const undoable = f => { ctx.step(); f(); ctx.save(); ctx.render(); };
    box.replaceChildren(h('h3', {}, 'ZAC の案件'), ...(!no ? [
      h('p', { class: 'msg' }, 'ZAC の案件を読むと、JOBNo.・客先名・現場名・工事名称が入り、進捗と受注日などを、ここで見られます。ZAC の画面へのリンクも張れます。'),
      h('div', { class: 'bar' }, open('ZAC の案件と紐づける', true), hand(), goZac(ctx, box.redraw))
    ] : [
      rows.length ? h('dl', { class: 'zac' }, [['JOBNo.', z.no], ...rows].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
        : h('p', { class: 'msg' }, `JOBNo. ${no} の内容は、まだ読んでいません。案件を読むと、進捗と受注日などが出ます。`),
      h('div', { class: 'bar' },
        z?.url ? link(z.url, 'ZAC でこの案件を開く', 'zacCase') : null, urlBtn(no, !!z?.url),
        h('button', { 'data-act': 'zacNo', onclick: async () => toast(await ctx.copy(no) ? `JOBNo. ${no} をコピーしました。${top ? '' : 'ZAC の「JOBNo./案件名」の欄に貼ると、案件が開けます。'}` : 'コピーできませんでした。', '') }, 'JOBNo. をコピー'),
        goZac(ctx, box.redraw),
        h('button', { 'data-act': 'zacUnlink', onclick: () => undoable(() => { unlinkZac(site); toast(site.info.jobNo ? `はずしました。JOBNo. ${site.info.jobNo} が、主の案件になりました。` : '紐づけをはずしました。客先名・工事名称などは、そのままです。'); }) }, '紐づけをはずす')),
      more.length ? h('div', { class: 'scroll zacmore' }, h('table', { class: 'edit view', id: 'zacMore' },
        h('thead', {}, h('tr', {}, ['足した案件', '案件名', '進捗', '受注日', ''].map(t => h('th', {}, t)))),
        h('tbody', {}, more.map(m => h('tr', { 'data-no': m.no }, h('td', { class: 'nw' }, m.no), h('td', {}, m.name), h('td', { class: 'nw' }, stageName(m.stage)), h('td', { class: 'nw' }, m.juchu ? fmtDate(m.juchu) : ''),
          h('td', {}, h('div', { class: 'bar' }, m.url ? link(m.url, '開く', 'zacCase') : null, urlBtn(m.no, !!m.url),
            h('button', { 'data-act': 'zacDrop', 'aria-label': `JOBNo. ${m.no} をはずす`, onclick: () => undoable(() => { dropZac(site, m.no); toast(`JOBNo. ${m.no} をはずしました。`); }) }, 'はずす')))))))) : null,
      h('div', { class: 'bar' }, open('案件を読む・足す', !rows.length), hand()),
      z?.at ? h('p', { class: 'cap' }, `${fmtDate(z.at)} に読んだ内容です。ZAC で変わっても、自動では変わりません。`) : null
    ].filter(Boolean)));
  };
  box.redraw();
  return box;
}

// ZAC の、その案件の画面へのリンク
function urlDlg(ctx, no, done) {
  const site = ctx.site, was = [zacOf(site), ...zacMore(site)].find(z => z?.no === no)?.url || '', v = { url: was };
  zdialog({
    title: `ZAC へのリンク（JOBNo. ${no}）`,
    body: h('div', {}, h('p', { class: 'msg' }, 'ZAC でこの案件の画面を開き、上のアドレス欄の https:// から始まる文字をコピーして、貼り付けます。'),
      urlBox(formGrid([{ k: 'url', label: '案件の画面の URL', ph: 'https://' }], v)),
      h('p', { class: 'cap' }, '現場ファイル（zip）にも入ります。客先への書類には出ません。空にすると、リンクをはずします。')),
    buttons: [{ label: 'やめる' }, { label: 'リンクを張る', primary: true, onClick: () => {
      const url = v.url.trim() && takeUrl(v.url); if (v.url.trim() && !url) return false;
      ctx.step(); setZacUrl(site, no, url); ctx.save(); done();
      toast(url ? `リンクを張りました。${caseUrl(url) ? '' : '案件の番号が無い URL です。「ZAC でこの案件を開く」を押して、この案件の画面が出るか確かめてください。'}` : was ? 'リンクをはずしました。' : 'リンクは、張っていません。');
    } }]
  });
}

// 案件を手で足す（ZAC に登録するものではない）
function handDlg(ctx, pick, done = () => {}) {
  const v = Object.fromEntries([...ZAC_KEYS, 'url'].map(k => [k, '']));
  const dlg = zdialog({
    title: '案件を手で足す', wide: true,
    body: h('div', {}, h('p', { class: 'msg' }, 'このツールの現場に、案件を足します。ZAC には登録されません（ZAC への登録は、ZAC の画面で行います）。JOBNo. と案件名だけでも足せます。'),
      urlBox(formGrid([{ k: 'no', label: 'JOBNo.' }, { k: 'name', label: '案件名' }, { k: 'user', label: 'エンドユーザー' }, { k: 'kyaku', label: '契約先' }, { k: 'tanto', label: '営業担当' },
        { k: 'stage', label: '進捗', type: 'select', opts: ['', ...STAGES] }, { k: 'juchu', label: '受注日', type: 'date' }, { k: 'uriageY', label: '売上予定日', type: 'date' }, { k: 'url', label: '案件の画面の URL（ZAC へのリンク）', ph: 'https://' }], v))),
    buttons: [{ label: 'やめる' }, { label: '次へ', primary: true, onClick: () => {
      if (!v.no.trim() || !v.name.trim()) { toast('JOBNo. と案件名を入れてください。', 'err'); return false; }
      if (v.url.trim() && !takeUrl(v.url)) return false;
      const [p] = cleanZac([Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim()))]);   // 入れていない項目は、前に読んだ内容を残す
      choose(ctx, pick, p, () => { dlg.close(); done(); });
      return false;
    } }]
  });
}

// 案件を読む：画面の貼り付け、ファイル、手で、Claude に頼む
function zacDlg(ctx, pick, redraw) {
  const go = h('span', {}), drawGo = () => { go.replaceChildren(goZac(ctx, () => { drawGo(); redraw(); })); }; drawGo();
  const i = ctx.site.info, v = { words: [i.jobNo, i.kyaku, i.koji].map(x => x.trim()).find(Boolean) || '' };
  const part = copyPart(ctx, 'zac', () => { if (!v.words.trim()) throw new Error('探す言葉を入れてください。'); return zacPrompt({ words: v.words, url: ctx.store.zacUrl }); });
  const next = (list, from) => takeZac(ctx, pick, list, from, () => dlg.close());
  const ta = h('textarea', { class: 'hkmemo', id: 'zacText', rows: 4, 'aria-label': '貼り付けた画面・一覧', placeholder: 'ここを押して、Ctrl + V で貼り付けます。', onpaste: e => {
    // 画面のコピーには、表の形（HTML）が付いてくる。文字だけより、正しく読める
    const html = e.clipboardData?.getData('text/html'); if (!html) return;
    const { list } = zacPage(domRows(new DOMParser().parseFromString(html, 'text/html').body));
    if (list) { e.preventDefault(); next(list, ''); }
  } });
  const read = () => {
    if (!ta.value.trim()) { toast('ZAC の画面か、一覧を貼り付けてください。', 'err'); return; }
    const l = readZac(zacText(ta.value)); if (l?.length) { next(l, ''); return; }
    const r = zacPage(textRows(ta.value)), talk = r.list ? [] : zacTalk(ta.value);
    if (r.list || talk.length || l) next(r.list || (talk.length ? talk : l), '');
    else if (zacUrls(ta.value).length) toast('URL だけでは、案件の内容を読めません。ZAC の画面を開いて、Ctrl + A、Ctrl + C でコピーしたものを貼り付けてください。URL は「リンクを張る」か「案件を手で足す」に入れます。', 'err');
    else toast(`JOBNo. と案件名を読み取れませんでした。${r.labels.length ? `見つかった見出し：${r.labels.join('、')}。` : '案件の画面か、案件検索の一覧か、確かめてください。'}`, 'err');
  };
  const dlg = zdialog({
    title: 'ZAC の案件を読む・足す', wide: true,
    body: h('div', { class: 'inbox' },
      h('h4', {}, 'ZAC の画面から'),
      h('p', { class: 'msg' }, 'ZAC で案件の画面（または、案件検索の一覧）を開き、Ctrl + A、Ctrl + C と押して、下に貼り付けます。要る項目だけを読みます。Chrome に「ZAC案件取り込み」を入れてあれば、ZAC の画面のボタンからも入ります。'),
      h('div', { class: 'bar' }, go), ta, h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'zacRead', onclick: read }, '貼り付けた内容を読む')),
      h('h4', {}, 'ファイルから'),
      h('p', { class: 'msg' }, 'ZAC から出した案件の CSV か、Excel（.xlsx）を選びます。JOBNo. と案件名の列があれば読めます。'),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'zacFile', onclick: async () => {
        const [file] = await pickFiles('.csv,.xlsx'); if (!file) return;
        try { const sheets = (await readTableFile(file)).map(s => readZac(s.rows)); next(sheets.find(l => l?.length) || sheets.find(Boolean), file.name); }
        catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); }
      } }, '案件一覧のファイルを選ぶ'), h('button', { 'data-act': 'zacHand2', onclick: () => handDlg(ctx, pick, () => dlg.close()) }, '案件を手で足す')),
      h('details', { id: 'zacAsk' }, h('summary', {}, 'Claude に、ZAC の画面を読んでもらう'),
        h('p', { class: 'msg' }, 'Chrome を操作できる Claude に、ZAC の案件検索の画面を読んでもらい、答えを上の欄に貼り付けます。ZAC へのログインは、自分で行います。'),
        h('label', { class: 'fld' }, h('span', { class: 'cap' }, '探す言葉（JOBNo.・客先名・工事名など）'), h('input', { type: 'text', id: 'zacWords', value: v.words, oninput: e => { v.words = e.target.value; try { part.refresh(); } catch { /* 言葉が空のあいだは、前の文のまま */ } } })),
        part),
      h('p', { class: 'cap' }, '金額（売上・原価・粗利）とメモは、読みません。選ばなかった案件は、どこにも残しません。このツールから、ZAC へ送るもの・書き込むものはありません。')),
    buttons: [{ label: 'やめる' }]
  });
}

// 読んだ案件を受け取る：もう紐づいている現場は内容を新しくし、入れる案件を選んでもらう
export function takeZac(ctx, pick, list, from, done = () => {}) {
  if (!list) { toast('JOBNo. と案件名の列が見つかりませんでした。ZAC の案件一覧か、確かめてください。', 'err'); return; }
  if (!list.length) { toast('見出しだけで、案件がありませんでした。', 'err'); return; }
  ctx.step();
  const moved = refreshZac(ctx.store.sites, list);
  if (moved.length) { for (const m of moved) noteChange(ctx.store, m.site.id); ctx.mark(moved.map(m => m.site)); ctx.saveApp(); ctx.render(); }
  if (list.length === 1 && !moved.length) choose(ctx, pick, list[0], done); else pickZac(ctx, pick, list, moved, from, done);
}

// 選んだ案件を、現場に入れる画面へ
function choose(ctx, pick, p, done) {
  const same = ctx.store.sites.filter(s => s !== ctx.site && [jobNo(s.info.jobNo), ...zacMore(s).map(z => z.no)].includes(p.no)).map(siteLabel);
  const d = pick(ctx, { found: zacFound(p), equip: [], tasks: [], keika: [], todos: [], docs: [], sources: [], notes: [], zac: p,
    checks: ['工期は、ZAC の売上日・完了日とは違うので、入れません。工期の欄に、手で入れてください。', ...(same.length ? [`この案件は、ほかの現場にも紐づいています：${same.join('、')}`] : [])] }, done);
  track(d);
}

// Chrome の「ZAC案件取り込み」のボタンから届いた案件を受け取る（同じページの中の知らせだけを聞く。受け取ったら、返事をする）
export function listenZac(ctx, pick) {
  addEventListener('message', e => {
    if (e.source !== window || e.data?.type !== 'sekou-zac') return;
    const list = cleanZac(e.data.list).filter(p => p.name).map(p => (p.url ? { ...p, url: caseUrl(p.url) } : p));
    postMessage({ type: 'sekou-zac-ok', id: String(e.data.id ?? '') }, '*');
    if (!list.length) { toast('ZAC の案件を受け取れませんでした。', 'err'); return; }
    closeAll();
    if (ctx.site && !document.querySelector('.modal')) ctx.go('info');
    takeZac(ctx, pick, list, '');
  });
}

// 案件を選ぶ
function pickZac(ctx, pick, list, moved, from, done) {
  const i = ctx.site?.info || { jobNo: '', kyaku: '' }, first = list.length <= SHOW ? '' : [i.jobNo, i.kyaku].map(x => x.trim()).find(x => x && searchZac(list, x).length) || '';
  const q = h('input', { type: 'text', id: 'zacQ', value: first, 'aria-label': '案件を探す', placeholder: 'JOBNo.・客先名・工事名・担当', oninput: () => draw() });
  const count = h('p', { class: 'cap' }), tb = h('tbody', {});
  const draw = () => {
    const hit = searchZac(list, q.value);
    count.textContent = `${list.length} 件のうち ${hit.length} 件${hit.length > SHOW ? `（番号の新しい ${SHOW} 件を出しています。言葉を足すと、しぼれます）` : ''}`;
    tb.replaceChildren(...hit.slice(0, SHOW).map(p => h('tr', { 'data-no': p.no, class: ctx.site && [zacOf(ctx.site), ...zacMore(ctx.site)].some(z => z?.no === p.no) ? 'on' : '' },
      h('td', { class: 'nw' }, p.no), h('td', {}, p.name, h('small', {}, [...new Set([p.user, p.kyaku])].filter(Boolean).join('／'))),
      h('td', { class: 'nw' }, stageName(p.stage)), h('td', { class: 'nw' }, p.tanto), h('td', { class: 'nw' }, p.juchu ? fmtDate(p.juchu) : ''),
      h('td', {}, h('button', { 'aria-label': `JOBNo. ${p.no} を選ぶ`, onclick: () => choose(ctx, pick, p, () => { dlg.close(); done(); }) }, '選ぶ')))));
  };
  draw();
  const dlg = zdialog({
    title: '案件を選ぶ', wide: true,
    body: h('div', { class: 'zacpick' },
      from ? h('p', { class: 'cap' }, `読んだファイル：${from}`) : null,
      moved.length ? h('div', { class: 'zacmoved', id: 'zacMoved' }, h('b', {}, `紐づいている ${moved.length} 現場の、案件の内容を新しくしました。`),
        h('ul', {}, moved.map(m => h('li', {}, `${siteLabel(m.site)}：${[...m.first.map(no => `JOBNo. ${no} の内容を、はじめて読みました`), ...m.diffs.map(d => `${d.label} ${d.from || '（空）'} → ${d.to || '（空）'}`)].join('、') || '変わった所はありません'}`)))) : null,
      q, count, h('div', { class: 'scroll' }, h('table', { class: 'edit view', id: 'zacList' },
        h('thead', {}, h('tr', {}, ['JOBNo.', '案件名', '進捗', '営業担当', '受注日', ''].map(t => h('th', {}, t)))), tb))),
    buttons: [{ label: '戻る' }, ...(moved.some(m => m.site === ctx.site) ? [{ label: '更新だけで終わる', primary: true, onClick: done }] : [])]
  });
}
