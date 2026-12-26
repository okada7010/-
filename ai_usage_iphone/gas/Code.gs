// AI 使用量：Google ドライブの ai_usage.json を、iPhone の Scriptable に渡す（Apps Script のウェブアプリ）
//
// PC の iphone_sync.py が Google ドライブのフォルダに書き出した ai_usage.json を、そのまま返します。
// 返すのは、利用枠の％とリセット時刻、日別のトークン量だけです。
// このウェブアプリの URL を知っている人は値を見られるので、URL は人に渡さないでください。

// ai_usage.json を置くフォルダの ID（ドライブでフォルダを開いたときの URL の、folders/ の後ろの部分）
const FOLDER_ID = "ここにフォルダのIDを貼り付ける";
const FILE_NAME = "ai_usage.json";

function doGet() {
  return ContentService.createTextOutput(readUsage_()).setMimeType(ContentService.MimeType.JSON);
}

// ai_usage.json の中身を返す。読めないときは {"error": "理由"} を返す（Scriptable の画面に出る）
function readUsage_() {
  try {
    const files = DriveApp.getFolderById(FOLDER_ID).getFilesByName(FILE_NAME);
    let newest = null;
    while (files.hasNext()) {
      const f = files.next();
      if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
    }
    if (!newest) return JSON.stringify({ error: "ドライブのフォルダに " + FILE_NAME + " がありません" });
    return newest.getBlob().getDataAsString("UTF-8");
  } catch (e) {
    return JSON.stringify({ error: "ドライブを読めません（フォルダの ID を確認してください）" });
  }
}

// 動作確認用：エディタでこの関数を選んで「実行」すると、返す中身がログに出る
function check() {
  console.log(readUsage_());
}
