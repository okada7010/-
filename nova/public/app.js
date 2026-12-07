// NOVA の画面。サーバーの出来事（SSE）を映し、声と文字のやりとりを受け持つ。
import { parseAnswer, isStopWord } from './answer.js';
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
const prefs = { voice: '', rate: defaultRate, speakOn: true, convo: true, ...loadPrefs() };
const savePrefs = () => { try { localStorage.setItem('nova-prefs', JSON.stringify(prefs)); } catch { /* 保存できなくても動く */ } };

const face = createFace($('face'));
const speech = createSpeech({ rate: prefs.rate });
speech.setVoice(prefs.voice);

let serverState = 'idle';
let listening = false;
let speaking = false;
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

async function speak(text) {
  if (!prefs.speakOn || !speech.supported.speak) return;
  speech.stopListening(); // NOVA 自身の声を聞き取らないように
  speaking = true; render();
  try { await speech.speak(text); } finally { speaking = false; render(); }
}

// quiet：会話モードの聞き取り。失敗しても会話の欄には出さず、lastHearError に入れる。
async function hear({ quiet = false } = {}) {
  if (!quiet) speech.stopSpeaking();
  lastHearError = '';
  listening = true; if (!quiet) $('heard').textContent = ''; render();
  try {
    return await speech.listen((t) => { $('heard').textContent = t; });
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
      if (speaking || listening || pending.size > 0 || !connected || serverState === 'thinking' || serverState === 'confirming') { await sleep(200); continue; }
      const started = Date.now();
      const t = (await hear({ quiet: true })).trim();
      if (!prefs.convo) break;
      if (lastHearError) {
        const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
        if (!active) { needClick = true; render(); break; } // まだ画面に触れていない。クリックを待つ
        prefs.convo = false; savePrefs();
        addLog('err', 'お知らせ', `${HEAR_WHY[lastHearError] ?? '聞き取りを続けられませんでした'}。会話モードを切りました。文字で入力するか、「会話モード」を押し直してください`);
        break;
      }
      if (t.length >= 2 && !speaking && pending.size === 0) {
        if (serverState === 'idle') {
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
function stopAll() { speech.stopSpeaking(); speech.stopListening(); post('/stop'); }

async function answer(id, yes) {
  const c = pending.get(id);
  if (!c) return;
  for (const b of c.el.querySelectorAll('button')) b.disabled = true;
  speech.stopSpeaking(); speech.stopListening();
  const r = await post('/answer', { id, yes });
  if (!r.ok) for (const b of c.el.querySelectorAll('button')) b.disabled = false;
}

// 確認を声で聞く。答えが「はい」「いいえ」以外なら 1 回だけ聞き直し、あとはボタンを待つ。
async function askByVoice(id) {
  const c = pending.get(id);
  if (!c || c.asked) return;
  c.asked = true;
  const strict = prefs.convo;
  const how = strict ? '実行するなら「実行して」、やめるなら「やめて」と言ってください' : '実行してよいですか';
  await speak(c.info.detail.length > 80 ? `${c.info.label}。くわしい内容は画面を見てください。${how}` : `${c.info.label}。${c.info.detail}。${how}`);
  if (!speech.supported.listen) return;
  // 会話モードでは、確認が終わる（答える・時間切れ）まで聞き続ける。聞き直しの声は 2 回まで。
  // 押して話すモードでは、2 回聞いて分からなければボタンを待つ。
  let reprompts = 0;
  for (let i = 0; strict || i < 2; i++) {
    if (!pending.has(id) || (strict && !prefs.convo)) return;
    const started = Date.now();
    const heardText = await hear();
    if (!pending.has(id)) return;
    if (lastHearError) return; // 聞き取りが使えない。ボタンを待つ
    const a = parseAnswer(heardText, { strict });
    if (a) return answer(id, a === 'yes');
    if (heardText.trim() !== '' || !strict) {
      if (reprompts++ < (strict ? 2 : 1)) await speak(strict ? '「実行して」か「やめて」で答えてください' : 'はい、か、いいえ、で答えてください');
    }
    if (Date.now() - started < 400) await sleep(600);
  }
}

function showConfirm(info) {
  if (pending.has(info.id)) return;
  const el = document.createElement('div'); el.className = 'confirm';
  const l = document.createElement('p'); l.className = 'c-label'; l.textContent = `${info.label}。実行してよいですか`;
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
  if (d.state === 'idle') workStart = 0;
  serverState = d.state;
  if (d.state === 'idle') { for (const c of pending.values()) c.el.remove(); pending.clear(); }
  render();
});
on('user', (d) => { addLog('me', 'あなた', d.text); $('heard').textContent = ''; });
on('activity', (d) => { if (d.label !== 'NOVA') count.tool++; addActivity(d.label, d.detail); renderGauges(); });
on('confirm', showConfirm);
on('confirm_done', (d) => {
  const c = pending.get(d.id);
  if (!c) return;
  c.el.remove(); pending.delete(d.id);
  if (d.yes) count.yes++; else count.no++;
  addActivity(d.yes ? '「はい」と答えました' : '「いいえ」としました', c.info.label);
  if (listening) speech.stopListening();
  render();
});
on('say', (d) => { if (!d.isError && !d.stopped) count.talk++; addLog(d.isError ? 'err' : 'bot', 'NOVA', d.text); speak(d.text); });

// ── 操作
$('mic').addEventListener('click', async () => {
  if (listening) { speech.stopListening(); return; }
  if (pending.size > 0) {
    const id = pending.keys().next().value;
    speech.stopSpeaking();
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
  if (prefs.convo) convoLoop(); else { speech.stopListening(); $('heard').textContent = ''; }
  render();
});
// ブラウザは、画面に一度触れるまで声の入出力を止めていることがある。最初のクリックで会話を始める
document.addEventListener('click', () => { if (prefs.convo && needClick) { needClick = false; render(); convoLoop(); } });
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('text').value;
  if (!v.trim()) return;
  $('text').value = '';
  speech.stopSpeaking();
  sendText(v);
});
$('new').addEventListener('click', async () => {
  speech.stopSpeaking(); speech.stopListening();
  const r = await post('/new');
  if (!r.ok) { addLog('err', 'お知らせ', r.error); return; }
  $('log').replaceChildren(); $('activity').replaceChildren(); $('heard').textContent = '';
  count.talk = 0; count.tool = 0; count.yes = 0; count.no = 0; renderGauges();
});

// ── 設定
function fillVoices() {
  const sel = $('voice');
  const list = speech.voices();
  sel.replaceChildren();
  if (list.length === 0) {
    const o = document.createElement('option'); o.value = ''; o.textContent = '（日本語の声が見つかりません）'; sel.append(o);
    return;
  }
  for (const v of list) {
    const o = document.createElement('option'); o.value = v.name; o.textContent = v.name; sel.append(o);
  }
  sel.value = list.some((v) => v.name === prefs.voice) ? prefs.voice : list[0].name;
}
speech.onVoices(fillVoices);
$('open-settings').addEventListener('click', () => {
  fillVoices();
  $('rate').value = String(prefs.rate); $('rate-out').textContent = String(prefs.rate);
  $('speak-on').checked = prefs.speakOn;
  $('settings').showModal();
});
$('close-settings').addEventListener('click', () => $('settings').close());
$('voice').addEventListener('change', () => { prefs.voice = $('voice').value; speech.setVoice(prefs.voice); savePrefs(); });
$('rate').addEventListener('input', () => {
  prefs.rate = Number($('rate').value); $('rate-out').textContent = String(prefs.rate); speech.setRate(prefs.rate); savePrefs();
});
$('speak-on').addEventListener('change', () => { prefs.speakOn = $('speak-on').checked; if (!prefs.speakOn) speech.stopSpeaking(); savePrefs(); });
$('test-voice').addEventListener('click', () => speak('こんにちは。NOVA です。この声でお話しします。'));

if (!speech.supported.listen) $('mic-note').hidden = false;
setInterval(renderGauges, 1000);
if (prefs.convo) convoLoop();
render();
