<#
  現場写真 取込・再整理スクリプト（Windows PowerShell 5.1 / 7 対応）
  作成日：2026年11月30日

  ■ やること
    手順1  I:\マイドライブ\現場写真 のフォルダを再整理（名前の修正・同じ客先の統合）
    手順2  デスクトップの iPhone 写真を撮影日ごとにコピーして取り込む
           ・振り分け表.csv で「日付 → 客先フォルダ」を指定した日は、その客先フォルダへ
           ・指定のない日は「00_未分類\iPhone取込\yyyy年MM月\yyyy年MM月dd日」へ

  ■ 安全のための方針
    ・削除は一切しない。写真は「コピー」（元のデスクトップの写真はそのまま残る）
    ・同名ファイルがあれば、サイズが同じならスキップ、違えば _2, _3 … を付ける
    ・既定は確認モード（-Run を付けない限り、何も変更しない）

  ■ 使い方
    1) このファイルを右クリック →「PowerShell で実行」、または PowerShell で
         powershell -ExecutionPolicy Bypass -File ".\現場写真_取込と再整理.ps1"
       → 確認モード。予定内容がログに出て、デスクトップに「振り分け表.csv」ができる
    2) 振り分け表.csv の「客先フォルダ」列に、その日の現場のフォルダ名を記入（空欄なら未分類へ）
       ※ Excel で保存するときは「CSV UTF-8（コンマ区切り）」を選ぶこと（文字化け防止）
         例：2024/06/11 → ろじす秦野    例：2025/12/16 → 古河ロックドリル\点検
    3) 本実行：
         powershell -ExecutionPolicy Bypass -File ".\現場写真_取込と再整理.ps1" -Run
#>
param(
  [switch]$Run,
  [string]$Source = 'C:\Users\APT\Desktop\iphone 写真　バックアップ　2026年6月10日まで',
  [string]$Dest   = 'I:\マイドライブ\現場写真',
  [string]$MapCsv = (Join-Path ([Environment]::GetFolderPath('Desktop')) '振り分け表.csv')
)

$ErrorActionPreference = 'Stop'
$stamp  = Get-Date -Format 'yyyyMMdd_HHmmss'
$logDir = Join-Path ([Environment]::GetFolderPath('Desktop')) '現場写真_整理ログ'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir ("ログ_{0}_{1}.txt" -f ($(if ($Run) {'実行'} else {'確認'})), $stamp)

function Log([string]$m) { Write-Host $m; Add-Content -Path $logFile -Value $m -Encoding UTF8 }

if (-not (Test-Path -LiteralPath $Source)) { throw "取込元が見つかりません: $Source" }
if (-not (Test-Path -LiteralPath $Dest))   { throw "取込先が見つかりません: $Dest （Google Drive for desktop が起動しているか確認）" }

Log ("=== {0}  {1} ===" -f ($(if ($Run) {'【実行モード】'} else {'【確認モード：何も変更しません】'})), (Get-Date))

# ============================================================================
# 手順1  フォルダ再整理
# ============================================================================
Log ''
Log '--- 手順1 フォルダ再整理 ---'

function Rename-Dir($oldName, $newName) {
  $p = Join-Path $Dest $oldName
  if (-not (Test-Path -LiteralPath $p)) { Log "  (なし・済) $oldName"; return }
  if (Test-Path -LiteralPath (Join-Path $Dest $newName)) { Log "  × 同名あり、スキップ: $oldName → $newName"; return }
  Log "  名前変更: $oldName → $newName"
  if ($Run) { Rename-Item -LiteralPath $p -NewName $newName }
}

function Nest-Dir($childName, $parentName, $newChildName) {
  $src = Join-Path $Dest $childName
  if (-not (Test-Path -LiteralPath $src)) { Log "  (なし・済) $childName"; return }
  $parent = Join-Path $Dest $parentName
  if (-not $newChildName) { $newChildName = $childName }
  $to = Join-Path $parent $newChildName
  if (Test-Path -LiteralPath $to) { Log "  × 移動先に同名あり、スキップ: $childName → $parentName\$newChildName"; return }
  Log "  移動: $childName → $parentName\$newChildName"
  if ($Run) {
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent | Out-Null }
    Move-Item -LiteralPath $src -Destination $to
  }
}

