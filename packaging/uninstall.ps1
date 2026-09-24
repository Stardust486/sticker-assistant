$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
$appName = "QQ微信表情包导出助手"
$installDir = Split-Path -Parent $PSCommandPath
$appPath = Join-Path $installDir "$appName.exe"
$answer = [Windows.Forms.MessageBox]::Show(
    "确定卸载 $appName？已导出的图片和历史记录不会删除。", "卸载 $appName",
    [Windows.Forms.MessageBoxButtons]::YesNo, [Windows.Forms.MessageBoxIcon]::Question
)
if ($answer -ne [Windows.Forms.DialogResult]::Yes) { exit 0 }

Get-Process -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -eq $appPath } catch { $false }
} | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500
Remove-Item -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQWeChatStickerExport" -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\$appName.lnk") -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath("Desktop")) "$appName.lnk") -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $installDir -Recurse -Force
[Windows.Forms.MessageBox]::Show("已卸载。导出图片和历史记录保留在原位置。", $appName, "OK", "Information") | Out-Null
