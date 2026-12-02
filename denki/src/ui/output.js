// 印刷（PDF）・DXF・部品表・サンプル（Task 11 で作る）
export function initOutput(app) {
  app.A.print = () => app.toast('印刷は準備中です');
  app.A.dxf = () => app.toast('DXF は準備中です');
  app.A.bom = () => app.toast('部品表は準備中です');
  app.A.sample = () => app.toast('サンプルは準備中です');
}
