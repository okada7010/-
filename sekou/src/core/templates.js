// 施工資料の型。項目は社内の実物（施工計画書・施工要領書・作業手順書・作業指示書・KYシート・作業報告書）の見出しに合わせた
import { TAISEI_TPL } from './taisei_fields.js';
import { isTaisei, taiseiBody } from './taisei.js';
import { fmtDate, fmtTime, today, youbi } from './util.js';
import { hkDraft } from './houkoku_draft.js';
import { hkForm, hkSetForm } from './houkoku.js';
import { tasksOnDate, scheduleDays } from './schedule.js';
import { sekoshaOf } from './model.js';

const TAISEI_COLS = [
  { k: 'role', label: '役割', w: 150 }, { k: 'company', label: '会社', w: 170 }, { k: 'name', label: '氏名', w: 130 }, { k: 'memo', label: '備考（資格・連絡先など）', w: 240 }
];
const RISK_COLS = [
  { k: 'work', label: '作業', w: 170 }, { k: 'danger', label: '危険性・有害性', type: 'area', w: 220 },
  { k: 'kanou', label: '可能性', w: 60 }, { k: 'judai', label: '重大性', w: 60 }, { k: 'risk', label: 'リスク度', w: 66 },
  { k: 'taisaku', label: '低減対策', type: 'area', w: 240 }
];

