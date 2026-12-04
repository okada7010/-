// 印刷（PDF）・DXF・部品表・サンプル
import { renderSheet } from '../core/render.js';
import { toDxf } from '../core/dxf.js';
import { bomRows, bomCsv } from '../core/bom.js';
import { buildSampleApt } from '../core/sample.js';
import { zipStore } from '../core/zip.js';
import { pageLabel, defaultTitle } from '../core/pages.js';
import { serializeProject } from '../core/model.js';
import { embedUsed } from '../core/library.js';
import { DXF_TO_DWG, DWG_NOTES, dwgReadme } from '../core/dwgguide.js';
import { sheetNo } from '../core/model.js';
import { sheetSvg } from './view.js';
import { esc } from './panels.js';

const $ = s => document.querySelector(s);
const pad2 = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`; };
const safeName = s => (s || '無題').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

export function initOutput(app) {
  const { S, A } = app;
  const ctx = () => ({ frame: { company: S.lib.company, labels: S.lib.frameLabels, companyInfo: S.lib.companyInfo, logo: S.lib.logo } });

  const pickSheets = () => `<div class="note" style="margin-bottom:6px">出すページを選んでください。</div>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:2px 16px;max-height:40vh;overflow:auto">${S.project.sheets.map(s => `<label><input type="checkbox" data-sheet="${esc(s.id)}" checked> ${esc(pageLabel(S.project, s))}　${esc(defaultTitle(s) || '（題名なし）')}</label>`).join('')}</div>
    <div class="btns"><button type="button" data-allpg="1">全部選ぶ</button><button type="button" data-allpg="0">全部はずす</button></div>`;
  const chosen = () => [...document.querySelectorAll('#dlgBody [data-sheet]:checked')].map(c => S.project.sheets.find(s => s.id === c.dataset.sheet)).filter(Boolean);
  const bindAll = body => body.addEventListener('click', e => {
    const b = e.target.closest('[data-allpg]');
    if (b) body.querySelectorAll('[data-sheet]').forEach(c => { c.checked = b.dataset.allpg === '1'; });
  });

  A.print = () => app.openDialog({
    title: 'PDF・印刷',
    body: `${pickSheets()}
      <h4>用紙</h4>
      <label><input type="radio" name="paper" value="A3" checked> A3 横（原寸）</label>　<label><input type="radio" name="paper" value="A4"> A4 横（同じ図を縮めて出す）</label>
      ${S.checks && S.checks.length ? `<p class="note" style="color:#b3261e">出図前チェックに ${S.checks.length} 件あります。出す前に確かめてください。</p>` : ''}
      <p class="note">「印刷する」を押すと、ブラウザの印刷画面が開きます。プリンターで「PDFに保存」を選ぶと PDF になります（用紙は上で選んだもの、余白なし、倍率 100%）。PDF の名前の初期値は「日付_顧客_図面名称」です。</p>`,
    buttons: [{ label: 'やめる', value: null }, {
      label: '印刷する', cls: 'primary', run() {
        const list = chosen();
        if (!list.length) { app.toast('ページを選んでください'); return false; }
        const a4 = document.querySelector('#dlgBody [name=paper]:checked').value === 'A4';
        const [w, h] = a4 ? ['297mm', '210mm'] : ['420mm', '297mm'];
        let st = $('#printPage');
        if (!st) { st = document.createElement('style'); st.id = 'printPage'; document.head.appendChild(st); }
        st.textContent = `@media print { @page { size: ${a4 ? 'A4' : 'A3'} landscape; margin: 0; } #printArea .pg { width: ${w}; height: ${h}; } }`;
        $('#printArea').innerHTML = list.map(s => `<div class="pg">${sheetSvg(renderSheet(S.project, s, ctx()), { print: true, width: w, height: h })}</div>`).join('');
        // 印刷の間だけ、題名を「日付_顧客_図面名称」にする（PDF の保存名の初期値になる）
        setTimeout(() => { const old = document.title; document.title = app.baseName(); try { window.print(); } finally { document.title = old; } }, 50);
        return true;
      }
    }],
    onOpen: bindAll
  });

  A.dxf = () => app.openDialog({
    title: '書き出し（JSON・DXF・DWG）',
    body: `<h4>形式</h4>
      <label><input type="radio" name="outFmt" value="json"> JSON（この CAD の保存形式。あとで続きを描ける。全ページ）</label><br>
      <label><input type="radio" name="outFmt" value="dxf" checked> DXF（AutoCAD・Jw_cad で開く）</label><br>
      <label><input type="radio" name="outFmt" value="dwg"> DWG（AutoCAD 用。DXF を zip で出して、AutoCAD か変換ソフトで DWG にする）</label>
      <div id="outDwgNote" hidden class="note" style="border:1px solid #c9d3e0;border-radius:6px;padding:6px 10px;margin:6px 0">
        <b>DWG にする手順</b>（同じ内容の「DWGにする手順.txt」が zip に入ります）
        <ol style="margin:4px 0 4px 18px">${DXF_TO_DWG.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
        ${DWG_NOTES.map(s => `・${esc(s)}`).join('<br>')}
      </div>
      <div id="outPages">${pickSheets()}</div>
      <div id="outDxfOpts"><h4>相手のCAD</h4>
      <label><input type="radio" name="dxfTarget" value="autocad" checked> AutoCAD 向け（日本語は Unicode の形。文字の形は MS ゴシック）</label><br>
      <label><input type="radio" name="dxfTarget" value="jwcad"> Jw_cad 向け（日本語は Shift_JIS）</label>
      <h4>まとめ方</h4>
      <label><input type="radio" name="dxfSplit" value="one" checked> 1つのファイル（ページを横に 440mm ずつ並べる）</label><br>
      <label><input type="radio" name="dxfSplit" value="zip"> ページごとに分ける（「ページコード.dxf」を zip にまとめる）</label>
      <p class="note">DXF R12、単位 mm、用紙と同じ 1:1。会社ロゴの画像は出ません（会社名の文字になります）。画層：FRAME（図枠）・SYMBOL（図記号）・WIRE（配線）・TEXT（文字）・AUX（補助線）・REV（改訂）。</p></div>`,
    buttons: [{ label: 'やめる', value: null }, {
      label: '書き出す', cls: 'primary', run() {
        const fmt = document.querySelector('#dlgBody [name=outFmt]:checked').value;
        if (fmt === 'json') {
          embedUsed(S.project, S.lib);
          app.download(`${app.baseName()}.json`, serializeProject(S.project), 'application/json');
          return true;
        }
        const list = chosen();
        if (!list.length) { app.toast('ページを選んでください'); return false; }
        if (fmt === 'dwg') {
          // DWG：AutoCAD 向けの DXF をページごとに分け、変換の手順と一緒に zip にする
          const used = new Set();
          const files = list.map(s => {
            let name = pageLabel(S.project, s);
            for (let k = 2; used.has(name); k++) name = `${pageLabel(S.project, s)}_${k}`;
            used.add(name);
            return { name: `${name}.dxf`, data: toDxf([{ name: s.title, prims: renderSheet(S.project, s, ctx()) }], { target: 'autocad' }) };
          });
          files.push({ name: 'DWGにする手順.txt', data: new TextEncoder().encode(dwgReadme(`${S.project.info.customer || ''} ${S.project.info.name}　DWG 変換用の DXF`.trim())) });
          app.download(`${app.baseName()}_DWG変換用.zip`, zipStore(files), 'application/zip');
          app.toast('DXF を zip で保存しました。zip の中の「DWGにする手順.txt」のとおりに、AutoCAD か ODA File Converter で DWG にしてください');
          return true;
        }
        const target = document.querySelector('#dlgBody [name=dxfTarget]:checked').value;
        const pages = list.map(s => ({ name: s.title, prims: renderSheet(S.project, s, ctx()) }));
        if (document.querySelector('#dlgBody [name=dxfSplit]:checked').value === 'zip') {
          const used = new Set();
          const files = list.map((s, i) => {
            let name = pageLabel(S.project, s);
            for (let k = 2; used.has(name); k++) name = `${pageLabel(S.project, s)}_${k}`;
            used.add(name);
            return { name: `${name}.dxf`, data: toDxf([pages[i]], { target }) };
          });
          app.download(`${app.baseName()}.zip`, zipStore(files), 'application/zip');
          return true;
        }
        app.download(`電気図面CAD_${safeName(S.project.info.name)}_${target === 'jwcad' ? 'Jw_cad' : 'AutoCAD'}_${stamp()}.dxf`, toDxf(pages, { target }), 'application/dxf');
        return true;
      }
    }],
    onOpen(body) {
      bindAll(body);
      const sync = () => {
        const fmt = body.querySelector('[name=outFmt]:checked').value;
        body.querySelector('#outDwgNote').hidden = fmt !== 'dwg';
        body.querySelector('#outPages').hidden = fmt === 'json';
        body.querySelector('#outDxfOpts').hidden = fmt !== 'dxf';
      };
      body.addEventListener('change', e => { if (e.target.name === 'outFmt') sync(); });
      sync();
    }
  });

  A.bom = () => {
    const rows = bomRows(S.project);
    app.openDialog({
      title: `部品表　${S.project.info.name}`, wide: true,
      body: rows.length ? `<table class="tbl"><thead><tr><th>記号</th><th>品名</th><th>型式</th><th>メーカー</th><th>数量</th><th>ページ</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.tag)}</td><td>${esc(r.name)}</td><td>${esc(r.model)}</td><td>${esc(r.maker)}</td><td>${r.qty}</td><td>${esc(r.pages)}</td></tr>`).join('')}</tbody></table>
        <p class="note">記号の付いた部品（本体・単独）を、品名・型式・メーカーでまとめています。接点は本体に含めて数えません。型式・メーカーは部品のプロパティの「属性」で入れます。</p>` : '<p class="empty">記号の付いた部品がありません。</p>',
      buttons: [{
        label: 'CSVで保存（Excel用）', run() {
          const t = `${new Date().getFullYear()}年${pad2(new Date().getMonth() + 1)}月${pad2(new Date().getDate())}日`;
          app.download(`電気図面CAD_部品表_${safeName(S.project.info.name)}_${stamp()}.csv`, bomCsv(rows, ['電気図面CAD 部品表', S.project.info.name, t]), 'text/csv');
          return false;
        }
      }, { label: '閉じる', cls: 'primary', value: null }]
    });
  };

  A.sample = () => {
    if (!confirm('いまの図面一式をサンプルに置き換えます。よろしいですか？（「元に戻す」で戻せます）')) return;
    app.commit(() => { S.project = buildSampleApt(); S.sheetId = S.project.sheets[0].id; S.sel.clear(); });
    app.view.fit();
  };
}
