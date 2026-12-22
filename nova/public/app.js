// NOVA の画面。サーバーの出来事（SSE）を映し、声と文字のやりとりを受け持つ。
import { parseAnswer, isStopWord, isEcho, isFiller, heardKind } from './answer.js';
import { createFace } from './face.js';
import { createSpeech } from './speech.js';

const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="nova-token"]').content;
const defaultRate = Number(document.querySelector('meta[name="nova-rate"]').content) || 1.1;

const STATUS = {
  idle: '待機しています', listening: '聞いています', thinking: '考えています',
  working: '作業しています', speaking: '話しています', confirming: '確認を待っています',
};

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem('nova-prefs')) ?? {}; } catch { return {}; }
}
const prefs = { voice: '', rate: defaultRate, speakOn: true, convo: true, cues: true, barge: true, pitch: 1, ...loadPrefs() };
const savePrefs = () => { try { localStorage.setItem('nova-prefs', JSON.stringify(prefs)); } catch { /* 保存できなくても動く */ } };

const face = createFace($('face'));
const speech = createSpeech({ rate: prefs.rate, pitch: prefs.pitch, token });
speech.setVoice(prefs.voice);

let serverState = 'idle';
let listening = false;
let speaking = false;
let speakingCount = 0; // 読み上げが重なっても、最後の 1 つが終わるまで「話している」とする
let lastCue = 0;
const pending = new Map(); // 確認の id → { el, info, asked }
let voiceQueue = Promise.resolve();
let lastHearError = '';
let looping = false;
let needClick = false;
const count = { talk: 0, tool: 0, yes: 0, no: 0 };
let workStart = 0;
let connected = false;