// 使用部品の表の列（作業報告書と部品使用明細で同じ）
const PART_COLS = [{ k: 'kubun', label: '区分', w: 100, ph: '例：走行部' }, { k: 'name', label: '品名', w: 190 }, { k: 'kata', label: '型式', w: 170 }, { k: 'maker', label: 'メーカー', w: 130 }, { k: 'qty', label: '数量', w: 70 }, { k: 'biko', label: '備考', w: 150 }];
export const TEMPLATES = {
  keikaku: {
    name: '施工計画書', type: '施工計画書',
    fields: [
      { k: 'gaiyo', label: '1. 工事概要', type: 'area' },
      { k: 'naiyo', label: '2. 工事内容（主要工事数量・使用機器）', type: 'area' },
      { k: 'taisei', label: '3. 施工管理体制', type: 'table', cols: TAISEI_COLS },
      { k: 'zentai', label: '4. 全体計画（搬入経路・レイアウト）', type: 'area' },
      { k: 'youryou', label: '5. 施工要領（日々の作業の流れ・搬入要領）', type: 'area' },
      { k: 'youbou', label: '6. 要望事項（客先へのお願い）', type: 'area' },
      { k: 'risk', label: '7. リスクアセスメント', type: 'table', cols: RISK_COLS },
      { k: 'kotei', label: '添付：工程', type: 'area' }
    ]
  },
  youryou: {
    name: '施工要領書', type: '施工要領書',
    fields: [
      { k: 'sousoku', label: '1. 総則', type: 'area' },
      { k: 'gaiyo', label: '2. 工事概要・施工区分', type: 'area' },
      { k: 'taisei', label: '3. 施工体制', type: 'table', cols: TAISEI_COLS },
      { k: 'flow', label: '4. 施工フロー', type: 'area' },
      { k: 'anzen', label: '5. 安全管理（資格・保護具ほか）', type: 'area' },
      { k: 'kizai', label: '6. 使用機材', type: 'table', cols: [{ k: 'name', label: '名称', w: 200 }, { k: 'spec', label: '仕様', w: 200 }, { k: 'qty', label: '数量', w: 70 }, { k: 'memo', label: '備考', w: 200 }] },
      { k: 'tejun', label: '7. 施工手順', type: 'table', cols: [{ k: 'no', label: '手順', w: 56 }, { k: 'work', label: '作業内容', type: 'area', w: 220 }, { k: 'tech', label: '技術上の注意', type: 'area', w: 190 }, { k: 'safety', label: '安全上の注意', type: 'area', w: 190 }, { k: 'tools', label: '機器・工具', w: 150 }] },
      { k: 'hinshitsu', label: '8. 品質管理（精度の基準・検査の記録）', type: 'area' },
      { k: 'shiunten', label: '9. 試運転・引渡し', type: 'area' },
      { k: 'haiki', label: '10. 廃棄物', type: 'area' },
      { k: 'mikakutei', label: '11. 未確定事項', type: 'table', cols: [{ k: 'no', label: 'No.', w: 56 }, { k: 'content', label: '内容', type: 'area', w: 360 }, { k: 'tanto', label: '担当', w: 110 }, { k: 'due', label: '期限', w: 120 }] },
      { k: 'furoku', label: '付録', type: 'area' }
    ]
  },
  tejun: {
    name: '作業手順書', type: '作業手順書',
    fields: [
      { k: 'jisshi', label: '実施日', type: 'date' }, { k: 'kaisha', label: '協力会社名' }, { k: 'sagyo', label: '作業内容' },
      { k: 'kikai', label: '使用機械' }, { k: 'hogogu', label: '保護具' }, { k: 'shikaku', label: '必要な資格' }, { k: 'ninzu', label: '人員' },
      {
        k: 'steps', label: '作業手順とリスクの評価', type: 'table', cols: [
          { k: 'kubun', label: '区分', type: 'select', opts: ['準備', '本作業', '後始末'], w: 86 }, { k: 'tejun', label: '作業手順', type: 'area', w: 190 },
          { k: 'kyusho', label: '急所', type: 'area', w: 150 }, { k: 'danger', label: '危険性・有害性', type: 'area', w: 180 },
          { k: 'kanou', label: '可能性', w: 56 }, { k: 'judai', label: '重大性', w: 56 }, { k: 'risk', label: 'リスク度', w: 62 },
          { k: 'taisaku', label: '低減対策', type: 'area', w: 190 }, { k: 'sekinin', label: '責任者', w: 90 }
        ]
      }
    ]
  },
  // 作業指示書・KYシートは、社内の様式（Excel）と同じ並びで出す（印刷・PDF・Excel。forms.js / forms_xlsx.js）
  shiji: {
    name: '作業指示書', type: '作業指示書', landscape: true,
    fields: [
      { k: 'date', label: '作業日', type: 'date' }, { k: 'sagyo', label: '作業名' },
      {
        k: 'rows', label: '作業の時間割（1行が、様式の1枠）', type: 'table', cols: [
          { k: 'day', label: '日の見出し（複数日のとき。例：1日目）', w: 150 },
          { k: 'time', label: '作業時間（例：9:00〜9:30）', w: 120 }, { k: 'leader', label: '作業責任者', w: 110 }, { k: 'nin', label: '人員（名）', w: 76 },
          { k: 'work', label: '場所、作業内容 等', type: 'area', w: 240 }, { k: 'workers', label: '作業者', type: 'area', w: 170 }, { k: 'safety', label: '特記事項、安全対策', type: 'area', w: 220 }
        ]
      },
      { k: 'chui', label: '注意事項（表の下に出す文）', type: 'area' }
    ]
  },
  ky: {
    name: 'KYシート', type: 'KYシート', landscape: true, onePage: true,
    fields: [
      { k: 'date', label: '作業年月日', type: 'date' }, { k: 'basho', label: '作業場所' }, { k: 'shiki', label: '作業指揮者' }, { k: 'kaisha', label: '協力会社' },
      { k: 'rousai', label: '労災番号' },
      { k: 'hiyari', label: 'ヒヤリハット確認', type: 'select', opts: ['', '有', '無'] }, { k: 'hiyariMemo', label: 'ヒヤリハットの内容' },
      { k: 'chuurei', label: '昼礼実施', type: 'select', opts: ['', '有', '無'] }, { k: 'chuureiMemo', label: '昼礼の内容' },
      { k: 'sagyo', label: '本日の作業内容（1行に1つ。5行まで）', type: 'area' },
      { k: 'kantoku', label: '監督→協力会社（作業者）', type: 'area' },
      {
        k: 'rounds', label: '危険予知（1R どんな危険がひそんでいるか ／ 2R 重要な危険に ○・◎ ／ 3R 危険に対してどうする ／ 4R 最重点に ◎）', type: 'table', cols: [
          { k: 'mark', label: '危険項目（2R：○・◎）', type: 'select', opts: ['', '○', '◎'], w: 110 }, { k: 'danger', label: '危険・有害要因の特定（〜なので〜になる）', type: 'area', w: 330 },
          { k: 'juten', label: '重点項目（4R：◎）', type: 'select', opts: ['', '◎'], w: 96 }, { k: 'taisaku', label: '危険・有害要因の防止策', type: 'area', w: 330 }
        ]
      },
      { k: 'mokuhyo', label: 'チーム行動目標' }, { k: 'onepoint', label: 'ワンポイント（指差唱和）' },
      { k: 'shikakusha', label: '本日の指名業務', type: 'table', cols: [{ k: 'gyomu', label: '業務', w: 200 }, { k: 'name', label: '氏名', w: 280 }] }
      // 作業者名・体調状況は、朝礼で本人が直筆で書く欄。画面では入れない（帳票では、いつも空欄で出す）
    ]
  },
  // 作業報告書は、社内の統一フォーマット（原紙の 1回ver／2回ver）で出す（1ページ。入りきらないときは、2ページ目に続ける。houkoku.js / houkoku_xlsx.js）。作り方は「作業報告書ルール」
  houkoku: {
    name: '作業報告書', type: '作業報告書', photos: true,   // 行が多ければ、項目の区切りで2ページ目に続く（houkoku.js）。使用部品があれば、最後のページに表「部品使用明細」が付く
    fields: [
      { k: 'hakko', label: '発行日（作成した日。作業日より前にしない）', type: 'date' }, { k: 'kanriNo', label: '管理No（分からなければ空欄）', ph: '例：E26-001' },
      { k: 'kokyaku', label: '顧客（会社名だけ。「御中」は自動で付く）', ph: '例：○○株式会社' }, { k: 'tanto', label: '担当者（姓だけ。「様」は自動で付く）', ph: '例：山田' },
      { k: 'basho', label: '設備名称の上の段（会社名＋工場名）', ph: '例：○○株式会社△△工場(第一倉庫)' }, { k: 'setsubi', label: '設備名称（○○製　機種(型式)）', ph: '例：○○製　スタッカークレーン(AB12)' }, { k: 'naiyo', label: '内容（工事の名前だけ。部品交換は「対象　作業」）', ph: '例：保全工事' },
      { k: 'dateTo', label: '終了日（工事のとき）', type: 'date' },
      { k: 'date1', label: '作業日', type: 'date' }, { k: 'start1', label: '開始', type: 'time' }, { k: 'end1', label: '終了', type: 'time' },
      { k: 'date2', label: '作業日（2日目。入れると「2回ver」になる）', type: 'date' }, { k: 'start2', label: '開始（2日目）', type: 'time' }, { k: 'end2', label: '終了（2日目）', type: 'time' },
      { k: 'naiyo2', label: '内容（2日目。2回ver のときだけ出る）' },
      { k: 'shiunten', label: '試運転（したときだけ、作業結果を決まった文で締める）', type: 'select', opts: [['', 'していない'], ['した', 'した']] },
      { k: 'sagyosha', label: '作業者（姓だけ。1行に1名。工事は10名、部品交換は1日6名・2日8名まで。超えたら「他○名」）', type: 'area' },
      { k: 'sagyo', label: '■ 作業内容（1行に1つ。交換・補修した対象と部品。号機が複数なら「◎ 2号機」の行で分ける）', type: 'area', ph: '例：地上盤タッチパネルのバックアップバッテリーを交換しました。' },
      { k: 'kekka', label: '■ 作業結果（確認した方法と結果）', type: 'area', ph: '例：電源ON/OFFにて、バッテリーエラーが出ないことを確認しました。' },
      { k: 'biko', label: '■ 備考（経過観察、撤去品の扱い、追加の推奨など。あるときだけ）', type: 'area', ph: '例：経過観察の程お願い致します。' },
      { k: 'shita', label: '写真の下の文（撤去品の扱いなど。「※」は自動で付く。あるときだけ）', type: 'area', ph: '例：撤去品については、緊急予備品として保管願います。' },
      { k: 'buhin', label: '部品使用明細（使っていなければ、空のまま。1つでも、最後のページの下の表になる）', type: 'table', cols: PART_COLS }
    ]
  },
  meisai: {
    name: '部品使用明細', type: '部品使用明細', fields: [
      { k: 'hakko', label: '発行日', type: 'date' }, { k: 'kanriNo', label: '管理No', type: 'text' },
      { k: 'kokyaku', label: '顧客', type: 'text' }, { k: 'tanto', label: '担当者', type: 'text' },
      { k: 'basho', label: '設備名称（上の段：工場・センター）', type: 'text' }, { k: 'setsubi', label: '設備名称（下の段：メーカーと機種）', type: 'text' },
      { k: 'naiyo', label: '内容（工事の名前）', type: 'text' }, { k: 'date1', label: '作業日（開始）', type: 'date' }, { k: 'dateTo', label: '作業日（終了）', type: 'date' },
      { k: 'buhin', label: '使用部品（区分の空欄は、上の行と同じ区分になります）', type: 'table', cols: PART_COLS },
      { k: 'biko', label: '備考', type: 'area' }
    ]
  },
  kanryo: {
    name: '作業完了報告書', type: '作業完了報告書',
    fields: [
      { k: 'kanriNo', label: '管理No' }, { k: 'setsubi', label: '設備名称' }, { k: 'naiyo', label: '内容' }, { k: 'kubun', label: '区分（有償・無償など）' },
      { k: 'kaishi', label: '作業開始' }, { k: 'shuryo', label: '作業終了' }, { k: 'sagyosha', label: '作業者' },
      { k: 'shosai', label: '詳細（内容／原因／対応）', type: 'area' },
      { k: 'buhin', label: '使用部品', type: 'table', cols: [{ k: 'name', label: '品名', w: 200 }, { k: 'kata', label: '型式', w: 190 }, { k: 'maker', label: 'メーカー', w: 150 }, { k: 'qty', label: '数量', w: 70 }] },
      { k: 'biko', label: '備考', type: 'area' }
    ]
  },
  ...TAISEI_TPL                                                               // 施工体制台帳・施工体系図・再下請負通知書・作業員名簿・チェックリスト・掲示文（taisei_fields.js・taisei.js）
};