# 名前の修正
Rename-Dir 'やまだい　'   'やまだい'
Rename-Dir '東洋合成合成' '東洋合成'

# 同じ客先の統合（親フォルダの中へ）
Nest-Dir 'キシヤ　年次'        'キシヤ'       '年次点検'
Nest-Dir '大和冷機　佐伯'      '大和冷機'     '佐伯'
Nest-Dir '扶桑　工事'          '扶桑'         '工事'
Nest-Dir '節辰'                '節辰商店'     '2026年11月06日追加分'
Nest-Dir 'レゾナック追加工事'  'レゾナック'   '追加工事'
Nest-Dir '横須賀　8.20'        '横須賀'       '2024年08月20日'
Nest-Dir '東洋合成　高浜'      '東洋合成'     '高浜'
Nest-Dir 'アルプス松戸'        'アルプス物流' '松戸'
Nest-Dir 'クボタ筑波　年次点検' 'クボタ'      '筑波_年次点検'
Nest-Dir 'クボタ阪神'          'クボタ'       '阪神'
Nest-Dir 'トーイン柏'          'トーイン'     '柏'
Nest-Dir 'トーイン野田'        'トーイン'     '野田'
Nest-Dir '共同物流.zip'        '共同物流'     $null
Nest-Dir '不明'                '00_未分類'    $null
Nest-Dir '横串'                '00_未分類'    $null
Nest-Dir 'Claude outputs'      '99_写真以外'  $null
Nest-Dir 'バックアップ　2026.06' '99_写真以外' $null

# 「新邦工業」「群栄」は同名フォルダが2つある（Driveでは同名可、PCでは「新邦工業 (1)」のように見える）
foreach ($base in @('新邦工業', '群栄')) {
  $dups = Get-ChildItem -LiteralPath $Dest -Directory | Where-Object { $_.Name -match ('^' + [regex]::Escape($base) + '\s*\(\d+\)$') }
  foreach ($d in $dups) { Nest-Dir $d.Name $base ('重複統合_' + $d.Name) }
  if (-not $dups) { Log "  (重複なし・済) $base" }
}

# ============================================================================
# 手順2  iPhone 写真の取込
# ============================================================================
Log ''
Log '--- 手順2 iPhone 写真の取込 ---'

$exts = @('.jpg', '.jpeg', '.heic', '.png', '.mov', '.mp4', '.gif', '.dng')
$files = Get-ChildItem -LiteralPath $Source -Recurse -File | Where-Object { $exts -contains $_.Extension.ToLower() }
$skipped = Get-ChildItem -LiteralPath $Source -Recurse -File | Where-Object { $exts -notcontains $_.Extension.ToLower() }
Log ("  対象 {0} 件 / 対象外 {1} 件（.AAE 編集情報など。コピーしません）" -f $files.Count, $skipped.Count)

# 撮影日時の取得：JPEG は EXIF、それ以外は Windows のプロパティ、無ければ更新日時
Add-Type -AssemblyName System.Drawing
$shell = New-Object -ComObject Shell.Application
$folderCache = @{}

function Get-TakenDate([IO.FileInfo]$f) {
  $ext = $f.Extension.ToLower()
  if ($ext -eq '.jpg' -or $ext -eq '.jpeg') {
    try {
      $fs  = [IO.File]::OpenRead($f.FullName)
      try {
        $img = [Drawing.Image]::FromStream($fs, $false, $false)
        try {
          if ($img.PropertyIdList -contains 36867) {
            $s = [Text.Encoding]::ASCII.GetString($img.GetPropertyItem(36867).Value).Trim([char]0)
            return @{ Date = [datetime]::ParseExact($s, 'yyyy:MM:dd HH:mm:ss', $null); By = 'EXIF' }
          }
        } finally { $img.Dispose() }
      } finally { $fs.Dispose() }
    } catch { }
  }
  try {
    $dir = $f.DirectoryName
    if (-not $folderCache.ContainsKey($dir)) { $folderCache[$dir] = $shell.Namespace($dir) }
    $item = $folderCache[$dir].ParseName($f.Name)
    foreach ($prop in @('System.Photo.DateTaken', 'System.Media.DateEncoded')) {
      $v = $item.ExtendedProperty($prop)
      if ($v) { return @{ Date = ([datetime]::SpecifyKind([datetime]$v, 'Utc')).ToLocalTime(); By = 'プロパティ' } }
    }
  } catch { }
  return @{ Date = $f.LastWriteTime; By = '更新日時' }
}