const two = (n) => String(n).padStart(2, '0');
function renderGauges() {
  const now = new Date();
  $('clock').textContent = `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
  $('date').textContent = `${now.getFullYear()}年${two(now.getMonth() + 1)}月${two(now.getDate())}日`;
  const sec = workStart ? Math.floor((Date.now() - workStart) / 1000) : 0;
  $('elapsed').textContent = `作業時間 ${two(Math.floor(sec / 60))}:${two(sec % 60)}`;
  $('talk-count').textContent = String(count.talk);
  $('tool-count').textContent = String(count.tool);
  $('confirm-count').textContent = String(count.yes + count.no);
  $('confirm-split').textContent = `はい ${count.yes} ／ いいえ ${count.no}`;
  $('lamp-server').dataset.on = String(connected);
  $('lamp-mic').dataset.on = String(speech.supported.listen);
  $('lamp-voice').dataset.on = String(speech.supported.speak && prefs.speakOn);
}

function render() {
  // 会話モードでは作業中も「止めて」を聞いているが、表示は「作業しています」のままにする
  const s = speaking ? 'speaking' : listening && serverState !== 'thinking' && serverState !== 'working' ? 'listening' : serverState;
  document.body.dataset.state = s;
  $('status').textContent = STATUS[s] ?? '';
  face.setState(s);
  $('mic').textContent = listening ? '聞き取りをやめる' : pending.size > 0 ? '声で答える' : '押して話す';
  const busy = serverState !== 'idle';
  $('mic').hidden = prefs.convo;
  $('mic').disabled = !speech.supported.listen || (busy && pending.size === 0 && !listening);
  $('convo').textContent = prefs.convo ? '会話モード：入' : '会話モード：切';
  $('convo').setAttribute('aria-pressed', String(prefs.convo));
  $('convo').disabled = !speech.supported.listen;
  $('convo-note').hidden = !(prefs.convo && needClick);
  $('text').disabled = busy;
  $('form').querySelector('button').disabled = busy;
  $('no-confirm').hidden = pending.size > 0;
  renderGauges();
}

function addLog(kind, who, text) {
  const li = document.createElement('li');
  li.className = kind;
  const w = document.createElement('span'); w.className = 'who'; w.textContent = who;
  const t = document.createElement('span'); t.textContent = text;
  li.append(w, t);
  $('log').append(li);
  li.scrollIntoView({ block: 'end' });
}
function addActivity(label, detail) {
  const li = document.createElement('li');
  const a = document.createElement('span'); a.className = 'a-label'; a.textContent = label;
  const d = document.createElement('span'); d.className = 'a-detail'; d.textContent = detail;
  li.append(a, d);
  const list = $('activity');
  list.prepend(li);
  while (list.children.length > 50) list.lastChild.remove();
}

async function post(path, body = {}) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      return { ok: false, error: j.error ?? '送れませんでした' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'サーバーにつながりません。NOVA のサーバーが動いているか確かめてください' };
  }
}

// 割り込み：会話モードで、NOVA が話している途中でも聞く
// PC の中の聞き取りでは、速いとき（SenseVoice か GPU）だけ割り込みを聞く。CPU の Whisper は、
// 読み上げを拾った分を文字にするだけで手一杯になるので、話し終わるまで聞かない
let sttFast = false;
const bargeOn = () => prefs.convo && prefs.barge && (speech.engine !== 'whisper' || sttFast);
const spokenLog = []; // 最近の読み上げ。マイクが拾った自分の声を見分けるのに使う
const spokenRecent = () => spokenLog.filter((e) => Date.now() - e.end < 4000).map((e) => e.text).join('。');

async function speak(text) {
  if (!prefs.speakOn || !speech.supported.speak) return;
  // 割り込みを聞くときは、話している間も聞き続ける（自分の声は isEcho で見分ける）。確認の間は聞かない
  if (!(bargeOn() && pending.size === 0)) speech.stopListening();
  const entry = { text, end: Infinity };
  spokenLog.push(entry);
  while (spokenLog.length > 6) spokenLog.shift();
  speakingCount++; speaking = true; render();
  try { await speech.speak(text); } finally { entry.end = Date.now(); speakingCount--; speaking = speakingCount > 0; render(); }
}

// 声かけ（「作業に入ります」など）。順に話す。返事や確認を話し始めたら、残りの声かけはやめる。
let cueChain = Promise.resolve();
let mainSpeaking = 0;
function cue(text, { onlyWhileWorking = false } = {}) {
  if (!prefs.cues) return;
  lastCue = Date.now();
  cueChain = cueChain.then(async () => {
    if (!prefs.cues || mainSpeaking > 0 || pending.size > 0) return;
    if (onlyWhileWorking && serverState !== 'working') return;
    await speak(text);
  }).catch(() => {});
}
// 返事と確認の読み上げ。声かけより優先する（speak は、前の読み上げを止めてから話す）。
async function speakMain(text) {
  mainSpeaking++;
  try { await speak(text); } finally { mainSpeaking--; }
}

// 返事の読み上げ（2.16 から）。書いている途中の文（say-part）と、最後の残り（say）を順に読む。
// 並んでいるあいだは「話している」とみなす（文と文の間に聞き取りを始めないため）
let replyChain = Promise.resolve();
let replyGen = 0;
function speakReply(text) {
  if (!text || !text.trim()) return;
  const g = replyGen;
  mainSpeaking++; speakingCount++; speaking = true; render();
  replyChain = replyChain.then(() => (g === replyGen ? speak(text) : null)).catch(() => {}).finally(() => {
    mainSpeaking--; speakingCount--; speaking = speakingCount > 0; render();
  });
}
// 読み上げを止め、並んでいる文も捨てる
function stopReply() { replyGen++; speech.stopSpeaking(); }

// quiet：会話モードの聞き取り。失敗しても会話の欄には出さず、lastHearError に入れる。
// pauseMs：話し終わったとみなす無音の長さ（2.14 で 1.3 秒から 0.9 秒に短くした）
async function hear({ quiet = false, pauseMs = 900, onInterim = null, filter = null } = {}) {
  if (!quiet) stopReply();
  lastHearError = '';
  listening = true; if (!quiet) $('heard').textContent = ''; render();
  try {
    return await speech.listen((t, meta) => { if (onInterim && onInterim(t, meta) === false) return; $('heard').textContent = t; }, { pauseMs, ...(filter ? { filter, busy: () => speaking } : {}) });
  } catch (e) {
    lastHearError = e.message || 'error';
    if (quiet) return '';
    const why = e.message === 'not-allowed' || e.message === 'service-not-allowed'
      ? 'マイクが許可されていません。ブラウザのアドレス欄の左から、マイクを許可してください'
      : e.message === 'network' ? '聞き取りのサービスにつながりません。文字で入力してください'
        : e.message === 'audio-capture' ? 'マイクが見つかりません。文字で入力してください'
          : '聞き取れませんでした。もう一度お願いします';
    addLog('err', 'お知らせ', why);
    return '';
  } finally {
    listening = false; render();
  }
}

async function sendText(text) {
  const t = text.trim();
  if (!t) return false;
  const r = await post('/say', { text: t });
  if (!r.ok) addLog('err', 'お知らせ', r.error);
  return r.ok;
}

// ── 会話モード：話しかけたら自動で送り、NOVA が答え終わったらまた聞く
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HEAR_WHY = {
  'not-allowed': 'マイクが許可されていません。ブラウザのアドレス欄の左から、マイクを許可してください',
  'service-not-allowed': 'マイクが許可されていません。ブラウザのアドレス欄の左から、マイクを許可してください',
  network: '聞き取りのサービスにつながりません',
  'audio-capture': 'マイクが見つかりません',
};
async function convoLoop() {
  if (looping) return;
  looping = true;
  try {
    while (prefs.convo && speech.supported.listen) {
      // 聞かないとき：NOVA が話している、確認を声で聞いている、考えている、サーバーにつながっていない
      if ((speaking && !bargeOn()) || listening || pending.size > 0 || !connected || serverState === 'thinking' || serverState === 'confirming') { await sleep(200); continue; }
      const started = Date.now();
      let barged = false;
      let stopHeard = false; // 読み上げの途中に「止めて」「ストップ」が聞こえた
      // PC の中の聞き取り：文字になった区切りごとに、NOVA の読み上げを拾ったものか、人の声かを見分ける
      const filter = (x) => {
        const kind = heardKind(x, spokenRecent());
        const cut = () => { if (speaking && bargeOn()) { barged = true; stopReply(); } };
        if (kind === 'stop') { if (!speaking) return x; stopHeard = true; cut(); return ''; }
        if (kind === 'over') { cut(); return ''; }
        if (kind === 'voice') { if (x.trim().length >= 2) cut(); return x; }
        return ''; // 読み上げを拾ったもの・どちらとも言えないもの
      };
      // 話している途中に人の声が聞こえたら、すぐ読み上げを止める。自分の声なら画面にも出さない
      let t = (await hear({ quiet: true, filter, onInterim: (x, meta) => {
        if (meta?.pending) return !speaking || barged; // 「聞き取っています」などの様子。読み上げの間は出さない
        if (isEcho(x, spokenRecent())) return false;
        if (speaking && bargeOn() && x.trim().length >= 2) { barged = true; stopReply(); }
        return true;
      } })).trim();
      if (!prefs.convo) break;
      // Whisper では途中の文字が無いので、文字になってから割り込みかどうかを決める
      if (!barged && speaking && bargeOn() && t.length >= 2 && !isEcho(t, spokenRecent())) { barged = true; stopReply(); }
      if (lastHearError) {
        const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
        if (!active) { needClick = true; render(); break; } // まだ画面に触れていない。クリックを待つ
        prefs.convo = false; savePrefs(); speech.releaseMic();
        addLog('err', 'お知らせ', `${HEAR_WHY[lastHearError] ?? '聞き取りを続けられませんでした'}。会話モードを切りました。文字で入力するか、「会話モード」を押し直してください`);
        break;
      }
      if (stopHeard && serverState === 'working') stopAll(); // 返事の読み上げを止めただけなら、作業はそのまま
      if (stopHeard && t.length < 2) {
        // 「ストップ」だけ。何も送らない
      } else if (t.length >= 2 && (!speaking || barged) && pending.size === 0 && !isEcho(t, spokenRecent()) && !isFiller(t)) {
        if (barged && isStopWord(t)) {
          if (serverState === 'working') stopAll(); // 返事の読み上げを止めただけなら、何も送らない
        } else if (serverState === 'idle') {
          if (await sendText(t)) { for (let i = 0; i < 10 && serverState === 'idle'; i++) await sleep(100); }
        } else if (serverState === 'working' && isStopWord(t)) {
          stopAll();
        }
      }
      $('heard').textContent = '';
      if (t === '' && Date.now() - started < 400) await sleep(600); // 何も聞こえずにすぐ終わる聞き取りを、休みなく繰り返さない
    }
  } finally {
    looping = false; render();
  }
}
function stopAll() { stopReply(); speech.stopListening(); post('/stop'); }

async function answer(id, yes) {
  const c = pending.get(id);
  if (!c) return;
  for (const b of c.el.querySelectorAll('button')) b.disabled = true;
  stopReply(); speech.stopListening();
  const r = await post('/answer', { id, yes });
  if (!r.ok) for (const b of c.el.querySelectorAll('button')) b.disabled = false;
}

// 確認を声で聞く。答えが「はい」「いいえ」以外なら 1 回だけ聞き直し、あとはボタンを待つ。
async function askByVoice(id) {
  const c = pending.get(id);
  if (!c || c.asked) return;
  c.asked = true;
  // 言葉を覚えるかの質問は危なくないので、「はい」「いいえ」で答えられる
  const soft = c.info.kind === 'word';
  const strict = prefs.convo && !soft;
  const how = strict ? '実行するなら「実行して」、やめるなら「やめて」と言ってください' : soft ? '「はい」か「いいえ」で答えてください' : '実行してよいですか';
  if (soft) await speakMain(`${c.info.question}。${how}`);
  else await speakMain(c.info.detail.length > 80 ? `${c.info.label}。くわしい内容は画面を見てください。${how}` : `${c.info.label}。${c.info.detail}。${how}`);
  if (!speech.supported.listen) return;
  // 会話モードでは、確認が終わる（答える・時間切れ）まで聞き続ける。聞き直しの声は 2 回まで。
  // 押して話すモードでは、2 回聞いて分からなければボタンを待つ。
  let reprompts = 0;
  const keep = strict || (soft && prefs.convo);
  for (let i = 0; keep || i < 2; i++) {
    if (!pending.has(id) || (keep && !prefs.convo)) return;
    const started = Date.now();
    const heardText = await hear({ pauseMs: 700 }); // 答えは短いので、早めに締める
    if (!pending.has(id)) return;
    if (lastHearError) return; // 聞き取りが使えない。ボタンを待つ
    const a = parseAnswer(heardText, { strict });
    if (a) return answer(id, a === 'yes');
    if (heardText.trim() !== '' || !strict) {
      if (reprompts++ < (keep ? 2 : 1)) await speakMain(strict ? '「実行して」か「やめて」で答えてください' : 'はい、か、いいえ、で答えてください');
    }
    if (Date.now() - started < 400) await sleep(600);
  }
}

function showConfirm(info) {
  if (pending.has(info.id)) return;
  const el = document.createElement('div'); el.className = 'confirm';
  const l = document.createElement('p'); l.className = 'c-label'; l.textContent = info.kind === 'word' ? info.question : `${info.label}。実行してよいですか`;
  const d = document.createElement('p'); d.className = 'c-detail'; d.textContent = info.detail;
  const bs = document.createElement('div'); bs.className = 'c-buttons';
  const y = document.createElement('button'); y.type = 'button'; y.className = 'yes'; y.textContent = 'はい';
  const n = document.createElement('button'); n.type = 'button'; n.className = 'no'; n.textContent = 'いいえ';
  y.addEventListener('click', () => answer(info.id, true));
  n.addEventListener('click', () => answer(info.id, false));
  bs.append(y, n); el.append(l, d, bs);
  $('confirms').append(el);
  pending.set(info.id, { el, info, asked: false });
  render();
  // 確認が重なっても、声では 1 件ずつ順に聞く
  voiceQueue = voiceQueue.then(() => askByVoice(info.id)).catch(() => {});
}

// ── サーバーの出来事
const es = new EventSource(`/events?t=${encodeURIComponent(token)}`);
es.onopen = () => { $('link').hidden = true; connected = true; renderGauges(); };
es.onerror = () => { $('link').hidden = false; connected = false; renderGauges(); };
const on = (name, fn) => es.addEventListener(name, (e) => fn(JSON.parse(e.data)));
on('state', (d) => {
  if (d.state !== 'idle' && serverState === 'idle') workStart = Date.now();
  if (d.state === 'working' && serverState === 'thinking') cue('作業に入ります。', { onlyWhileWorking: true });
  if (d.state === 'idle') workStart = 0;
  serverState = d.state;
  if (d.state === 'idle') { for (const c of pending.values()) c.el.remove(); pending.clear(); }
  render();
});
on('user', (d) => { addLog('me', 'あなた', d.text); $('heard').textContent = ''; cue('承知しました。'); });
on('activity', (d) => { if (!['NOVA', '言葉', 'モデル', '深さ', '日報', '更新'].includes(d.label)) count.tool++; addActivity(d.label, d.detail); renderGauges(); });
on('confirm', showConfirm);
on('confirm_done', (d) => {
  const c = pending.get(d.id);
  if (!c) return;
  c.el.remove(); pending.delete(d.id);
  if (c.info.kind !== 'word') {
    if (d.yes) count.yes++; else count.no++;
    addActivity(d.yes ? '「はい」と答えました' : '「いいえ」としました', c.info.label);
  }
  if (listening) speech.stopListening();
  render();
});
on('say', (d) => { if (!d.isError && !d.stopped && !d.greeting) count.talk++; addLog(d.isError ? 'err' : 'bot', 'NOVA', d.text); speakReply(d.speakFrom ? d.text.slice(d.speakFrom) : d.text); });
// 書いている途中の返事のうち、書き終わった文。先に読み上げる（会話の欄には、最後の say でまとめて出す）
on('say-part', (d) => speakReply(d.text));

// ── 操作
$('mic').addEventListener('click', async () => {
  if (listening) { speech.stopListening(); return; }
  if (pending.size > 0) {
    const id = pending.keys().next().value;
    stopReply();
    const a = parseAnswer(await hear());
    if (a) answer(id, a === 'yes'); else if (pending.has(id)) speak('はい、か、いいえ、で答えてください');
    return;
  }
  const t = await hear();
  if (t) sendText(t);
});
$('stop').addEventListener('click', stopAll);
$('convo').addEventListener('click', () => {
  prefs.convo = !prefs.convo; savePrefs();
  needClick = false;
  if (prefs.convo) convoLoop(); else { speech.releaseMic(); $('heard').textContent = ''; }
  render();
});
// ブラウザは、画面に一度触れるまで声の入出力を止めていることがある。最初のクリックで会話を始める
document.addEventListener('click', () => { if (prefs.convo && needClick) { needClick = false; render(); convoLoop(); } });
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('text').value;
  if (!v.trim()) return;
  $('text').value = '';
  stopReply();
  sendText(v);
});
$('new').addEventListener('click', async () => {
  stopReply(); speech.stopListening();
  const r = await post('/new');
  if (!r.ok) { addLog('err', 'お知らせ', r.error); return; }
  $('log').replaceChildren(); $('activity').replaceChildren(); $('heard').textContent = '';
  count.talk = 0; count.tool = 0; count.yes = 0; count.no = 0; renderGauges();
});

const postJson = async (url, body) => {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { ok: false }; }
};

// ── 聞き取りの方法（Whisper か、ブラウザか）
const STT_NOTE = {
  ready: (w) => `${w.model === 'sensevoice' ? 'SenseVoice' : 'Whisper'} で聞き取っています（${w.model}・${w.device === 'cuda' ? 'GPU' : 'CPU'}）。音声は PC の外へ出ません。`,
  loading: () => 'Whisper を準備しています（初めてのときは、モデルのダウンロードに数分かかります）。その間はブラウザで聞き取ります。',
  error: (w) => `Whisper を使えません：${w.error}。ブラウザで聞き取ります。`,
  off: () => 'ブラウザで聞き取っています。',
};
let sttTimer = null;
let sttErrorShown = '';
async function sttCall(body = {}) {
  try {
    const r = await fetch('/stt-engine', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return null; }
}
// サーバーの設定と Whisper の状態に合わせて、聞き取りの方法を決める。準備中なら、できるまで見に行く
async function syncStt(body) {
  clearTimeout(sttTimer);
  const j = await sttCall(body);
  if (!j || !j.ok) { if (j?.error) addLog('err', 'お知らせ', j.error); return; }
  $('stt-engine').value = j.engine;
  const w = j.whisper ?? { state: 'off' };
  const local = j.engine === 'whisper' || j.engine === 'sensevoice'; // PC の中で文字にする
  const use = local && w.state === 'ready';
  speech.setEngine(use ? 'whisper' : 'browser');
  sttFast = use && (w.model === 'sensevoice' || w.device === 'cuda');
  $('stt-note').textContent = local ? (STT_NOTE[w.state] ?? STT_NOTE.off)(w) : STT_NOTE.off();
  if (local && w.state === 'error' && sttErrorShown !== w.error) { sttErrorShown = w.error; addLog('err', 'お知らせ', `Whisper を使えません：${w.error}。ブラウザで聞き取ります`); }
  if (local && w.state === 'loading') sttTimer = setTimeout(() => syncStt(), 3000);
  showVoice(w, use);
  renderGauges();
}

// ── 自分の声だけに反応する（Whisper のとき）
let voiceOn = false;
let voiceWarned = false;
function showVoice(w, usingWhisper) {
  const sp = w?.speaker;
  const ready = usingWhisper && sp?.available;
  $('voice-only').checked = voiceOn;
  $('voice-enroll').disabled = !ready;
  $('voice-forget').disabled = !ready || !sp?.enrolled;
  let note;
  if (!usingWhisper) note = '聞き取りが Whisper のときだけ使えます。ブラウザの聞き取りでは、だれの声にも反応します。';
  else if (!sp) note = 'Whisper を準備しています。';
  else if (!sp.available) note = sp.error ? `声の聞き分けを使えません：${sp.error}（SETUP_WHISPER.bat をもう一度実行してください）` : '声の聞き分けを準備しています（初めてのときは、約 40MB のダウンロードがあります）。';
  else if (!sp.enrolled) note = 'まだ声が登録されていません。「声を登録する」を押して、10 秒ほどふつうに話してください。';
  else note = voiceOn ? '登録した声だけに反応します。ほかの人の声は聞き流します（「はい」など短い返事は聞き分けずに通します）。' : '声は登録済みです。チェックを入れると、登録した声だけに反応します。';
  $('voice-note').textContent = note;
  // 「自分の声だけ」にしているのに、Whisper が使えずブラウザで聞いているときは、一度だけ知らせる
  if (voiceOn && !usingWhisper && !voiceWarned && w?.state !== 'loading') { voiceWarned = true; addLog('err', 'お知らせ', 'いまはブラウザで聞き取っているので、「自分の声だけ」は効いていません。だれの声にも反応します'); }
  if (usingWhisper) voiceWarned = false;
  if (usingWhisper && sp && !sp.available && !sp.error) { clearTimeout(sttTimer); sttTimer = setTimeout(() => syncStt(), 3000); }
}
postJson('/voice-only', {}).then((j) => { if (j.ok) { voiceOn = j.on; $('voice-only').checked = voiceOn; } });
$('voice-only').addEventListener('change', async () => {
  const j = await postJson('/voice-only', { on: $('voice-only').checked });
  if (j.ok) voiceOn = j.on; else addLog('err', 'お知らせ', j.error ?? '切り替えられませんでした');
  syncStt();
});
$('voice-enroll').addEventListener('click', async () => {
  if (!speech.canCapture()) return;
  const wasConvo = prefs.convo;
  prefs.convo = false; speech.releaseMic(); render();
  $('voice-enroll').disabled = true;
  try {
    $('voice-note').textContent = '録音します。ふだんの声で、今日の作業などを 10 秒ほど話してください…';
    const wav = await speech.capture(10000, (left) => { $('voice-note').textContent = `録音中…あと ${left} 秒（ふだんの声で話し続けてください）`; });
    if (!wav) return;
    $('voice-note').textContent = '登録しています…';
    const r = await fetch('/voice-enroll', { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-nova-token': token }, body: wav });
    const j = await r.json().catch(() => ({}));
    if (r.ok) addActivity('声', `声を登録しました（声の部分 ${j.seconds ?? '?'} 秒）`);
    else addLog('err', 'お知らせ', j.error ?? '声を登録できませんでした');
  } catch (e) {
    addLog('err', 'お知らせ', `録音できませんでした（${e.message}）`);
  } finally {
    speech.releaseMic();
    prefs.convo = wasConvo; render();
    if (wasConvo) convoLoop();
    syncStt();
  }
});
$('voice-forget').addEventListener('click', async () => {
  const j = await postJson('/voice-forget', {});
  if (j.ok) addActivity('声', '登録した声を消しました'); else addLog('err', 'お知らせ', j.error ?? '消せませんでした');
  syncStt();
});
speech.onRejected(() => { $('heard').textContent = '（登録した声と違うので、聞き流しました）'; });
speech.onEngineFallback((why) => {
  addLog('err', 'お知らせ', `Whisper で文字にできませんでした（${why}）。しばらくブラウザで聞き取ります`);
  sttTimer = setTimeout(() => syncStt(), 15000); // 少し待って、Whisper に戻れるか見る
});
$('stt-engine').addEventListener('change', () => syncStt({ engine: $('stt-engine').value }));
syncStt();

// ── 設定
function fillVoices() {
  const sel = $('voice');
  const vv = speech.vvVoices().map((v) => ({ name: `vv:${v.id}`, label: `VOICEVOX：${v.name}` }));
  const list = [...speech.voices().map((v) => ({ name: v.name, label: v.name })), ...vv];
  sel.replaceChildren();
  $('voice-hint').textContent = `いま選べる声：${list.length} 種類。声はブラウザと Windows が持っているものです。Edge で開くと、自然な声（Nanami、Keita など）が増えます。${vv.length > 0 ? 'VOICEVOX の声も使えます。' : 'VOICEVOX を起動しておくと、その声も選べます（起動したら、この設定を開き直します）。'}`;
  if (list.length === 0) {
    const o = document.createElement('option'); o.value = ''; o.textContent = '（日本語の声が見つかりません）'; sel.append(o);
    return;
  }
  for (const v of list) {
    const o = document.createElement('option'); o.value = v.name; o.textContent = v.label; sel.append(o);
  }
  sel.value = list.some((v) => v.name === prefs.voice) ? prefs.voice : list[0].name;
}
speech.onVoices(fillVoices);
speech.loadVvVoices().then(fillVoices);
$('open-settings').addEventListener('click', () => {
  fillVoices();
  syncStt();
  speech.loadVvVoices().then(fillVoices); // VOICEVOX をあとから起動した場合も、ここで拾う
  $('rate').value = String(prefs.rate); $('rate-out').textContent = String(prefs.rate);
  $('speak-on').checked = prefs.speakOn;
  $('cues').checked = prefs.cues;
  $('barge').checked = prefs.barge;
  $('pitch').value = String(prefs.pitch); $('pitch-out').textContent = String(prefs.pitch);
  $('settings').showModal();
});
$('close-settings').addEventListener('click', () => $('settings').close());
// 会話の記録の保存先
async function logDirCall(body) {
  try {
    const r = await fetch('/log-dir', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { error: 'サーバーにつながりません' }; }
}
$('open-settings').addEventListener('click', async () => {
  const j = await logDirCall({});
  if (typeof j.dir === 'string') { $('log-dir').value = j.dir; $('log-note').dataset.state = ''; }
});
// 確認の多さ（サーバーの設定。config.local.json に残る）
async function confirmModeCall(body) {
  try {
    const r = await fetch('/confirm-mode', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { error: 'サーバーにつながりません' }; }
}
$('open-settings').addEventListener('click', async () => {
  const j = await confirmModeCall({});
  if (j.mode) $('less-confirm').checked = j.mode === 'less';
});
$('less-confirm').addEventListener('change', async () => {
  const want = $('less-confirm').checked ? 'less' : 'standard';
  const j = await confirmModeCall({ mode: want });
  if (!j.ok) { $('less-confirm').checked = !$('less-confirm').checked; addLog('err', 'お知らせ', j.error ?? '確認の多さを変えられませんでした'); }
});
$('save-log-dir').addEventListener('click', async () => {
  const j = await logDirCall({ dir: $('log-dir').value });
  const note = $('log-note');
  if (j.ok) {
    $('log-dir').value = j.dir;
    note.textContent = j.dir ? `保存先にしました：${j.dir}` : '会話を記録しないようにしました';
  } else note.textContent = j.error ?? '保存先にできませんでした';
  note.dataset.state = j.ok ? 'ok' : 'err';
});
$('voice').addEventListener('change', () => { prefs.voice = $('voice').value; speech.setVoice(prefs.voice); savePrefs(); });
$('rate').addEventListener('input', () => {
  prefs.rate = Number($('rate').value); $('rate-out').textContent = String(prefs.rate); speech.setRate(prefs.rate); savePrefs();
});
$('cues').addEventListener('change', () => { prefs.cues = $('cues').checked; savePrefs(); });
$('barge').addEventListener('change', () => { prefs.barge = $('barge').checked; savePrefs(); });
$('pitch').addEventListener('input', () => {
  prefs.pitch = Number($('pitch').value); $('pitch-out').textContent = String(prefs.pitch); speech.setPitch(prefs.pitch); savePrefs();
});
$('speak-on').addEventListener('change', () => { prefs.speakOn = $('speak-on').checked; if (!prefs.speakOn) stopReply(); savePrefs(); });
$('test-voice').addEventListener('click', () => speak('こんにちは。NOVA です。この声でお話しします。'));

if (!speech.supported.listen) $('mic-note').hidden = false;
setInterval(renderGauges, 1000);
// 作業が長いときは、ときどき様子を伝える
setInterval(() => { if (serverState === 'working' && Date.now() - lastCue > 40000) cue('作業を続けています。', { onlyWhileWorking: true }); }, 5000);
if (prefs.convo) convoLoop();
render();

// ── モデル：選ぶと次の頼みから使う。動いている間は、使っているモデルを光らせる
function modelName(id) {
  const m = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/.exec(id ?? '');
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] && m[3].length <= 2 ? '.' + m[3] : ''}`;
  const a = /^(opus|sonnet|haiku|fable)$/.exec(id ?? '');
  return a ? `${a[1][0].toUpperCase()}${a[1].slice(1)}` : (id ?? '');
}
function showModel(d) {
  const pick = $('model-pick');
  if (d.setting !== undefined) {
    if (![...pick.options].some((o) => o.value === d.setting)) pick.add(new Option(d.setting, d.setting));
    pick.value = d.setting;
  }
  const chip = $('model-running');
  // 名前は Claude Code が知らせたもの。まだ届いていなければ、自動で選んだもの
  const name = d.running ? modelName(d.running) : d.pick ? modelName(d.pick.model) : '';
  chip.textContent = name;
  chip.dataset.active = d.active ? 'true' : 'false';
  chip.title = d.active ? `いま ${name} で動いています${d.pick ? `（${d.pick.why}）` : ''}` : `最後に使ったモデル：${name}`;
}
postJson('/model', {}).then((j) => { if (j.ok) showModel(j); });
$('model-pick').addEventListener('change', async () => {
  const j = await postJson('/model', { model: $('model-pick').value });
  if (j.ok) { showModel(j); addActivity('モデル', `次の頼みから ${$('model-pick').selectedOptions[0].textContent} を使います`); }
  else addLog('err', 'お知らせ', j.error ?? 'モデルを変えられませんでした');
});
on('model', showModel);

