// 施工体制台帳・施工体系図・再下請負通知書・作業員名簿・チェックリスト・掲示文の、入力の項目（国土交通省の作成例の項目）
export const UM = ['有', '無'], HOKEN = ['加入', '未加入', '適用除外'], SEN = ['専任', '非専任'], DAI = ['大臣', '知事'], TOKU = ['特定', '一般'];
const T = (k, label, o = {}) => ({ k, label, type: 'text', ...o }), D = (k, label, o = {}) => ({ k, label, type: 'date', ...o }), A = (k, label, o = {}) => ({ k, label, type: 'area', rows: 2, ...o });
const P = (k, label, opts) => ({ k, label, type: 'select', opts: ['', ...opts] });
const sec = (name, list) => list.map((f, n) => (n ? f : { ...f, sec: name }));

const kyoka = n => [T(`k${n}gyo`, `許可業種${n}`, { ph: '例：機械器具設置工事業' }), P(`k${n}dai`, `大臣・知事${n}`, DAI), P(`k${n}toku`, `特定・一般${n}`, TOKU), T(`k${n}no`, `許可番号${n}`, { ph: '第○○号の番号' }), D(`k${n}date`, `許可（更新）年月日${n}`)];
const hoken = [P('kenko', '健康保険', HOKEN), P('nenkin', '厚生年金保険', HOKEN), P('koyo', '雇用保険', HOKEN)];
const kigo = (p, t) => [T(`${p}Ei`, `${t}営業所の名称`), T(`${p}Kenko`, `${t}健康保険（整理記号等）`), T(`${p}Nenkin`, `${t}厚生年金保険（整理記号等）`), T(`${p}Koyo`, `${t}雇用保険（整理記号等）`)];
const kojin = [T('anzen', '安全衛生責任者名'), T('suishin', '安全衛生推進者名'), T('koyoKanri', '雇用管理責任者名')];
const senmon = (n = '') => [T(`senmon${n}`, `専門技術者名${n}`), T(`senmon${n}Shikaku`, `資格内容（専門技術者${n}）`), T(`senmon${n}Koji`, `担当工事内容（専門技術者${n}）`)];
const shunin = [T('shunin', '主任技術者名'), P('shuninSen', '専任・非専任', SEN), T('shuninShikaku', '資格内容（主任技術者）')];
const gaikoku = [P('tokutei', '一号特定技能外国人の従事', UM), P('gino', '外国人技能実習生の従事', UM)];
const koki = [D('from', '工期（自）'), D('to', '工期（至）')];

// 下請負人・再下請負人（1社分）
const SUB = tel => [
  ...sec('会社・工事', [T('name', '会社名・事業者ID'), T('daihyo', '代表者名'), T('addr', tel ? '住所・電話番号' : '住所'), A('koji', '工事名称及び工事内容'), ...koki, D('keiyaku', '契約日')]),
  ...sec('建設業の許可（施工に必要な許可業種）', [...kyoka(1), ...kyoka(2)]),
  ...sec('健康保険等の加入状況', [...hoken, ...kigo('ho', '')]),
  ...sec('技術者等', [T('genba', '現場代理人名'), T('genbaKen', '権限及び意見申出方法'), ...shunin, ...kojin, ...senmon(), ...gaikoku])
];
const list = (k, label, fields, unit, add) => ({ k, label, type: 'list', fields, unit, add });

