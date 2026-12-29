// 画面テスト（e2e.mjs）用の現場（架空の内容）。画面の「サンプル」を入れ替えても、テストの数字が変わらないように、ここに固定する
import { newSite } from '../src/core/model.js';
import { newSchedule, newTask, setBase } from '../src/core/schedule.js';
import { newDaily, newWorker } from '../src/core/daily.js';
import { newTodo } from '../src/core/todo.js';
import { newDoc, autoDocNo } from '../src/core/docs.js';
import { newBody } from '../src/core/templates.js';

export function fixtureSite() {
  const s = newSite();
  Object.assign(s.info, {
    ankenNo: 'E26-999', kyaku: 'サンプル物流株式会社', genba: '第一物流センター', jusho: '○○県○○市○○ 1-2-3', koji: '2号機 昇降ワイヤ交換工事',
    from: '2026-12-26', to: '2026-12-28', kyakuTanto: '設備課 ご担当者', sekinin: '現場 太郎', tanto: '施工 花子', kyoryoku: 'サンプル工業',
    maker: '（メーカー名）', kata: 'スタッカークレーン', nonyu: '2010年4月', kado: '月〜土 8:00〜20:00', tenken: '年1回',
    gaiyo: '2号機の昇降ワイヤを交換し、試運転と稼働立会を行う。', rule: '構内は時速 10km 以下。喫煙は指定の場所のみ。',
    hannyu: '搬入は 9:00〜10:00。フォークリフトは客先より借用。', nyujo: '入場時に守衛所で受付。駐車は第2駐車場。', kinkyu: '（緊急連絡先を記入）'
  });
  s.info.equip = [{ name: 'スタッカークレーン', qty: '4', goki: '1〜4号機', memo: '今回の対象は2号機' }];

  const sc = newSchedule('工程表', 'hour');
  const T = (kubun, name, sd, st, ed, et, tanto = '') => sc.tasks.push(newTask({ kubun, name, sd, st, ed, et, tanto }));
  T('機械工事', '搬入・養生・作業準備', '2026-12-26', '09:00', '2026-12-26', '10:00');
  T('機械工事', '既設ワイヤの取外し', '2026-12-26', '10:00', '2026-12-26', '15:00', 'サンプル工業');
  T('機械工事', '新しいワイヤの取付け・張り調整', '2026-12-26', '15:00', '2026-12-27', '12:00', 'サンプル工業');
  T('電気・制御', '原点・位置の再学習', '2026-12-27', '13:00', '2026-12-27', '15:00');
  T('電気・制御', '試運転', '2026-12-27', '15:00', '2026-12-27', '18:00');
  T('本稼働立会', '稼働立会', '2026-12-28', '09:00', '2026-12-28', '12:00');
  sc.notes.push('フォークリフトの貸出しをお願いします。', '旧ワイヤは客先にて処分をお願いします。');
  sc.crew = [{ date: '2026-12-26', people: 6, cars: 3, memo: '' }, { date: '2026-12-27', people: 6, cars: 3, memo: '' }, { date: '2026-12-28', people: 2, cars: 1, memo: '' }];
  s.schedules.push(sc);

  // 全体工程（1日刻み：予定・実績のガントチャート）
  const g = newSchedule('全体工程（ガントチャート）', 'day');
  const G = (kubun, name, tanto, nin, sd, ed, prog, asd = '', aed = '') => g.tasks.push(newTask({ kubun, name, tanto, nin, sd, ed, prog, asd, aed }));
  G('準備工', '現場調査・採寸', 'APT 施工管理部', 2, '2026-12-14', '2026-12-15', 100, '2026-12-14', '2026-12-15');
  G('準備工', '施工計画書・安全書類の提出', 'APT 施工管理部', 1, '2026-12-16', '2026-12-18', 100, '2026-12-16', '2026-12-21');
  G('検査・立会', '着工前打合せ', '客先立会', 0, '2026-12-22', '2026-12-22', 100, '2026-12-22', '2026-12-22');
  G('準備工', '資材の手配・搬入準備', 'サンプル工業', 2, '2026-12-21', '2026-12-24', 50, '2026-12-23', '');
  G('機械工事', 'ワイヤの交換（取外し・取付け・張り調整）', 'サンプル工業', 6, '2026-12-26', '2026-12-27', 0);
  G('電気・制御', '原点・位置の再学習・試運転', 'APT 機械制御部', 2, '2026-12-27', '2026-12-27', 0);
  G('検査・立会', '稼働立会', '客先立会', 0, '2026-12-28', '2026-12-28', 0);
  setBase(g, '2026-12-24');
  g.crew = [{ date: '2026-12-14', people: 2, cars: 1, memo: '', weather: '晴' }, { date: '2026-12-15', people: 2, cars: 1, memo: '', weather: '曇' }, { date: '2026-12-23', people: 2, cars: 1, memo: '', weather: '雨' }];
  g.holidays = [{ date: '2026-12-29', name: '年末年始休暇' }, { date: '2026-12-30', name: '年末年始休暇' }, { date: '2026-12-31', name: '年末年始休暇' }];
  s.schedules.push(g);

  const d = newDaily('2026-12-26');
  Object.assign(d, { weather: '晴', naiyo: '2号機 昇降ワイヤ交換（1日目）', work: '・搬入・養生・作業準備\n・既設ワイヤの取外し\n・新しいワイヤの取付け（途中まで）', next: '・張り調整\n・位置の再学習、試運転', issues: '特になし' });
  d.workers = [newWorker({ company: '株式会社APT', name: '現場 太郎', route: '事務所〜現場（社用車）' }), newWorker({ company: '株式会社APT', name: '施工 花子', overtime: 1, to: '19:00' }), newWorker({ company: 'サンプル工業', name: '協力 一郎' })];
  s.daily.push(d);

  s.todos.push(newTodo(s.todos, { date: '2026-12-20', place: '2号機', bunrui: '客先依頼', kihyo: '施工 花子', content: 'フォークリフトの貸出しを依頼する', tanto: '施工 花子', due: '2026-12-22', status: '完了', done: '2026-12-21' }));
  s.todos.push(newTodo(s.todos, { date: '2026-12-20', place: '2号機', bunrui: '懸念', kihyo: '現場 太郎', content: 'ワイヤの納期を確認する', tanto: '現場 太郎', due: '2026-12-24', status: '対応中', joukyo: '仕入先へ確認中' }));

  const y = newDoc({ group: 'shiryo', type: '施工要領書', title: '2号機 昇降ワイヤ交換工事 施工要領書', tpl: 'youryou', body: newBody('youryou', s), by: '施工 花子', date: '2026-12-22' });
  y.no = autoDocNo(s.docs, y.type);
  s.docs.push(y);
  return s;
}