// 新しい版の知らせ。「入れ替える」で NOVA が閉じ、UPDATE.bat が入れ替えて新しい NOVA を開く
let updating = false;
on('update', (d) => {
  if (updating) return;
  $('update-bar').hidden = !d.latest;
  if (!d.latest) return;
  $('update-text').textContent = d.canUpdate
    ? `新しい版 ${d.latest} があります（今は ${d.current}）。`
    : `新しい版 ${d.latest} があります（今は ${d.current}）。NOVA を閉じて UPDATE.bat を押すと入れ替わります。`;
  $('update-notes').textContent = d.notes || '';
  $('update-now').hidden = !d.canUpdate;
});
$('update-now').addEventListener('click', async () => {
  const j = await postJson('/update-now', {});
  if (!j.ok) { addLog('err', 'お知らせ', j.error ?? '入れ替えを始められませんでした'); return; }
  updating = true;
  $('update-now').hidden = true;
  $('update-text').textContent = '入れ替えています。終わると、この画面が自動で読み込み直されます（1 分ほど）…';
  // NOVA がいったん止まり、新しい NOVA が立ち上がったら読み込み直す（合言葉が変わるため）
  let wentDown = false;
  const started = Date.now();
  const poll = async () => {
    try {
      const r = await fetch('/', { method: 'HEAD', cache: 'no-store' });
      if (r.ok && wentDown) { location.reload(); return; }
    } catch { wentDown = true; }
    if (Date.now() - started > 180000) { $('update-text').textContent = '入れ替えに時間がかかっています。黒い窓を確かめてから、このページを読み込み直してください。'; return; }
    setTimeout(poll, 2000);
  };
  setTimeout(poll, 1500);
});

