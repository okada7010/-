// Ver2.0（APT様式）の画面：図面番号の組み立て、I/O 表、表、配線仕様、部品表、会社情報、新しい盤。
import { esc } from './panels.js';

const $ = s => document.querySelector(s);
const pad2 = n => String(n).padStart(2, '0');

export function initDialogs(app) {
  const { S } = app;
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
}
