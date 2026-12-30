// 文書（図面・仕様書・施工資料）：番号、版（改訂）、発行
import { uid, today, clone } from './util.js';
import { DOC_PREFIX } from './model.js';

export function prefixOf(type) { return DOC_PREFIX[type] || '他'; }

// 種別ごとの連番：図-001、仕-001 …
export function autoDocNo(docs, type) {
  const p = prefixOf(type);
  let max = 0;
  for (const d of docs) {
    const m = new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d+)$').exec(d.no || '');
    if (m) max = Math.max(max, +m[1]);
  }
  return `${p}-${String(max + 1).padStart(3, '0')}`;
}

// file：{id, name, size, mime}（取り込んだファイル）　body：型から作った本文　tpl：型のキー
export function newDoc({ group, type, title, no, file, body, tpl, by, date }) {
  return {
    id: uid(), group: group || 'zumen', type: type || 'その他', no: no || '', title: title || '', status: '作成中', tpl: tpl || null,
    cur: { rev: 1, date: date || today(), note: '新規作成', by: by || '', file: file || null, body: body || null, issued: '' },
    history: []
  };
}

// ファイル待ちの文書（台帳には載っているが、ファイルがまだ無いもの）のうち、このファイル名のもの。
// 2回目のダウンロードで付く「 (1)」と、大文字・小文字、全角・半角の違いは、同じとみなす
const fileKey = n => String(n || '').normalize('NFKC').toLowerCase().replace(/\s*\(\d+\)(?=\.[a-z0-9]+$)/, '').trim();
export function waitingDoc(docs, group, fileName) {
  return docs.find(d => d.group === group && !d.tpl && !d.cur.file && d.cur.want && fileKey(d.cur.want) === fileKey(fileName));
}

// 取り込むファイルと同じ名前のファイルが、もう台帳にあるか（過去の版も見る）：{ doc, same }。same は、大きさも同じ（同じファイルとみなす）。無ければ null
export function haveFile(docs, { name, size }) {
  const hits = docs.flatMap(d => allRevs(d).filter(r => r?.file && fileKey(r.file.name) === fileKey(name)).map(r => ({ doc: d, same: r.file.size === size })));
  return hits.find(x => x.same) || hits[0] || null;
}

// 置いてある所の種類：mail（Outlook のメールを開くリンク）・url（ほかのリンク）・mailtext（「メール 日付 差出人」の文）・text・''（なし）
export function srcKind(src) {
  const v = String(src || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(v)) return /^https:\/\/outlook\.(office\.com|office365\.com|live\.com|cloud\.microsoft)\//i.test(v) ? 'mail' : 'url';
  return !v ? '' : /^(メール|mail|outlook)/i.test(v) ? 'mailtext' : 'text';
}

// 改訂：いまの版を履歴へ移し、版を 1 上げる。前の版のファイル・本文は残る
export function revUp(doc, { date, note, by, file } = {}) {
  doc.history.push(clone(doc.cur));
  doc.cur = {
    rev: doc.cur.rev + 1, date: date || today(), note: note || '', by: by || '',
    file: file || (doc.cur.file ? clone(doc.cur.file) : null), body: clone(doc.cur.body), issued: ''
  };
  const old = doc.history.at(-1);
  if (!doc.cur.file) for (const k of ['want', 'src']) if (old[k]) doc.cur[k] = old[k];   // ファイル待ちのまま改訂したら、待っているファイルの名前・置き場所も引き継ぐ
  doc.status = '改訂中';
  return doc;
}

// 版の並び（古い順。最後がいまの版）
export function allRevs(doc) { return [...doc.history, doc.cur]; }

export function revLabel(rev) { return `第${rev}版`; }

// 発行：発行の記録を作り、文書を「発行済」にする
export function newIssue(site, { date, to, purpose, docIds, memo, by, group }) {
  let max = 0;
  for (const i of site.issues) { const m = /^発-(\d+)$/.exec(i.no || ''); if (m) max = Math.max(max, +m[1]); }
  const d = date || today();
  const items = [];
  for (const id of docIds || []) {
    const doc = site.docs.find(x => x.id === id);
    if (!doc) continue;
    doc.status = '発行済';
    doc.cur.issued = d;
    items.push({ docId: doc.id, no: doc.no, type: doc.type, title: doc.title, rev: doc.cur.rev, fileName: doc.cur.file?.name || '' });
  }
  const g = group || site.docs.find(x => x.id === items[0]?.docId)?.group || '';
  const issue = { id: uid(), group: g, no: `発-${String(max + 1).padStart(3, '0')}`, date: d, to: to || '', purpose: purpose || '', by: by || '', memo: memo || '', items };
  site.issues.push(issue);
  return issue;
}

// ファイルをまとめて取り出すときのフォルダ名（種別ごと）
// その発行の記録が、どちらの画面（図面・仕様書／施工資料）のものか。古い記録は、残っている文書から判断する
export function issueGroup(site, x) {
  if (x.group) return x.group;
  for (const it of x.items || []) { const d = site.docs.find(y => y.id === it.docId); if (d) return d.group; }
  return '';
}

export function docFolder(doc) { return doc.type || 'その他'; }

// その版が使っているファイル：取り込んだファイルと、本文に貼った写真（作業報告書）。[{ id, name }]
export function revFiles(rev) {
  const out = [];
  if (rev?.file?.id) out.push({ id: rev.file.id, name: rev.file.name || '' });
  for (const p of Array.isArray(rev?.body?.photos) ? rev.body.photos : []) if (p?.id) out.push({ id: p.id, name: p.name || '写真.jpg' });
  return out;
}

// その現場の、ファイルへの参照を全部（文書のいまの版と過去の版のファイル、作業報告書・日報・写真台帳の写真）。返すのは現場の中の { id, name, … } そのもの（id を書き換えられる）。
// ファイルを持つ欄を増やしたら、ここに足す（保存・読み込み・削除は、みなここを見る）
export function fileRefs(site) {
  const photos = x => (Array.isArray(x?.photos) ? x.photos : []);
  return [
    ...(site.docs || []).flatMap(d => allRevs(d).flatMap(r => [r?.file, ...photos(r?.body)])),
    ...(site.daily || []).flatMap(photos), ...(site.album?.items || [])
  ].filter(f => f?.id);
}
// その現場が使っているファイルの id（同じものは1つ）
export const fileIdsOf = site => [...new Set(fileRefs(site).map(f => f.id))];

// 取り出すときのファイル名：番号_名称_第n版.拡張子
export function exportName(doc, rev) {
  const f = rev.file;
  if (!f) return '';
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(f.name)?.[0] || '';
  const base = [doc.no, doc.title || f.name.replace(/\.[A-Za-z0-9]{1,8}$/, ''), revLabel(rev.rev)].filter(Boolean).join('_');
  return base.replace(/[\\/:*?"<>|\r\n\t]/g, '') + ext;
}