// ── 考える深さ
postJson('/effort', {}).then((j) => { if (j.ok) $('effort-pick').value = j.effort; });
$('effort-pick').addEventListener('change', async () => {
  const j = await postJson('/effort', { effort: $('effort-pick').value });
  if (j.ok) addActivity('深さ', `次の頼みから「${$('effort-pick').selectedOptions[0].textContent}」で考えます`);
  else addLog('err', 'お知らせ', j.error ?? '考える深さを変えられませんでした');
});

// ── 使用量：読んだ値を出し、「何秒前に読んだか」を 1 秒ごとに進める
let usageNow = { limits: [], at: null, error: null };
function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}秒前` : s < 3600 ? `${Math.floor(s / 60)}分前` : `${Math.floor(s / 3600)}時間前`;
}
function renderUsage() {
  const el = $('usage');
  el.replaceChildren('使用量 ');
  const shown = usageNow.limits.filter((l) => l.label === '5時間' || l.label === '週');
  const list = shown.length ? shown : usageNow.limits.slice(0, 2);
  if (!list.length) { el.append('—'); el.title = usageNow.error ?? 'まだ読めていません'; return; }
  list.forEach((l, i) => {
    if (i) el.append('・');
    const b = document.createElement('b');
    b.textContent = `${l.label} ${Math.round(l.percent)}%`;
    b.dataset.level = l.percent >= 90 ? 'high' : l.percent >= 70 ? 'warn' : 'ok';
    el.append(b);
  });
  const a = document.createElement('span'); a.className = 'ago'; a.textContent = ` ${ago(usageNow.at)}`;
  el.append(a);
  el.title = usageNow.limits.map((l) => `${l.label} ${l.percent}%${l.resetsAt ? `（${new Date(l.resetsAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} に戻る）` : ''}`).join('\n') + (usageNow.error ? `\n${usageNow.error}` : '');
}
postJson('/usage', {}).then((j) => { if (j.ok) { usageNow = j; renderUsage(); } });
on('usage', (d) => { usageNow = d; renderUsage(); });
setInterval(renderUsage, 1000);
