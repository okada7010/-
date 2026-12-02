// 図記号の編集画面・機器ボックス・共通部品の登録（Task 10 で作る）
export function initSymEditor(app) {
  app.A.symedit = () => app.toast('図記号の編集画面は準備中です');
  app.A.boxedit = () => app.toast('機器ボックスの作成は準備中です');
}
