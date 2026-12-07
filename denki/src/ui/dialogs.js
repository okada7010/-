// Ver2.0（APT様式）の画面：図面番号の組み立て、I/O 表、表、配線仕様、部品表、会社情報、新しい盤。
import { esc } from './panels.js';
import { parseRowsTsv, rowsToTsv, seqRows, rowsOverflow } from '../core/iocard.js';
import { SPEC_ITEMS } from '../core/spec.js';
import { aptBomRows, aptBomCsv } from '../core/bom.js';
import { hasApt } from '../core/pages.js';
import { BOM_KEYS, IO_MAX_ROWS, addSheet, addItem } from '../core/model.js';
import { explodeDraft } from '../core/dxfin.js';
import { pageCodes, IMPORT_MAX_SHEETS, IMPORT_MAX_SHAPES, OUTSIDE } from '../core/dxfjob.js';
import { startImport, IMPORT_MAX_BYTES } from './importer.js';
import { DWG_TO_DXF } from '../core/dwgguide.js';
import { cleanLogo, cleanPanelCodes, cleanCompanyInfo } from '../core/library.js';

const $ = s => document.querySelector(s);
const pad2 = n => String(n).padStart(2, '0');

export function initDialogs(app) {
  const { S, A } = app;
  const D = app.dialogs = {};

  // 図面番号：AE-(年2桁)(顧客略号)(月2桁)-(盤種コード)(連番4桁)
  D.dwgNo = () => {
    const now = new Date();
    const m = /^AE-(\d{2})([A-Z0-9]{1,6}?)(\d{2})-([A-Z]{1,5})(\d{4})([A-Z]?)$/.exec(S.project.info.dwgNo || '');
    const v = m ? { y: m[1], c: m[2], mo: m[3], k: m[4], n: String(Number(m[5])) } : { y: String(now.getFullYear()).slice(2), c: '', mo: pad2(now.getMonth() + 1), k: '', n: '1' };
    const codes = S.lib.panelCodes || [];
    const build = () => {
      const g = id => ($(id).value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const digits = (id, len) => g(id).replace(/\D/g, '').slice(-len).padStart(len, '0');
      return `AE-${digits('#dnYear', 2)}${g('#dnCust')}${digits('#dnMonth', 2)}-${g('#dnKind').replace(/\d/g, '')}${digits('#dnSeq', 4)}`;
    };
    app.openDialog({
      title: '図面番号を組み立てる',
      body: `<div class="f">
        <label>年（西暦の下2桁）</label><input type="text" id="dnYear" value="${esc(v.y)}" maxlength="2">
        <label>顧客の略号</label><input type="text" id="dnCust" value="${esc(v.c)}" maxlength="6" placeholder="例 SM">
        <label>月</label><input type="text" id="dnMonth" value="${esc(v.mo)}" maxlength="2">
        <label>盤種コード</label><input type="text" id="dnKind" value="${esc(v.k)}" maxlength="5" list="dnKinds" placeholder="例 SCC">
        <label>連番</label><input type="text" id="dnSeq" value="${esc(v.n)}" maxlength="4">
        <label>図面番号</label><input type="text" id="dnOut" readonly>
      </div><datalist id="dnKinds">${codes.map(c => `<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('')}</datalist>
      <p class="note">盤ごとに1つの図面番号です。全ページの表題欄・表紙・目次に同じ番号が出ます。盤種コードの候補は「会社情報」で書き換えられます。</p>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: 'この番号にする', cls: 'primary', run() {
          const no = build();
          if (!$('#dnCust').value.trim() || !$('#dnKind').value.trim()) { app.toast('顧客の略号と盤種コードを入れてください'); return false; }
          app.commit(() => { S.project.info.dwgNo = no; });
          return true;
        }
      }],
      onOpen(body) {
        const upd = () => { $('#dnOut').value = build(); };
        body.addEventListener('input', upd);
        upd();
      }
    });
  };

  // テキスト欄で Tab を押すと、タブ文字が入る（Excel と同じ区切り）
  const tabKey = e => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    const t = e.target, a = t.selectionStart, b = t.selectionEnd;
    t.value = t.value.slice(0, a) + '\t' + t.value.slice(b);
    t.selectionStart = t.selectionEnd = a + 1;
  };

  // I/O 表
  D.editIo = it => {
    if (!it || it.t !== 'iocard') return;
    const first = it.rows.find(r => /^[XYxy]/.test(r.addr));
    app.openDialog({
      title: 'I/O 表を編集', wide: true,
      body: `<p class="note">1行＝1点。左から「PIN・アドレス・コメント」をタブで区切ります（Excel の3列をそのまま貼り付けられます。2列なら「アドレス・コメント」）。${IO_MAX_ROWS} 行まで。空の行は、端子なしの空欄になります。</p>
        <textarea id="ioRows" rows="14" spellcheck="false" style="width:100%;font-family:monospace;tab-size:10">${esc(rowsToTsv(it.rows))}</textarea>
        <h4>連番を振る</h4><div class="f">
          <label>先頭アドレス</label><input type="text" id="ioStart" value="${esc(first ? first.addr : (it.dir === 'out' ? 'Y00' : 'X00'))}" maxlength="5">
          <label>点数</label><input type="text" id="ioCount" value="16" maxlength="2">
          <label>PIN の頭文字</label><input type="text" id="ioPin" value="TB" maxlength="6">
          <label>後ろに足す行</label><input type="text" id="ioExtra" value="${it.dir === 'out' ? 'DC24V,COM' : 'COM'}" placeholder="カンマ区切り。例 COM,NC">
        </div><div class="btns"><button type="button" id="ioSeq">連番を振る（コメントは同じ行に残す）</button></div>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '反映する', cls: 'primary', run() {
          const over = rowsOverflow($('#ioRows').value);
          if (over) { app.toast(`1枚のカードは ${IO_MAX_ROWS} 行までです（あと ${over} 行が入りません）。カードを2つに分けてください`); return false; }
          const rows = parseRowsTsv($('#ioRows').value);
          app.commit(() => { it.rows = rows; });
          return true;
        }
      }],
      onOpen(body) {
        $('#ioRows').addEventListener('keydown', tabKey);
        $('#ioSeq').addEventListener('click', () => {
          const extra = $('#ioExtra').value.split(/[,、]/).map(v => v.trim()).filter(Boolean);
          const count = Math.floor(Number($('#ioCount').value) || 0);
          if (count + extra.length > IO_MAX_ROWS) { app.toast(`1枚のカードは ${IO_MAX_ROWS} 行までです（点数 ${count}＋後ろの ${extra.length} 行）。32 点はカードを2つに分けてください`); return; }
          const rows = seqRows({ start: $('#ioStart').value, count, pinPrefix: $('#ioPin').value.trim(), extra });
          if (!rows.length) { app.toast('先頭アドレスは X40 や Y050 の形（X か Y ＋ 16進 2〜4桁）で入れてください'); return; }
          const old = parseRowsTsv($('#ioRows').value);
          rows.forEach((r, i) => { if (old[i] && old[i].comment) r.comment = old[i].comment; });
          $('#ioRows').value = rowsToTsv(rows);
        });
      }
    });
  };

  // 表
  D.editTable = it => {
    if (!it || it.t !== 'table') return;
    app.openDialog({
      title: '表を編集', wide: true,
      body: `<div class="f">
          <label>列の幅（mm、カンマ区切り）</label><input type="text" id="tbCols" value="${esc(it.cols.join(','))}">
          <label>行の高さ（mm）</label><input type="text" id="tbRowH" value="${esc(it.rowH)}">
          <label>文字の高さ（mm）</label><input type="text" id="tbH" value="${esc(it.h)}">
        </div>
        <p class="note">中身は、1行ずつ、列をタブで区切ります（Excel からそのまま貼り付けられます）。列は 12、行は 60 まで。</p>
        <textarea id="tbCells" rows="10" spellcheck="false" style="width:100%;font-family:monospace;tab-size:12">${esc(it.cells.map(r => r.join('\t')).join('\n'))}</textarea>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '反映する', cls: 'primary', run() {
          const cols = $('#tbCols').value.split(/[,、\s]+/).map(Number).filter(v => Number.isFinite(v) && v > 0);
          if (!cols.length) { app.toast('列の幅を、20,30 のように数字で入れてください'); return false; }
          if (cols.length > 12) { app.toast('列は 12 までです'); return false; }
          const rowH = Number($('#tbRowH').value), h = Number($('#tbH').value);
          const lines = $('#tbCells').value.split(/\r?\n/);
          while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
          if (lines.length > 60) { app.toast(`行は 60 までです（あと ${lines.length - 60} 行が入りません）。表を2つに分けてください`); return false; }
          if (lines.some(ln => ln.split('\t').length > cols.length) && !confirm('列の数より多い中身があります。はみ出した列は入りません。このまま反映しますか？')) return false;
          const cells = lines.map(ln => { const c = ln.split('\t'); return cols.map((_, i) => (c[i] || '').trim()); });
          app.commit(() => { it.cols = cols; it.rowH = rowH > 0 ? rowH : 6; it.h = h > 0 ? h : 2.5; it.cells = cells; });
          return true;
        }
      }],
      onOpen() { $('#tbCells').addEventListener('keydown', tabKey); }
    });
  };

  // 配線仕様
  A.spec = () => {
    const spec = JSON.parse(JSON.stringify(S.project.spec || {}));
    const note = { ...(S.project.specNote || {}) };
    const row = item => `<tr><th style="text-align:left;white-space:nowrap">${esc(item.label)}${item.multi ? '<br><small>（複数選べます）</small>' : ''}</th><td>${item.options.map((o, i) => `<button type="button" class="opt${(spec[item.id] || []).includes(i + 1) ? ' on' : ''}" data-spec="${item.id}" data-n="${i + 1}">${i + 1} ${esc(o)}</button>`).join(' ')}</td><td><input type="text" data-note="${item.id}" value="${esc(note[item.id] || '')}" placeholder="補足"></td></tr>`;
    app.openDialog({
      title: '配線仕様', wide: true,
      body: `<p class="note">選択肢を押して選びます（もう一度押すと外れます）。選んだ番号が、配線仕様書のページで丸で囲まれます。顧客の指定があれば、それを優先してください。</p>
        <table class="tbl spec">${SPEC_ITEMS.map(row).join('')}</table>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '反映する', cls: 'primary', run() {
          for (const el of document.querySelectorAll('#dlgBody [data-note]')) { const v = el.value.trim(); if (v) note[el.dataset.note] = v; else delete note[el.dataset.note]; }
          for (const k of Object.keys(spec)) if (!spec[k].length) delete spec[k];
          app.commit(() => { S.project.spec = spec; S.project.specNote = note; });
          return true;
        }
      }],
      onOpen(body) {
        body.addEventListener('click', e => {
          const b = e.target.closest('[data-spec]');
          if (!b) return;
          const item = SPEC_ITEMS.find(i => i.id === b.dataset.spec), n = Number(b.dataset.n);
          const cur = spec[item.id] || [];
          spec[item.id] = cur.includes(n) ? cur.filter(v => v !== n) : item.multi ? [...cur, n].sort((x, y) => x - y) : [n];
          body.querySelectorAll(`[data-spec="${item.id}"]`).forEach(o => o.classList.toggle('on', spec[item.id].includes(Number(o.dataset.n))));
        });
      }
    });
  };

  // 部品表（APT様式のページがあるファイル。旧様式だけのファイルは Ver1.0 と同じ画面）
  const oldBom = A.bom;
  A.bom = () => {
    if (!hasApt(S.project)) { oldBom(); return; }
    let manual = (S.project.bom || []).map(r => ({ ...r }));
    const auto = aptBomRows(S.project).filter(r => r.auto);
    const heads = ['器具番号', '部品名', '型式', 'メーカー', '数量', '定格'];
    const read = () => { document.querySelectorAll('#dlgBody [data-b]').forEach(el => { manual[Number(el.dataset.b)][el.dataset.k] = el.value.trim(); }); };
    const manualHtml = () => (manual.length ? `<table class="tbl"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}<th></th></tr></thead><tbody>${manual.map((r, i) => `<tr>${BOM_KEYS.map(k => `<td><input type="text" data-b="${i}" data-k="${k}" value="${esc(r[k])}" style="width:100%"></td>`).join('')}<td style="white-space:nowrap"><button type="button" data-bup="${i}">↑</button><button type="button" data-bdown="${i}">↓</button><button type="button" data-bdel="${i}" class="danger">消す</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">手入力の行はありません。</p>');
    const rowsNow = () => { const p = { ...S.project, bom: manual }; return aptBomRows(p); };
    app.openDialog({
      title: `部品表　${S.project.info.name}`, wide: true,
      body: `<h4>回路の部品（自動。器具番号ごとに1行）</h4>
        ${auto.length ? `<table class="tbl"><thead><tr><th>No.</th>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${auto.map(r => `<tr><td>${r.no}</td><td>${esc(r.tag)}</td><td>${esc(r.name)}</td><td>${esc(r.model)}</td><td>${esc(r.maker)}</td><td>${esc(r.qty)}</td><td>${esc(r.rating)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">器具番号の付いた部品がありません。</p>'}
        <p class="note">型式・メーカー・定格は、部品を選んで右の欄の「属性」に入れます。接点は本体に含めて数えません。</p>
        <h4>手入力の行（キャビネット・端子台・銘板など。自動の行のあとに並ぶ）</h4>
        <div id="bomManual">${manualHtml()}</div>
        <div class="btns"><button type="button" id="bomAdd">行を足す</button></div>
        <p class="note">見出しは、部品名に【盤外部品】のように書きます。全部を空にした行は、空行になります。</p>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: 'CSVで保存（Excel用）', run() {
          read();
          const d = new Date();
          app.download(`電気図面CAD_部品表_${(S.project.info.name || '無題').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}_${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}.csv`, aptBomCsv(rowsNow(), ['部品表', S.project.info.customer, S.project.info.name, S.project.info.dwgNo]), 'text/csv');
          return false;
        }
      }, {
        label: '反映する', cls: 'primary', run() {
          read();
          app.commit(() => { S.project.bom = manual.slice(0, 300); });
          return true;
        }
      }],
      onOpen(body) {
        const redraw = () => { $('#bomManual').innerHTML = manualHtml(); };
        body.addEventListener('click', e => {
          const t = e.target.closest('button');
          if (!t) return;
          if (t.id === 'bomAdd') { read(); if (manual.length >= 300) { app.toast('手入力の行は 300 行までです'); return; } manual.push(Object.fromEntries(BOM_KEYS.map(k => [k, '']))); redraw(); return; }
          const up = t.dataset.bup, down = t.dataset.bdown, del = t.dataset.bdel;
          if (up === undefined && down === undefined && del === undefined) return;
          read();
          if (del !== undefined) manual.splice(Number(del), 1);
          else {
            const i = Number(up ?? down), j = up !== undefined ? i - 1 : i + 1;
            if (j >= 0 && j < manual.length) [manual[i], manual[j]] = [manual[j], manual[i]];
          }
          redraw();
        });
      }
    });
  };

  // 会社情報（ライブラリに入る。表紙の住所・TEL、表題欄のロゴ、盤種コードの候補）
  A.company = () => {
    const ci = cleanCompanyInfo(S.lib.companyInfo);
    let logo = cleanLogo(S.lib.logo);
    app.openDialog({
      title: '会社情報（ライブラリ）', wide: true,
      body: `<p class="note">表紙の下端と表題欄に出る内容です。ライブラリに入るので、「書き出す」で部内に配れます。図面のファイルには入りません。</p>
        <div class="f">
          <label>会社名</label><input type="text" id="ciName" value="${esc(S.lib.company)}">
          <label>郵便番号</label><input type="text" id="ciZip" value="${esc(ci.zip)}" placeholder="例 〒000-0000">
          <label>住所1</label><input type="text" id="ciAddr1" value="${esc(ci.addr1)}">
          <label>住所2</label><input type="text" id="ciAddr2" value="${esc(ci.addr2)}">
          <label>TEL</label><input type="text" id="ciTel" value="${esc(ci.tel)}" placeholder="例 TEL 000-000-0000">
          <label>FAX</label><input type="text" id="ciFax" value="${esc(ci.fax)}" placeholder="例 FAX 000-000-0000">
          <label>ロゴ（PNG・JPEG、400KB まで）</label><span><input type="file" id="ciLogo" accept="image/png,image/jpeg"> <span id="ciLogoState">${logo ? '登録済み' : 'なし'}</span> <button type="button" id="ciLogoDel">ロゴを消す</button></span>
        </div>
        <h4>盤種コード（図面番号の組み立てに出る候補）</h4>
        <p class="note">1行に「コード,名前」。例：SCC,クレーン地上盤</p>
        <textarea id="ciCodes" rows="6" spellcheck="false" style="width:100%;font-family:monospace">${esc((S.lib.panelCodes || []).map(c => `${c.code},${c.name}`).join('\n'))}</textarea>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '反映する', cls: 'primary', run() {
          const g = id => $(id).value.trim();
          S.lib.company = g('#ciName') || S.lib.company;
          S.lib.companyInfo = { zip: g('#ciZip'), addr1: g('#ciAddr1'), addr2: g('#ciAddr2'), tel: g('#ciTel'), fax: g('#ciFax') };
          S.lib.logo = logo;
          S.lib.panelCodes = cleanPanelCodes($('#ciCodes').value.split(/\r?\n/).map(ln => { const [code, ...rest] = ln.split(/[,、\t]/); return { code: (code || '').trim(), name: rest.join(',').trim() }; }));
          app.saveLib();
          app.refresh(false);
          return true;
        }
      }],
      onOpen() {
        $('#ciLogo').addEventListener('change', e => {
          const f = e.target.files[0];
          if (!f) return;
          const fr = new FileReader();
          fr.onload = () => {
            const v = cleanLogo(String(fr.result));
            if (!v) { e.target.value = ''; app.toast('PNG か JPEG、400KB までの画像にしてください'); return; }
            logo = v;
            $('#ciLogoState').textContent = '登録済み';
          };
          fr.onerror = () => app.toast('画像を読めませんでした');
          fr.readAsDataURL(f);
        });
        $('#ciLogoDel').addEventListener('click', () => { logo = ''; $('#ciLogo').value = ''; $('#ciLogoState').textContent = 'なし'; });
      }
    });
  };

  // この盤をもとに新しい盤を作る
  A.newPanel = () => {
    const info = S.project.info;
    app.openDialog({
      title: 'この盤をもとに、新しい盤の図面を作る',
      body: `<p class="note">御納入先・設計／検図／承認の氏名・製作台数・配線仕様は残します。サインの日付と改訂は消します。いまの図面は、先に「保存」しておいてください（「元に戻す」でも戻せます）。</p>
        <div class="f">
          <label>図面名称</label><input type="text" id="npName" value="" placeholder="例 クレーン機上盤図面">
          <label>図面番号</label><input type="text" id="npDwg" value="" placeholder="例 AE-26SM03-SCP0001">
        </div>
        <h4>ページ</h4>
        <label><input type="radio" name="npKeep" value="all" checked> 全部残す（回路を直して使う）</label><br>
        <label><input type="radio" name="npKeep" value="fixed"> 定型ページだけ残す（表紙・目次・配線仕様書・部品表と、空の電源系統図）</label>
        <p class="note">いまの図面：${esc(info.customer || '（御納入先なし）')}／${esc(info.name)}／${esc(info.dwgNo || '（図面番号なし）')}</p>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '新しい盤を作る', cls: 'primary', run() {
          const name = $('#npName').value.trim(), dwg = $('#npDwg').value.trim();
          if (!name || !dwg) { app.toast('図面名称と図面番号を入れてください'); return false; }
          const fixed = document.querySelector('#dlgBody [name=npKeep]:checked').value === 'fixed';
          app.commit(() => {
            const p = S.project;
            Object.assign(p.info, { name, dwgNo: dwg, date: '', checkDate: '', approveDate: '' });
            if (fixed) {
              p.sheets = p.sheets.filter(s => ['aptCover', 'aptToc', 'aptSpec', 'aptBom'].includes(s.frame));
              const at = p.sheets.findIndex(s => s.frame === 'aptBom');
              addSheet(p, { frame: 'apt', title: '電源系統図', code: '10' }, at < 0 ? p.sheets.length : at);
              p.bom = [];
            }
            for (const s of p.sheets) { s.revisions = []; s.items = s.items.filter(it => it.t !== 'rev'); }
            S.sheetId = p.sheets[0].id; S.sel.clear();
          });
          return true;
        }
      }]
    });
  };

  // 読み込みの進み具合（少し待っても終わらないときだけ出す）。「やめる」・Esc で止められる
  const STAGES = {
    convert: 'DWG を DXF に変換しています…（初回は、部品の読み込みに少し時間がかかります）',
    parse: 'ファイルを読んでいます…', index: '図形を調べています…', sheets: 'シートを探しています…'
  };
  const progress = (name, onCancel) => {
    let shown = false, done = false, p = null, stage = '', tick = null;
    const t0 = Date.now();
    const stop = () => { if (!done) { done = true; onCancel(); } };
    const render = () => { const el = $('#imStage'); if (el) el.textContent = `${STAGES[stage] || '読み込んでいます…'}（${Math.round((Date.now() - t0) / 1000)} 秒）`; };
    const timer = setTimeout(() => {
      shown = true;
      p = app.openDialog({
        title: '読み込んでいます',
        body: `<p><b>${esc(name)}</b></p><p id="imStage"></p><p class="note">大きな図面は、数十秒から数分かかることがあります。「やめる」で止められます。</p>`,
        buttons: [{ label: 'やめる', run() { stop(); return 'cancel'; } }]
      });
      // Esc でも、押した時点で止める（閉じた知らせは少し遅れて届くので、それを待たない）
      $('#dlg').addEventListener('cancel', stop, { once: true });
      render();
      tick = setInterval(render, 500);
      p.then(() => { clearInterval(tick); $('#dlg').removeEventListener('cancel', stop); stop(); });
    }, 300);
    return {
      stage(v) { stage = v; if (shown) render(); },
      async close() { done = true; clearTimeout(timer); if (shown) { $('#dlg').close(); await p; } }
    };
  };

  // DXF・DWG の読み込み：図形を「下絵」としてページに置く。図面集（同じ枠が並ぶもの）は、選んだシートを 1 枚ずつページにする
  D.dxfIn = async file => {
    if (file.size > IMPORT_MAX_BYTES) { app.toast(`ファイルが大きすぎます（${Math.round(IMPORT_MAX_BYTES / 1048576)}MB まで）。AutoCAD で要らない画層・ブロックを消すか、図面を分けてから保存してください`); return; }
    // DWG は直接読めないときの案内（DXF にする手順）
    const dwgGuide = (title, why) => app.openDialog({
      title,
      body: `<p><b>${esc(file.name)}</b> は DWG 形式です。${esc(why)}</p>
        <p>次のどちらかで DXF にしてから「DXF読込」で選んでください。</p>
        <ol>${DWG_TO_DXF.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
        <p class="note">ODA File Converter は、フォルダの中の DWG をまとめて DXF にできます。</p>`,
      buttons: [{ label: '閉じる', cls: 'primary', value: null }]
    });
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (err) { app.toast('ファイルを読めませんでした（大きすぎるか、ほかで開いています）'); return; }
    let ses = null;
    const prog = progress(file.name, () => { if (ses) ses.cancel(); });
    ses = startImport(bytes, { onStage: v => prog.stage(v) });
    bytes = null;
    let info;
    try { info = await ses.opened; } catch (err) {
      await prog.close();
      ses.close();
      if (err.code === 'cancelled') return;
      if (err.code === 'unavailable') dwgGuide('DWG は直接読めません', 'この開き方では、DWG を読む部品を読み込めません（公開URLで開くと、DWG をそのまま読めます）。');
      else if (err.code === 'loadfail') { console.warn('DWG を読む部品を読み込めませんでした：', err.message); dwgGuide('DWG を読む部品を読み込めませんでした', '通信の状態を確かめて、もう一度選んでください。それでも読めないときは、下の手順を使ってください。'); }
      else if (err.code === 'failed' && err.dwg) dwgGuide('DWG を読めませんでした', `${err.message}。壊れているか、対応していない版の DWG かもしれません。`);
      else app.toast(err.message);
      return;
    }
    await prog.close();
    if (!info.total) { ses.close(); app.toast('読み込める図形がありません（モデル空間に図形がありません）'); return; }
    const c = info.counts, fromDwg = info.fromDwg;
    const skipped = Object.entries(info.skipped);
    const base = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    const sheets = info.sheets, multi = sheets.length > 1;
    const inSheets = sheets.reduce((a, q) => a + (q.over ? 0 : q.shapes), 0);
    const nOver = sheets.filter(q => q.over).length;
    // 全部を選んでも上限に収まるときだけ、はじめから全部を選んでおく
    const allOn = multi && sheets.length - nOver <= IMPORT_MAX_SHEETS && inSheets <= IMPORT_MAX_SHAPES;
    const num = n => Number(n).toLocaleString();
    // 同じ札が 2 つ以上あるときは、並びの番号を添えて見分けられるようにする
    const dup = new Set(sheets.map(q => q.label)).size !== sheets.length;
    const nameOf = new Map(sheets.map((q, k) => [q.id, dup ? `${k + 1}枚め（${q.label}）` : q.label]));
    let busy = false, open = true;
    app.openDialog({
      title: fromDwg ? 'DWG を下絵として読み込む' : 'DXF を下絵として読み込む', wide: true,
      body: `<p><b>${esc(file.name)}</b>　版 ${esc(info.version || '不明')}／文字コード ${esc(info.encoding)}／図形 ${num(info.total)} 個（線 ${c.line}・折れ線 ${c.poly}・円 ${c.circle}・円弧 ${c.arc}・文字 ${c.text}）</p>
        ${fromDwg ? '<p class="note">DWG を、組み込みの LibreDWG で DXF に変換して読みました。まれに、文字や図形が抜けることがあります。おかしいときは、AutoCAD で DXF に保存したものを読み込んでください。</p>' : ''}
        ${info.truncated ? '<p class="note" style="color:#b3261e">このファイルは途中で切れているか、読めない行があります。読めた所までを読み込みます。</p>' : ''}
        ${skipped.length ? `<p class="note" style="color:#b3261e">読めなかった図形：${skipped.map(([k, n]) => `${esc(k)} ${n} 個`).join('、')}（模様のハッチング・画像などは読みません）</p>` : ''}
        ${multi ? `<h4>読み込むシート（${num(sheets.length)} 枚 見つかりました）</h4>
        <p class="note">図枠（${num(info.sheetSize[0])}×${num(info.sheetSize[1])} など）が並んでいるので、1 枚ずつに分けました。選んだシートを、1 枚ずつ新しいページにします（一度に ${IMPORT_MAX_SHEETS} 枚・形 ${num(IMPORT_MAX_SHAPES)} 個まで）。</p>
        <div id="dxSheets" style="display:grid;grid-template-columns:repeat(${dup ? 4 : 6},1fr);gap:2px 14px;max-height:22vh;overflow:auto">${sheets.map(q => `<label title="形 ${num(q.shapes)} 個"${q.over ? ' style="color:#b3261e"' : ''}><input type="checkbox" data-sheet="${q.id}" data-n="${q.shapes}"${allOn && !q.over ? ' checked' : ''}> ${esc(nameOf.get(q.id))}<span class="note">（${num(q.shapes)}${q.over ? '・多い' : ''}）</span></label>`).join('')}</div>
        <div class="btns"><button type="button" data-dxsheets="1">全部選ぶ</button><button type="button" data-dxsheets="0">全部はずす</button><span id="dxSheetSum" class="note"></span></div>
        ${nOver ? `<p class="note" style="color:#b3261e">赤いシート（${nOver} 枚）は、形が ${num(info.perSheet)} 個を超えます（盤の外形図・配置図など）。読み込むには、下の画層を減らしてください。はじめは選んでいません。</p>` : ''}
        ${info.outside ? `<label><input type="checkbox" data-sheet="${OUTSIDE}" data-n="${info.outside}"> 枠の外の図形（${num(info.outside)} 個）も、1 ページとして読み込む</label><br>` : ''}
        <label><input type="checkbox" id="dxWhole"> シートに分けずに、全体を 1 枚として読み込む（分け方が合わないとき）</label>` : ''}
        <h4>読み込む画層</h4>
        <div id="dxLayers" style="display:grid;grid-template-columns:repeat(3,1fr);gap:2px 14px;max-height:${multi ? 18 : 26}vh;overflow:auto">${info.layers.map(l => `<label><input type="checkbox" data-layer="${esc(l.name)}"${l.off ? '' : ' checked'}> ${esc(l.name)}（${l.count}）${l.off ? '　非表示' : ''}</label>`).join('')}</div>
        <div class="btns"><button type="button" data-dxall="1">全部選ぶ</button><button type="button" data-dxall="0">全部はずす</button></div>
        <h4>大きさ</h4>
        <label><input type="radio" name="dxSize" value="fit" checked> 枠に合わせる（図形の全体が枠に入る大きさ）</label><br>
        <label><input type="radio" name="dxSize" value="real"> 原寸（DXF の 1 単位＝${info.unitMm}mm）</label><br>
        <label><input type="radio" name="dxSize" value="scale"> 倍率を指定：原寸の <input type="text" id="dxScale" value="0.5" style="width:60px"> 倍</label>
        <h4>置き先</h4>
        <label><input type="radio" name="dxDest" value="new" checked> 新しいページ（いまのページの次）</label>　<label><input type="radio" name="dxDest" value="cur"> いまのページ</label>
        <p class="note">図形は「下絵」として置きます（選ぶ・動かす・消す・ばらす ができます）。図記号・配線としては読み取りません。${info.inWorker ? '' : 'この開き方では、20MB までの DXF を読めます。'}</p>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '読み込む', cls: 'primary', run() {
          if (busy) return false;
          const layers = [...document.querySelectorAll('#dxLayers [data-layer]:checked')].map(el => el.dataset.layer);
          const size = document.querySelector('#dlgBody [name=dxSize]:checked').value;
          const scale = size === 'scale' ? Number($('#dxScale').value) : 1;
          if (size === 'scale' && !(scale > 0)) { app.toast('倍率は 0.5 のように、0 より大きい数で入れてください'); return false; }
          const whole = !multi || $('#dxWhole').checked;
          const sheetIds = whole ? undefined : [...document.querySelectorAll('#dlgBody [data-sheet]:checked')].map(el => Number(el.dataset.sheet));
          if (!whole && !sheetIds.length) { app.toast('読み込むシートを選んでください'); return false; }
          const toNew = (!whole && sheetIds.length > 1) || document.querySelector('#dlgBody [name=dxDest]:checked').value === 'new';
          // 形にするのは別の処理（数が多いと少しかかる）。終わったら置いて、この画面を閉じる
          busy = true;
          const btn = document.querySelector('#dlgFoot button.primary');
          btn.disabled = true; btn.textContent = '作っています…';
          ses.build({ sheetIds, layers, mode: size === 'fit' ? 'fit' : 'scale', scale, whole }).then(built => {
            if (!open || !$('#dlg').open) return;
            const drafts = built.drafts;
            app.commit(() => {
              const p = S.project;
              let sheet = app.sheet(), first = null;
              // APT様式のページがある図面は「図枠のみ」、旧様式だけの図面はゾーン枠（チェックの項目を変えないため）
              const apt = hasApt(p);
              const codes = toNew && apt ? pageCodes(p.sheets.map(q => q.code).filter(Boolean), drafts.map(d => (d.tagged ? d.label : '')), 5) : [];
              let at = p.sheets.indexOf(sheet) + 1;
              drafts.forEach((d, k) => {
                const label = whole ? '' : (nameOf.get(d.id) || d.label);
                const name = label ? `${base} ${label}`.slice(0, 60) : base;
                if (toNew) sheet = addSheet(p, { frame: apt ? 'aptPlain' : 'zone', title: name, code: codes[k] || '' }, at++);
                const it = addItem(p, sheet, { t: 'draft', name, color: 'k', ...d.item });
                if (!first) first = { sheet, it };
              });
              S.sheetId = first.sheet.id;
              S.sel = new Set([first.it.id]);
            });
            app.view.fit();
            const d0 = drafts[0];
            const none = built.empty.length ? `。選んだ画層に図形が無いシート：${built.empty.slice(0, 8).join('、')}${built.empty.length > 8 ? ' ほか' : ''}` : '';
            if (drafts.length > 1) app.toast(`下絵を ${drafts.length} ページに置きました（形 ${num(built.total)} 個）${none}`);
            else app.toast(`下絵を置きました（形 ${num(d0.item.shapes.length)} 個、大きさ ${Math.round(d0.box.w)}×${Math.round(d0.box.h)}mm、倍率 ${Number(d0.scale.toFixed(4))}）${none}`);
            $('#dlg').close();
          }).catch(err => {
            if (!open) return;
            if (err.code === 'cancelled') return;
            // 読み込みの処理が止まった（時間切れ・記憶不足）ときは、続けられないので閉じる
            if (err.code === 'crashed') { $('#dlg').close(); app.toast(`${err.message}。もう一度ファイルを選んでください`); return; }
            busy = false; btn.disabled = false; btn.textContent = '読み込む';
            app.toast(err.message);
          });
          return false;
        }
      }],
      onOpen(body) {
        const sum = () => {
          const el = $('#dxSheetSum');
          if (!el) return;
          const on = [...body.querySelectorAll('[data-sheet]:checked')];
          const whole = $('#dxWhole').checked;
          const n = on.reduce((a, q) => a + Number(q.dataset.n), 0);
          const over = on.length > IMPORT_MAX_SHEETS || n > IMPORT_MAX_SHAPES;
          el.textContent = whole ? '　全体を 1 枚として読み込みます' : `　選んだシート ${num(on.length)} 枚・形 ${num(n)} 個${over ? '（多すぎます。減らしてください）' : ''}`;
          el.style.color = !whole && over ? '#b3261e' : '';
          body.querySelectorAll('[data-sheet]').forEach(q => { q.disabled = whole; });
          // 2 枚以上は、1 枚ずつ新しいページにする
          const cur = body.querySelector('[name=dxDest][value=cur]');
          const many = !whole && on.length > 1;
          cur.disabled = many;
          if (many && cur.checked) body.querySelector('[name=dxDest][value=new]').checked = true;
        };
        body.addEventListener('click', e => {
          const b = e.target.closest('[data-dxall]');
          if (b) body.querySelectorAll('#dxLayers [data-layer]').forEach(el => { el.checked = b.dataset.dxall === '1'; });
          const q = e.target.closest('[data-dxsheets]');
          if (q) { body.querySelectorAll('#dxSheets [data-sheet]').forEach(el => { el.checked = q.dataset.dxsheets === '1'; }); sum(); }
        });
        body.addEventListener('change', e => { if (e.target.matches('[data-sheet], #dxWhole')) sum(); });
        sum();
      }
    }).then(() => { open = false; ses.close(); });
  };

  // 下絵をばらす
  D.explode = it => {
    if (!it || it.t !== 'draft') return;
    const { items, rest } = explodeDraft(it);
    if (!items.length) { app.toast('ばらせる形（線・円・文字）がありません'); return; }
    if (items.length > 3000 && !confirm(`${items.length.toLocaleString()} 個の線・円・文字になります。数が多いと動きが重くなります。ばらしますか？（「元に戻す」で戻せます）`)) return;
    app.commit(() => {
      const sheet = app.sheet();
      sheet.items = sheet.items.filter(i => i.id !== it.id);
      const ids = [];
      for (const src of items) ids.push(addItem(S.project, sheet, src).id);
      if (rest.length) addItem(S.project, sheet, { t: 'draft', x: 0, y: 0, name: it.name ? `${it.name}（円弧など）` : '', color: it.color, shapes: rest });
      S.sel = new Set(ids.length <= 500 ? ids : []);
    });
    app.toast(`${items.length.toLocaleString()} 個の線・円・文字にばらしました${rest.length ? `（円弧・塗り ${rest.length} 個は下絵のまま残しました）` : ''}`);
  };
}