const YOUBOU = [
  '・フォークリフトの貸出し（期間：　　）',
  '・部材・工具の置き場、空き棚の確保',
  '・廃材の置き場と、旧品の処分区分（客先処分／当社引取り）のご指示',
  '・搬入時の受入れ対応',
  '・作業用の電源の借用'
].join('\n');

function period(i) { return [fmtDate(i.from), fmtDate(i.to)].filter(Boolean).join(' 〜 '); }

function gaiyoText(i) {
  return [
    `工事名称：${i.koji || ''}`, `客先名称：${i.kyaku || ''}`, `工事場所：${[i.genba, i.jusho].filter(Boolean).join('　')}`,
    `工期：${period(i)}`, i.maker || i.kata ? `対象設備：${[i.maker, i.kata].filter(Boolean).join(' ')}` : '', i.gaiyo ? `概要：${i.gaiyo}` : ''
  ].filter(Boolean).join('\n');
}

// 工程表の作業を「n日目（日付）：作業」の行にする。schedId：その工程表だけ（無ければ全部）。
// 2つ以上の工程表を並べるときは、工程表の名前の見出しで分ける（「1日目」が続けて2回出て、どの工程表か分からなくなるのを防ぐ）
const pickScheds = (site, schedId) => { const all = site.schedules || []; const one = all.filter(s => s.id === schedId); return one.length ? one : all; };
function koteiText(site, schedId) {
  const parts = [];
  for (const s of pickScheds(site, schedId)) {
    const lines = [];
    scheduleDays(s).forEach((d, n) => {
      const ts = tasksOnDate(s, d);
      if (ts.length) lines.push(`${n + 1}日目　${fmtDate(d)}（${youbi(d)}）　${ts.map(t => t.name).join('、')}`);
    });
    // 1日刻みと時間刻みで、同じ作業を入れた工程表は、1つだけ出す
    if (lines.length && !parts.some(p => p.lines.join('\n') === lines.join('\n'))) parts.push({ s, lines });
  }
  const many = parts.length > 1;
  return parts.map(p => (many ? [`【${p.s.name}】`, ...p.lines] : p.lines).join('\n')).join(many ? '\n\n' : '\n');
}

