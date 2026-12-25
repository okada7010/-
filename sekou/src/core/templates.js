// 施工資料の型。項目は社内の実物（施工計画書・施工要領書・作業手順書・作業指示書・KYシート・作業報告書）の見出しに合わせた
import { fmtDate, fmtTime, today } from './util.js';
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

export const TEMPLATES = {
  keikaku: {
    name: '施工計画書', type: '施工計画書',
    fields: [
      { k: 'gaiyo', label: '1. 工事概要', type: 'area' },
      { k: 'naiyo', label: '2. 工事内容（工期・概要・主要工事数量・使用機器）', type: 'area' },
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
  shiji: {
    name: '作業指示書', type: '作業指示書',
    fields: [
      { k: 'date', label: '作業日', type: 'date' }, { k: 'sagyo', label: '作業名' },
      {
        k: 'rows', label: '作業の時間割', type: 'table', cols: [
          { k: 'time', label: '作業時間', w: 110 }, { k: 'leader', label: '作業責任者・人員', w: 130 }, { k: 'work', label: '場所・作業内容', type: 'area', w: 240 },
          { k: 'workers', label: '作業者', w: 150 }, { k: 'shikaku', label: '必要資格', w: 110 }, { k: 'safety', label: '特記事項・安全対策', type: 'area', w: 220 }
        ]
      }
    ]
  },
  ky: {
    name: 'KYシート', type: 'KYシート',
    fields: [
      { k: 'date', label: '作業年月日', type: 'date' }, { k: 'basho', label: '作業場所' }, { k: 'shiki', label: '作業指揮者' }, { k: 'kaisha', label: '協力会社' },
      { k: 'sagyo', label: '本日の作業内容', type: 'area' }, { k: 'hiyari', label: 'ヒヤリハットの確認・昼礼' },
      {
        k: 'rounds', label: '危険予知（1R どんな危険がひそんでいるか → 2R 重要な危険 → 3R 対策）', type: 'table', cols: [
          { k: 'danger', label: '危険のポイント（〜なので〜して〜になる）', type: 'area', w: 330 }, { k: 'level', label: '危険レベル', type: 'select', opts: ['', '1', '2', '3', '4'], w: 84 },
          { k: 'mark', label: '重要', type: 'select', opts: ['', '○', '◎'], w: 64 }, { k: 'taisaku', label: '対策（私たちはこうする）', type: 'area', w: 330 }
        ]
      },
      { k: 'mokuhyo', label: '4R チーム行動目標' }, { k: 'onepoint', label: 'ワンポイント指差唱和' },
      { k: 'shikakusha', label: '指名業務の資格者', type: 'table', cols: [{ k: 'gyomu', label: '業務', w: 170 }, { k: 'name', label: '氏名', w: 220 }] },
      { k: 'sagyosha', label: '作業者名（体調の確認）', type: 'area' }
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
  }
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
      if (ts.length) lines.push(`${n + 1}日目（${fmtDate(d)}）：${ts.map(t => t.name).join('、')}`);
    });
    if (lines.length) parts.push({ s, lines });
  }
  const many = parts.length > 1;
  return parts.map(p => (many ? [`【${p.s.name}】`, ...p.lines] : p.lines).join('\n')).join(many ? '\n\n' : '\n');
}

// 作業指示書の時間割：工程表のその日の作業を、時刻の早い順に並べる
export function shijiRows(site, sched, date) {
  if (!sched) return [];
  const rows = tasksOnDate(sched, date).map(t => ({
    time: sched.unit === 'hour' ? `${t.sd === date ? fmtTime(t.st) : fmtTime(`${String(sched.hourFrom).padStart(2, '0')}:00`)}〜${(t.ed || t.sd) === date ? fmtTime(t.et) : ''}` : '',
    leader: t.tanto || '', work: t.name, workers: '', shikaku: '', safety: t.memo || ''
  }));
  return rows;
}

// 型から本文の下書きを作る。現場情報と工程表の内容を入れる
export function newBody(key, site, opt = {}) {
  const tpl = TEMPLATES[key];
  if (!tpl) throw new Error(`施工資料の型がありません：${key}`);
  const i = site.info || {};
  const b = {};
  for (const f of tpl.fields) b[f.k] = f.type === 'table' ? [] : '';
  const taisei = () => [
    { role: '現場責任者', company: sekoshaOf(i), name: i.sekinin || '', memo: '' },
    { role: '施工管理', company: sekoshaOf(i), name: i.tanto || '', memo: '' },
    ...String(i.kyoryoku || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(c => ({ role: '協力会社', company: c, name: '', memo: '' }))
  ];
  const date = opt.date || i.from || today();
  if (key === 'keikaku') {
    b.gaiyo = gaiyoText(i); b.naiyo = `工期：${period(i)}\n概要：${i.gaiyo || ''}\n主要工事数量：\n使用機器：`;
    b.taisei = taisei(); b.zentai = i.hannyu ? `搬入・搬出の条件：${i.hannyu}` : ''; b.youbou = YOUBOU; b.kotei = koteiText(site, opt.schedId);
  } else if (key === 'youryou') {
    b.sousoku = `本書は、${i.koji || '本工事'}の施工の要領を定めるものです。作業は本書と、客先の構内ルールに従って行います。`;
    b.gaiyo = gaiyoText(i); b.taisei = taisei(); b.flow = koteiText(site, opt.schedId);
    b.anzen = ['・作業前に KY（危険予知）活動を行う', '・保護具（ヘルメット・安全靴・手袋・墜落制止用器具）を着用する', '・高所作業・玉掛け・電気の作業は、有資格者が行う', i.rule ? `・構内ルール：${i.rule}` : ''].filter(Boolean).join('\n');
    b.shiunten = '・試運転（最終日の午後）\n・稼働立会（翌日の午前）';
  } else if (key === 'tejun') {
    b.jisshi = date; b.sagyo = i.koji || '';
    b.steps = [{ kubun: '準備', tejun: '朝礼・KY、作業範囲の区画', kyusho: '', danger: '', kanou: '', judai: '', risk: '', taisaku: '', sekinin: '' }];
  } else if (key === 'shiji') {
    const sched = (site.schedules || []).find(s => s.id === opt.schedId) || (site.schedules || []).find(s => tasksOnDate(s, date).length) || null;
    b.date = date; b.sagyo = i.koji || '';
    b.rows = [{ time: '', leader: i.sekinin || '', work: '朝礼・KY（危険予知活動）', workers: '全員', shikaku: '', safety: '' }, ...shijiRows(site, sched, date)];
  } else if (key === 'ky') {
    b.date = date; b.basho = i.genba || ''; b.shiki = i.sekinin || '';
    b.sagyo = pickScheds(site, opt.schedId).flatMap(s => tasksOnDate(s, date).map(t => `・${t.name}`)).join('\n');
    b.rounds = [{ danger: '', level: '', mark: '', taisaku: '' }, { danger: '', level: '', mark: '', taisaku: '' }, { danger: '', level: '', mark: '', taisaku: '' }];
    b.shikakusha = ['高所作業', '低圧電気', 'クレーン', 'フォークリフト', '玉掛け', '砥石', '火気監視'].map(g => ({ gyomu: g, name: '' }));
  } else if (key === 'kanryo') {
    b.kanriNo = i.ankenNo || ''; b.setsubi = [i.maker, i.kata].filter(Boolean).join(' '); b.naiyo = i.koji || ''; b.sagyosha = i.sekinin || '';
  }
  return b;
}
