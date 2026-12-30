// 報告メールの文（件名・本文）を、現場のデータから作る。送信はしない（画面に出して、コピーして使う）
import { fmtDate, fmtMD, youbi, today, round2 } from './util.js';
import { sekoshaOf } from './model.js';
import { dailyTotals } from './daily.js';
import { scheduleKpi, taskStatus, planDays, validDate } from './schedule.js';
import { dailyProgress } from './link.js';
import { isOverdue, todoStats } from './todo.js';

const pct = r => Math.round((+r || 0) * 100);
const lines = a => a.map(x => String(x ?? '').trim()).filter(Boolean);
// 客先の宛名：敬称がなければ「様」を付ける
const withSama = n => (/(様|殿|各位|御中|さん)\s*$/.test(n) ? n : `${n} 様`);

// 対象日の候補：日報のある日（新しい順）
// メールアプリで開くための mailto: の URL。
// to：メールアドレス（空白・カンマ・セミコロン区切りで複数。「名前 <アドレス>」でもよい。使えなかったものは bad に入れて返す）
// 長い URL は開けないメールアプリがあるので、max 文字を超えるときは本文を入れない（body: false。本文は呼ぶ側でコピーして貼り付けてもらう）
function readAddrs(to) {
  const good = [], bad = [];
  for (const part of String(to ?? '').normalize('NFKC').split(/[,;、\r\n]+/).map(x => x.trim()).filter(Boolean)) {
    const ws = part.split(/[\s<>"'()[\]]+/).filter(Boolean), ok = ws.filter(a => /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(a));
    good.push(...ok); if (!ok.length) bad.push(part); else bad.push(...ws.filter(a => a.includes('@') && !ok.includes(a)));
  }
  return { good, bad };
}
const addrsOf = to => readAddrs(to).good;

// 作り直した文（a → b）で変わった行だけを、直してある文（text）の中で入れ替える。行の数が変わるときは null
export function swapLines(text, a, b) {
  const x = a.split('\n'), y = b.split('\n'), out = text.split('\n');
  if (x.length !== y.length) return null;
  x.forEach((l, k) => { if (l === y[k]) return; const at = k < x.length / 2 ? out.indexOf(l) : out.lastIndexOf(l); if (at >= 0) out[at] = y[k]; });
  return out.join('\n');
}

// 署名：前後の空の行と、終わりの空白を落とす（行の頭の字下げは残す）
export const cleanSign = v => String(v ?? '').replace(/\r\n?/g, '\n').replace(/^(?:[^\S\n]*\n)+/, '').trimEnd();
// 直してある文の終わりの署名（old）を、新しい署名（next）に入れ替える。終わりが old でなければ null
export function swapSign(text, old, next) {
  const t = String(text).trimEnd();
  return old && t.endsWith(old) ? t.slice(0, -old.length) + next : null;
}

export function mailtoUrl({ to = '', subject = '', body = '' } = {}, max = 2000) {
  const { good: addrs, bad } = readAddrs(to);
  const enc = encodeURIComponent;
  const head = `mailto:${addrs.join(',')}?subject=${enc(String(subject))}`;
  const full = `${head}&body=${enc(String(body).replace(/\r?\n/g, '\r\n'))}`;
  return full.length <= max ? { url: full, body: true, to: addrs, bad } : { url: head, body: false, to: addrs, bad };
}

// 下書きファイル（.eml）。開くと、宛先・件名・本文の入った「送る前のメール」として、メールアプリで開く（X-Unsent: 1）。
// 本文が長くて mailto: に入らないときに使う。送信者・日時は入れない（メールアプリが入れる）。日本語は UTF-8 を base64 にして入れる
const b64 = str => { const u = new TextEncoder().encode(str); let bin = ''; for (const c of u) bin += String.fromCharCode(c); return btoa(bin); };
function encodedSubject(subject) {
  const s = String(subject).replace(/[\r\n]+/g, ' ');                 // 改行は入れない（行を足されないように）
  if (!/[^\x20-\x7e]/.test(s)) return s;
  const parts = []; let cur = '', bytes = 0;
  for (const ch of s) {                                                // 文字の途中で分けない（1つ 39 バイトまで → 「Subject: 」を足しても 1行 76 文字以内）
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > 39) { parts.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  if (cur) parts.push(cur);
  return parts.map(p => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}
export function mailEml({ to = '', subject = '', body = '' } = {}) {
  const addrs = addrsOf(to);
  const text = b64(String(body).replace(/\r?\n/g, '\r\n')).replace(/(.{76})(?=.)/g, '$1\r\n');
  return ['X-Unsent: 1', ...(addrs.length ? [`To: ${addrs.join(', ')}`] : []), `Subject: ${encodedSubject(subject)}`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', text, ''].join('\r\n');
}

export function reportDates(site) {
  return [...new Set((site?.daily || []).map(d => d?.date).filter(validDate))].sort().reverse();
}

// opt: { date: 対象日, kind: 'naibu'（社内向け）|'kyaku'（客先向け）, to: 宛先（空なら、社内は「関係者各位」、客先は現場情報の客先担当）,
//        from: 送信者（空なら、現場情報の当社担当）, sign: 登録した署名（空なら、会社名と送信者の2行）, todayIso }
// 返す値の sign：本文の終わりに入れた署名（あとで、署名だけを入れ替えるときに使う）
export function reportMail(site, opt = {}) {
  const i = site?.info || {};
  const date = validDate(opt.date) ? opt.date : today();
  const kyaku = opt.kind === 'kyaku';
  const to = String(opt.to || '').trim();
  const todayIso = opt.todayIso || today();
  const sekosha = sekoshaOf(i), tanto = String(opt.from || '').trim() || String(i.tanto || '').trim(); // 送信者（あいさつと署名に出す名前）
  const koji = String(i.koji || '').trim() || String(i.genba || '').trim();
  const day = `${fmtMD(date)}（${youbi(date)}）`;
  const out = [];

  // 宛先・あいさつ
  if (kyaku) {
    out.push(...lines([i.kyaku]), withSama(to || String(i.kyakuTanto || '').trim() || 'ご担当者'), '',
      `いつもお世話になっております。${sekosha}${tanto ? `の${tanto}` : ''}です。`);
  } else {
    out.push(to || '関係者各位', '', `お疲れ様です。${sekosha}${tanto ? ` ${tanto}` : ''}です。`);
  }
  out.push(`${koji ? `${koji}の、` : ''}${fmtDate(date)}（${youbi(date)}）の作業について、下記のとおり${kyaku ? 'ご報告いたします' : '報告します'}。`, '');
  // 工事名称（物件名）と現場：どの工事の報告かが、本文の頭でわかるようにする（客先向けは、現場名だけ）
  const kojiName = String(i.koji || '').trim(), genba = lines(kyaku ? [i.genba] : [i.kyaku, i.genba]).join(' ');
  const which = lines([kojiName && `工事名称：${kojiName}`, genba && `現場：${genba}`]);
  if (which.length) out.push(...which, '');

  // その日の日報（同じ作業日に2つ以上あれば、まとめる）
  const ds = (site?.daily || []).filter(d => d?.date === date);
  out.push('■ 作業内容');
  if (!ds.length) out.push('この日の日報は、まだありません。');
  else {
    const weather = [...new Set(lines(ds.map(d => d.weather)))].join('／');
    const by = {}; let people = 0, hours = 0, overtime = 0;
    for (const d of ds) {
      const t = dailyTotals(d);
      people += t.people; hours += t.hours; overtime += t.overtime;
      for (const [c, n] of Object.entries(t.byCompany)) by[c] = (by[c] || 0) + n;
    }
    const head = [];
    if (weather) head.push(`天候：${weather}`);
    if (people) {
      head.push(kyaku ? `作業者：${people}名` : `作業者：${people}名（${Object.entries(by).map(([c, n]) => `${c} ${n}名`).join('、')}）`);
      if (!kyaku) head.push(`作業時間：${round2(hours)}h`, `時間外：${round2(overtime)}h`);
    }
    if (head.length) out.push(head.join('　'));
    const work = lines(ds.map(d => d.work));
    out.push(work.length ? work.join('\n') : '（作業内容の記入なし）');
  }
  out.push('');

  // 工程の進捗（1日刻みの工程表。対象日の時点）
  const scheds = (site?.schedules || []).filter(s => s.unit === 'day' && (s.tasks || []).some(t => String(t.name || '').trim() && planDays(t)));
  if (scheds.length) {
    out.push(`■ 工程の進捗（${fmtMD(date)} 時点）`);
    const entered = ds.flatMap(d => dailyProgress(site, d)); // その日の日報で入れた進捗率
    for (const s of scheds) {
      const k = scheduleKpi(site, s, date);
      const diff = pct(k.actual) - pct(k.plan);
      out.push(`${scheds.length > 1 ? `${s.name}：` : ''}実績 ${pct(k.actual)}%（予定 ${pct(k.plan)}%、差 ${diff > 0 ? '+' : ''}${diff} ポイント）${k.late ? `　遅延 ${k.late} 件` : ''}`);
      const mine = entered.filter(x => x.s === s);
      for (const x of mine) out.push(`・${x.t.name}：${x.prog}%${taskStatus(x.t, date) === '遅延' ? '（遅延）' : ''}`);
      const late = s.tasks.filter(t => taskStatus(t, date) === '遅延' && !mine.some(x => x.t === t));
      for (const t of late.slice(0, 5)) out.push(`・遅延：${t.name}（予定 ${fmtMD(t.sd)}〜${fmtMD(validDate(t.ed) ? t.ed : t.sd)}、進捗 ${+t.prog || 0}%）`);
      if (late.length > 5) out.push(`・遅延：ほか ${late.length - 5} 件`);
      if (k.next) out.push(`次の検査・立会：${fmtMD(k.next.date)}（${youbi(k.next.date)}） ${k.next.name}`);
    }
    out.push('');
  }

  const next = lines(ds.map(d => d.next));
  if (next.length) out.push('■ 次回の作業', next.join('\n'), '');

  // 課題・連絡事項（社内向けは、未完了の TODO も。期限切れ・期限の近い順に 5 件まで）
  const issues = lines(ds.map(d => d.issues));
  const todos = site?.todos || [];
  const st = todoStats(todos, todayIso);
  const showTodo = !kyaku && st.open > 0;
  if (issues.length || showTodo) {
    out.push('■ 課題・連絡事項');
    if (issues.length) out.push(issues.join('\n'));
    if (showTodo) {
      out.push(`未完了の TODO：${st.open} 件（うち期限切れ ${st.overdue} 件）`);
      const open = todos.filter(t => t.status !== '完了' && String(t.content || '').trim())
        .sort((a, b) => (isOverdue(b, todayIso) - isOverdue(a, todayIso)) || String(a.due || '9999').localeCompare(String(b.due || '9999')));
      for (const t of open.slice(0, 5)) {
        const more = [t.tanto ? `対応者：${t.tanto}` : '', validDate(t.due) ? `期限：${fmtMD(t.due)}${isOverdue(t, todayIso) ? ' 期限切れ' : ''}` : ''].filter(Boolean).join('、');
        out.push(`・${String(t.content).trim().split(/\r?\n/)[0]}${more ? `（${more}）` : ''}`);
      }
      if (open.length > 5) out.push(`・ほか ${open.length - 5} 件`);
    }
    out.push('');
  }

  const sign = cleanSign(opt.sign) || ['-- ', sekosha, ...lines([tanto])].join('\n').trimEnd();
  out.push(kyaku ? '以上、よろしくお願いいたします。' : '以上、よろしくお願いします。', '', sign);
  // 件名：会社名（客先名）＋現場名、そのあとに工事名称（物件名）。現場名が工事名称に入っているときは、重ねない
  const site1 = String(i.genba || '').trim();
  const where = lines([i.kyaku, kojiName.includes(site1) ? '' : site1]).join(' ');
  const title = lines([where, kojiName]).join('　');
  return { subject: `【作業報告】${title || '（工事名称なし）'}　${day}`, body: out.join('\n'), sign };
}
