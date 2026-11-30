/**
 * 現場写真フォルダ 整理スクリプト（Google Apps Script）
 * 作成日：2026年11月30日
 *
 * ■ 使い方
 *  1. okada.apt@gmail.com で https://script.google.com を開き「新しいプロジェクト」
 *  2. このファイルの中身を全部貼り付けて保存
 *  3. 関数「整理実行」を選んで ▶実行（初回は権限の許可が必要）
 *     → DRY_RUN = true のため、まず「実行ログ」に予定内容だけが出ます（何も変更しません）
 *  4. ログを確認して問題なければ DRY_RUN を false にして、もう一度 ▶実行
 *
 * ■ 方針
 *  ・削除は一切しない（移動と名前変更のみ）
 *  ・同じ客先で分かれているフォルダは、親フォルダの中へサブフォルダとして入れる
 *  ・関係が不明確な「〇〇・〇〇」の複合フォルダ、読み仮名だけのフォルダは触らない
 */

const DRY_RUN = true;                                   // ← 確認後に false へ
const ROOT_ID = '10_AdeUoacaZKaYB7z_BeaKawaiBGy762';    // 現場写真

// ---- 1) 名前変更（その場で） ----------------------------------------------
const RENAMES = [
  // [ID, 新しい名前, メモ]
  ['1FD0jFZHMi_ByZGFEwuhRrUM-7VHpWMpC', 'やまだい',  '末尾の全角スペース除去'],
  ['14Jvxs9lEkLG_8p2HGTbxteVrwYgYUhSf', '東洋合成',  '「合成」の重複を修正'],
];

// ---- 2) 既存の親フォルダへ統合（サブフォルダとして移動＋改名） ------------
const NEST_INTO_EXISTING = [
  // [移動するID, 移動先(親)ID, 移動後の名前]
  ['14dEJRrZyd7_i5I8QLcsTOdJ_XD0qGjkN', '10EFTabOsOT_jqUNEw0ssGr4hLSd_2oiJ', '年次点検'],               // キシヤ　年次 → キシヤ/
  ['1-1Nxuxq-VBAx6_8Jik2-CU-Cwslvk3Kd', '14Wjbj0Qd_FsXRbhnlwO1VIARPzhEUE9k', '佐伯'],                   // 大和冷機　佐伯 → 大和冷機/
  ['187TH70qzMd1QWlwwZ7WhufsomKolD7Rv', '14iy9O2HNxkx1ATEJhHbLPRRs-8MVp30a', '工事'],                   // 扶桑　工事 → 扶桑/
  ['1PUAAjZM61XwWIwgpuOFT4SbJJbuqcgvc', '17XFZI0GIMXAhu4bGzg6sUGNUaFsecGIn', '2026年11月06日追加分'],   // 節辰 → 節辰商店/
  ['1UEXsqZEIhLAl6MHFd6FSaJI5a_HBh8_a', '13RaVNGvqG2xkc19WbXV98Oxe-uxBi1JP', '追加工事'],               // レゾナック追加工事 → レゾナック/
  ['13siHsnKMH3R0yoaJ_TwuXlMi3m3u4HKL', '1cqmbgzOpVZNkVmQdJn1MiPpE9n37IbLh', '2024年08月20日'],         // 横須賀　8.20 → 横須賀/
  ['1C5FTJgeiW5l8e__ivQ1VvS1KEPxX12sd', '1sHGgAur8keCSKjHJrQ0X1iM31E8D4Zip', '2026年06月'],             // 新邦工業(重複) → 新邦工業/
  ['1ClnD1WcHf_kFKTRyOwyyOZ09LhkiAhL0', '1ZhU8AXjDsQAytQLgHtQtc17gRQjPwdoz', '2026年07月'],             // 群栄(重複) → 群栄/
  ['1r9MlG2aysdZ1DqVcovRzBBNmEDHBxDK8', '14Jvxs9lEkLG_8p2HGTbxteVrwYgYUhSf', '高浜'],                   // 東洋合成　高浜 → 東洋合成/
  ['1Mog7fvjpstKKP3apu9ytVD_KcuIQyYrZ', '13Posy_8KfMGb0qWODXxvFBF9zt5y7d51', '松戸'],                   // アルプス松戸 → アルプス物流/
  ['1HAdEQUMUlj_0BQOks-ZsUNjdebuumKYI', '1ONNIWUfQYjs7DgNnIV-zBcDWgp2Ds0ct', null],                     // 共同物流.zip → 共同物流/
];

// ---- 3) 新しい親フォルダを作って移動 --------------------------------------
const NEST_INTO_NEW = [
  // [新しい親フォルダ名(現場写真直下), 移動するID, 移動後の名前(nullなら変更なし)]
  ['クボタ',         '11t-bSiJVOUJaluPEHxWkk5QavAAXiV0N', '筑波_年次点検'],
  ['クボタ',         '1_CPtWZpv-CoUyqEgsqhg9taxn4gudqnX', '阪神'],
  ['トーイン',       '1pqmWM5Hv_5ZpDjf8V8dOsxEwqiBCm6lC', '柏'],
  ['トーイン',       '14NItUnxUoXkafdSzulAAI8PfzLtKLvJj', '野田'],
  ['00_未分類',      '14c27leEaM6K0amBlWbAc7m3jAMv-ALC3', null],   // 不明
  ['00_未分類',      '1Rzne9JLFslTzVExQG5HGcHYX4ZsnCzjx', null],   // 横串
  ['99_写真以外',    '1oKzSrZyiYsht0c1xxPiXlax0zAFqtCY4', null],   // Claude outputs
  ['99_写真以外',    '1gvNlWU0NEkmNkntmadM6B3n1qfUAO-3l', null],   // バックアップ　2026.06
];

// ===========================================================================
function 整理実行() {
  const root = DriveApp.getFolderById(ROOT_ID);
  log_('=== ' + (DRY_RUN ? '【確認モード：変更しません】' : '【実行モード】') + ' ===');

  // 1) 名前変更
  RENAMES.forEach(([id, newName, memo]) => {
    try {
      const f = DriveApp.getFolderById(id);
      log_(`名前変更: 「${f.getName()}」→「${newName}」（${memo}）`);
      if (!DRY_RUN) f.setName(newName);
    } catch (e) { log_('× 失敗 ' + id + ' : ' + e); }
  });

  // 2) 既存の親へ統合
  NEST_INTO_EXISTING.forEach(([id, parentId, newName]) => moveItem_(id, DriveApp.getFolderById(parentId), newName));

  // 3) 新しい親を作って移動
  const cache = {};
  NEST_INTO_NEW.forEach(([parentName, id, newName]) => {
    if (!cache[parentName]) cache[parentName] = getOrCreate_(root, parentName);
    moveItem_(id, cache[parentName], newName);
  });

  log_('=== 完了 ===');
}

function moveItem_(id, parent, newName) {
  try {
    let item;
    try { item = DriveApp.getFolderById(id); } catch (_) { item = DriveApp.getFileById(id); }
    const from = item.getName();
    const parentName = parent ? parent.getName() : '(新規作成予定)';
    log_(`移動: 「${from}」→「${parentName}/${newName || from}」`);
    if (DRY_RUN) return;
    item.moveTo(parent);
    if (newName) item.setName(newName);
  } catch (e) { log_('× 失敗 ' + id + ' : ' + e); }
}

function getOrCreate_(root, name) {
  const it = root.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  log_(`フォルダ作成: 「現場写真/${name}」`);
  return DRY_RUN ? null : root.createFolder(name);
}

function log_(msg) { console.log(msg); }