$rows = foreach ($f in $files) {
  $t = Get-TakenDate $f
  [pscustomobject]@{ File = $f; Date = $t.Date; By = $t.By; Day = $t.Date.ToString('yyyy/MM/dd') }
}

# 振り分け表（日付 → 客先フォルダ）
$map = @{}
if (Test-Path -LiteralPath $MapCsv) {
  foreach ($r in (Import-Csv -LiteralPath $MapCsv -Encoding UTF8)) {
    if ($r.'客先フォルダ' -and $r.'客先フォルダ'.Trim()) {
      # Excel で保存すると 2024/6/11 のように変わるため、日付を正規化してから使う
      try { $key = ([datetime]::Parse($r.'日付')).ToString('yyyy/MM/dd') } catch { Log "  × 日付を読めません: $($r.'日付')"; continue }
      $map[$key] = $r.'客先フォルダ'.Trim()
    }
  }
  Log ("  振り分け表を読み込み：{0} 日分の指定あり" -f $map.Count)
} else {
  Log '  振り分け表なし（全件 00_未分類 へ）'
}

# 振り分け表のひな形を（無ければ）作成・日付一覧を更新
$days = $rows | Group-Object Day | Sort-Object Name | ForEach-Object {
  $first = ($_.Group | Sort-Object Date | Select-Object -First 1)
  [pscustomobject]@{
    '日付'       = $_.Name
    '枚数'       = $_.Count
    '時間帯'     = ('{0:HH:mm}～{1:HH:mm}' -f $first.Date, ($_.Group | Sort-Object Date | Select-Object -Last 1).Date)
    '最初の写真' = $first.File.Name
    '客先フォルダ' = $(if ($map.ContainsKey($_.Name)) { $map[$_.Name] } else { '' })
  }
}
$days | Export-Csv -LiteralPath $MapCsv -NoTypeInformation -Encoding UTF8
Log ("  振り分け表を出力：{0}（{1} 日分）" -f $MapCsv, @($days).Count)

# コピー
$copied = 0; $same = 0; $renamed = 0
foreach ($r in $rows) {
  $d = $r.Date
  $dayName = $d.ToString('yyyy年MM月dd日')
  if ($map.ContainsKey($r.Day)) {
    $toDir = Join-Path (Join-Path $Dest $map[$r.Day]) $dayName
  } else {
    $toDir = Join-Path $Dest ('00_未分類\iPhone取込\' + $d.ToString('yyyy年MM月') + '\' + $dayName)
  }
  $to = Join-Path $toDir $r.File.Name
  if (Test-Path -LiteralPath $to) {
    if ((Get-Item -LiteralPath $to).Length -eq $r.File.Length) { $same++; continue }
    $n = 2
    do {
      $to = Join-Path $toDir ('{0}_{1}{2}' -f $r.File.BaseName, $n, $r.File.Extension); $n++
    } while (Test-Path -LiteralPath $to)
    $renamed++
  }
  Add-Content -Path $logFile -Value ("  コピー[{0}] {1} → {2}" -f $r.By, $r.File.FullName, $to) -Encoding UTF8
  if ($Run) {
    New-Item -ItemType Directory -Force -Path $toDir | Out-Null
    Copy-Item -LiteralPath $r.File.FullName -Destination $to
  }
  $copied++
}

Log ''
Log ("=== 結果：コピー{0} {1} 件（うち名前に番号付与 {2} 件）／同一ファイルのためスキップ {3} 件 ===" -f `
     ($(if ($Run) {''} else {'予定'})), $copied, $renamed, $same)
Log "ログ：$logFile"
if (-not $Run) { Log '問題なければ、振り分け表.csv を記入してから -Run を付けて再実行してください。' }