// 作業指示書の時間割：工程表のその日の作業を、時刻の早い順に並べる
export function shijiRows(site, sched, date) {
  if (!sched) return [];
  const rows = tasksOnDate(sched, date).map(t => ({
    time: sched.unit === 'hour' ? `${t.sd === date ? fmtTime(t.st) : fmtTime(`${String(sched.hourFrom).padStart(2, '0')}:00`)}〜${(t.ed || t.sd) === date ? fmtTime(t.et) : ''}` : '',
    day: '', leader: t.tanto || '', nin: t.nin ?? '', work: t.name, workers: '', safety: t.memo || ''
  }));
  return rows;
}

// 様式に刷ってある文・項目
export const SHIJI_CHUI = '・試運転は必ず工具チェック後に行なうこと、使用した工具は責任をもって元の場所に戻すこと。';
export const KY_GYOMU = ['高 所 作 業 者', '低圧電気取扱', 'ｸﾚｰﾝ運転士/技能講習', 'ﾌｫｰｸﾘﾌﾄ運転手', '玉 掛 け 作 業 者', '研削砥石取替作業者', '火 気 監 視 人'];

// 前の版で作った資料の本文を、いまの型に合わせる（何度呼んでも同じ。中身は消さない）
//   作業指示書：「必要資格」の列はやめた → 入っていれば、特記事項の先頭へ移す
//   KYシート：ヒヤリハット（文）→ 内容の欄へ。危険レベルの列・作業者名の欄はやめた（作業者名は直筆。前の値は残すが、帳票には出さない）
export function migrateBody(key, b) {
  if (!b || typeof b !== 'object') return b;
  if (key === 'shiji') {
    for (const r of Array.isArray(b.rows) ? b.rows : []) {
      if (r && String(r.shikaku || '').trim()) { r.safety = [`必要資格：${String(r.shikaku).trim()}`, r.safety].filter(x => String(x || '').trim()).join('\n'); }
      if (r) delete r.shikaku;
    }
    if (b.chui === undefined) b.chui = SHIJI_CHUI;
  } else if (key === 'ky') {
    if (b.hiyari && !['有', '無'].includes(b.hiyari)) { b.hiyariMemo = [b.hiyariMemo, b.hiyari].filter(x => String(x || '').trim()).join('　'); b.hiyari = ''; }
  } else if (key === 'houkoku' && b.yoshiki === undefined) {   // Ver1.65 より前の作業報告書：開いただけで、出す形を変えない（時刻か2日目が入っていれば「部品交換・調整」のまま）
    hkSetForm(b, hkForm(b));
  }
  return b;
}