const DAICHO = [
  ...sec('作成', [D('sakusei', '作成年月日'), T('kaisha', '会社名・事業者ID'), T('jigyosho', '事業所名・現場ID')]),
  ...sec('建設業の許可', [...kyoka(1), ...kyoka(2)]),
  ...sec('工事', [A('koji', '工事名称及び工事内容'), A('hacchu', '発注者名及び住所'), ...koki, D('keiyaku', '契約日')]),
  ...sec('契約営業所', [T('motoName', '元請契約：名称'), T('motoAddr', '元請契約：住所'), T('shitaName', '下請契約：名称'), T('shitaAddr', '下請契約：住所')]),
  ...sec('健康保険等の加入状況', [...hoken, ...kigo('mo', '元請契約：'), ...kigo('si', '下請契約：')]),
  ...sec('監督員・技術者等', [T('hKantoku', '発注者の監督員名'), T('hKantokuKen', '権限及び意見申出方法（発注者の監督員）'), T('kantoku', '監督員名'), T('kantokuKen', '権限及び意見申出方法（監督員）'), T('genba', '現場代理人名'), T('genbaKen', '権限及び意見申出方法（現場代理人）'),
    T('kanri', '監理技術者名・主任技術者名'), P('kanriSen', '専任・非専任', SEN), T('kanriShikaku', '資格内容（監理・主任技術者）'), T('hosa', '監理技術者補佐名'), T('hosaShikaku', '資格内容（監理技術者補佐）'), ...senmon(1), ...senmon(2), ...gaikoku]),
  list('subs', '下請負人に関する事項（1社ごとに、A3 1枚になります）', SUB(false), '下請負人', '下請負人を追加')
];
const SAISHITA = [
  ...sec('提出先・報告する会社', [D('sakusei', '作成年月日'), T('chumon', '直近上位注文者名'), T('moto', '元請名称・事業者ID'), T('addr', '住所（報告下請負業者）'), T('kaisha', '会社名・事業者ID（報告下請負業者）'), T('daihyo', '代表者名（報告下請負業者）')]),
  ...sec('自社に関する事項', [A('koji', '工事名称及び工事内容'), ...koki, D('keiyaku', '注文者との契約日')]),
  ...sec('建設業の許可（施工に必要な許可業種）', [...kyoka(1), ...kyoka(2)]),
  ...sec('健康保険等の加入状況', [...hoken, ...kigo('ho', '')]),
  ...sec('監督員・技術者等', [T('kantoku', '監督員名'), T('kantokuKen', '権限及び意見申出方法（監督員）'), T('genba', '現場代理人名'), T('genbaKen', '権限及び意見申出方法（現場代理人）'), ...shunin, ...kojin, ...senmon(), ...gaikoku]),
  list('subs', '再下請負関係（1社ごとに、A3 1枚になります）', SUB(true), '再下請負人', '再下請負人を追加')
];
const TAIKEIZU = [
  ...sec('形式と工事', [{ k: 'keishiki', label: '形式', type: 'select', opts: ['樹状図', '表形式'] }, T('hacchu', '発注者名'), T('koji', '工事名称'), ...koki]),
  ...sec('元請', [T('moto', '元請名・事業者ID'), T('kantoku', '監督員名'), T('kanri', '監理技術者名・主任技術者名'), T('hosa', '監理技術者補佐名'), T('senmon1', '専門技術者名1'), T('senmon1Koji', '担当工事内容1'), T('senmon2', '専門技術者名2'), T('senmon2Koji', '担当工事内容2')]),
  ...sec('災害防止協議会等', [T('kaicho', '会長（統括安全衛生責任者）'), T('motokata', '元方安全衛生管理者'), T('fuku1', '副会長1'), T('fuku2', '副会長2'), T('shoki', '書記（表形式だけに出ます）'), T('yoshikiNo', '様式の番号（表形式の左上。要らなければ空欄）')]),
  list('subs', '下請負人（1次の下に、その会社から先の2次・3次…を続けて並べます）', [
    { k: 'jisu', label: '請負次数', type: 'select', opts: ['1', '2', '3', '4'] }, T('name', '会社名・事業者ID'), T('daihyo', '代表者名'), T('koji', '工事（内容）'), ...koki,
    T('k1no', '許可番号1'), P('k1toku', '一般・特定の別', TOKU), T('k2no', '許可番号2（表形式だけに出ます）'), T('anzen', '安全衛生責任者'), T('shunin', '主任技術者'), P('tokuteiKoji', '特定専門工事の該当', UM), T('senmon', '専門技術者'), T('senmonKoji', '担当工事内容')
  ], '下請負人', '下請負人を追加')
];
export const KIGO = [['現', '現場代理人'], ['作', '作業主任者（（注）2.）'], ['女', '女性作業員'], ['未', '18歳未満の作業員'], ['主', '主任技術者'], ['職', '職長'], ['安', '安全衛生責任者'], ['能', '能力向上教育'], ['再', '危険有害業務・再発防止教育'], ['習', '外国人技能実習生'], ['1特', '1号特定技能外国人']];
const MEIBO = [
  ...sec('事業所', [D('sakusei', '作成日'), D('teishutsu', '提出日'), T('jigyosho', '事業所の名称・現場ID'), T('shocho', '所長名'), T('ichiji', '一次会社名・事業者ID'), T('jisu', '次数（（　）次会社の数字）', { ph: '例：2' }), T('kaisha', '（　）次会社名・事業者ID')]),
  list('people', '作業員（8名ごとに、A3 1枚になります）', [
    T('kana', 'ふりがな'), T('name', '氏名'), T('id', '技能者ID'), T('shoku', '職種'), T('kigo', '※（記号）', { ph: KIGO.map(x => x[0]).join('・') }), D('birth', '生年月日'), T('age', '年齢（空欄なら、作成日で計算）'),
    T('kenko', '健康保険の名称'), T('nenkin', '年金保険の名称'), T('koyo', '雇用保険（日雇保険・適用除外のとき）'), T('koyoNo', '雇用保険 被保険者番号の下4けた'), P('kentai', '建設業退職金共済制度', UM), P('chutai', '中小企業退職金共済制度', UM),
    A('tokubetsu', '雇入・職長特別教育'), A('ginokoshu', '技能講習'), A('menkyo', '免許'), D('nyujo', '入場年月日'), D('ukeire', '受入教育実施年月日')
  ], '作業員', '作業員を追加')
];
const CHECK = [
  D('sakusei', '確認日'), T('koji', '工事名'), T('kakunin', '確認した人'),
  { k: 'rows', label: 'チェックリスト', type: 'table', cols: [{ k: 'sec', label: '区分', w: 130, type: 'area' }, { k: 'item', label: 'チェックポイント', w: 380, type: 'area' }, { k: 'kekka', label: '結果', w: 70, type: 'select', opts: ['', '○', '×', '－'] }, { k: 'biko', label: '備考', w: 260, type: 'area' }] }
];
const KEIJI = [
  T('atena', '見出し'), A('bun', '本文', { rows: 14 }), T('shogo', '作成建設業者の商号'), A('basho', '再下請負通知書の提出場所')
];
const BIG = { grid: true, papers: ['A3', 'A4'], landscape: true };
export const TAISEI_TPL = {
  daicho: { name: '施工体制台帳', type: '施工体制台帳', ...BIG, fields: DAICHO },
  taikeizu: { name: '施工体系図', type: '施工体系図', ...BIG, fields: TAIKEIZU },
  saishita: { name: '再下請負通知書', type: '再下請負通知書', ...BIG, fields: SAISHITA },
  meibo: { name: '作業員名簿', type: '作業員名簿', ...BIG, fields: MEIBO },
  taiseichk: { name: '施工体制台帳等のチェックリスト', type: '安全書類', grid: true, landscape: true, fields: CHECK },
  keiji: { name: '再下請負通知書の提出を求める掲示', type: '安全書類', grid: true, fields: KEIJI }
};