// 型から本文の下書きを作る。現場情報と工程表の内容を入れる
export function newBody(key, site, opt = {}) {
  const tpl = TEMPLATES[key];
  if (!tpl) throw new Error(`施工資料の型がありません：${key}`);
  const i = site.info || {};
  const b = {};
  for (const f of tpl.fields) b[f.k] = f.type === 'table' || f.type === 'list' ? [] : '';
  if (tpl.photos) b.photos = [];
  if (isTaisei(key)) return taiseiBody(key, site, b);
  const taisei = () => [
    { role: '現場責任者', company: sekoshaOf(i), name: i.sekinin || '', memo: '' },
    { role: '施工管理', company: sekoshaOf(i), name: i.tanto || '', memo: '' },
    ...String(i.kyoryoku || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(c => ({ role: '協力会社', company: c, name: '', memo: '' }))
  ];
  const date = opt.date || i.from || today();
  if (key === 'keikaku') {
    b.gaiyo = gaiyoText(i); b.naiyo = '主要工事数量：\n使用機器：';
    b.taisei = taisei(); b.zentai = i.hannyu ? `搬入・搬出：${i.hannyu}` : ''; b.youbou = YOUBOU; b.kotei = koteiText(site, opt.schedId);
  } else if (key === 'youryou') {
    b.sousoku = `本要領書は、${i.koji || '本工事'}に適用する。作業は、本要領書および客先の構内ルールに従う。`;
    b.gaiyo = gaiyoText(i); b.taisei = taisei(); b.flow = koteiText(site, opt.schedId);
    b.anzen = ['・作業前にKY活動を実施する。', '・ヘルメット、安全靴、手袋、墜落制止用器具を着用する。', '・高所作業、玉掛け、電気作業は、有資格者が行う。', i.rule ? `・構内ルール：${i.rule}` : ''].filter(Boolean).join('\n');
    b.shiunten = '・試運転\n・稼働立会';
  } else if (key === 'tejun') {
    b.jisshi = date; b.sagyo = i.koji || '';
    b.steps = [{ kubun: '準備', tejun: '朝礼・KY、作業範囲の区画', kyusho: '', danger: '', kanou: '', judai: '', risk: '', taisaku: '', sekinin: '' }];
  } else if (key === 'shiji') {
    // 時間刻みの工程表があれば、そちらから（作業の時刻が入る）
    const on = (site.schedules || []).filter(s => tasksOnDate(s, date).length);
    const sched = (site.schedules || []).find(s => s.id === opt.schedId) || on.find(s => s.unit === 'hour') || on[0] || null;
    b.date = date; b.sagyo = i.koji || '';
    b.rows = [{ day: '', time: '', leader: i.sekinin || '', nin: '', work: '朝礼、KY活動', workers: '全員', safety: '' }, ...shijiRows(site, sched, date)];
    b.chui = SHIJI_CHUI;
  } else if (key === 'ky') {
    b.date = date; b.basho = i.genba || ''; b.shiki = i.sekinin || '';
    b.kaisha = String(i.kyoryoku || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).join('、');
    // 労災番号は、この現場でいちばん新しい KYシートから引き継ぐ
    b.rousai = [...(site.docs || [])].reverse().map(d => d.tpl === 'ky' && String(d.cur?.body?.rousai || '').trim()).find(Boolean) || '';
    b.sagyo = [...new Set(pickScheds(site, opt.schedId).flatMap(s => tasksOnDate(s, date).map(t => t.name)))].slice(0, 5).join('\n');
    b.rounds = Array.from({ length: 2 }, () => ({ mark: '', danger: '', juten: '', taisaku: '' }));
    b.shikakusha = KY_GYOMU.map(g => ({ gyomu: g, name: '' }));
  } else if (key === 'houkoku') {
    // 現場情報と、その日の日報（書いてあること）だけを入れる。書いていないことは足さない。管理No は自動では入れない（画面の「一括下書き」と同じもの）
    Object.assign(b, { yoshiki: opt.yoshiki === 'jikan' ? 'jikan' : 'kouji', date1: date });
    if (b.yoshiki === 'kouji') b.dateTo = opt.dateTo > date ? opt.dateTo : date;
    Object.assign(b, hkDraft(site, b));
  } else if (key === 'meisai') {   // 顧客・設備・内容は、作業報告書の下書きと同じ読み方
    Object.assign(b, { date1: date, dateTo: opt.dateTo > date ? opt.dateTo : !opt.date && i.to > date ? i.to : date });
    const w = hkDraft(site, { yoshiki: 'kouji', date1: b.date1, dateTo: b.dateTo });
    for (const k of ['kokyaku', 'tanto', 'basho', 'setsubi', 'naiyo']) b[k] = w[k] || '';
    b.hakko = today();
  } else if (key === 'kanryo') {
    b.kanriNo = i.ankenNo || ''; b.setsubi = [i.maker, i.kata].filter(Boolean).join(' '); b.naiyo = i.koji || ''; b.sagyosha = i.sekinin || '';
  }
  return b;
}
