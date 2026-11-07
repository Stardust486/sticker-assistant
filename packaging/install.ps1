$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms

$appName = "QQ微信表情包导出助手"
$appExe = "$appName.exe"
$installDir = Join-Path $env:LOCALAPPDATA "Programs\$appName"
$appPath = Join-Path $installDir $appExe
$startMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$shortcutPath = Join-Path $startMenuDir "$appName.lnk"
$registryPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQWeChatStickerExport"
$sourceDir = Split-Path -Parent $PSCommandPath

try {
    New-Item -ItemType Directory -Path $installDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $sourceDir $appExe) -Destination $appPath -Force
    Copy-Item -LiteralPath (Join-Path $sourceDir "uninstall.ps1") -Destination $installDir -Force

    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $appPath
    $shortcut.WorkingDirectory = $installDir
    $shortcut.IconLocation = "$appPath,0"
    $shortcut.Save()

    New-Item -Path $registryPath -Force | Out-Null
    $registryValues = [ordered]@{
        DisplayName = $appName
        DisplayVersion = "0.1.0"
        Publisher = $appName
        InstallLocation = $installDir
        DisplayIcon = $appPath
        UninstallString = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $installDir 'uninstall.ps1')`""
        NoModify = 1
        NoRepair = 1
    }
    foreach ($entry in $registryValues.GetEnumerator()) {
        $kind = if ($entry.Value -is [int]) { "DWord" } else { "String" }
        New-ItemProperty -Path $registryPath -Name $entry.Key -Value $entry.Value -PropertyType $kind -Force | Out-Null
    }

    $desktopChoice = [Windows.Forms.MessageBox]::Show(
        "安装已完成。是否创建桌面快捷方式？", $appName,
        [Windows.Forms.MessageBoxButtons]::YesNo, [Windows.Forms.MessageBoxIcon]::Question
    )
    if ($desktopChoice -eq [Windows.Forms.DialogResult]::Yes) {
        $desktopShortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "$appName.lnk"))
        $desktopShortcut.TargetPath = $appPath
        $desktopShortcut.WorkingDirectory = $installDir
        $desktopShortcut.IconLocation = "$appPath,0"
        $desktopShortcut.Save()
    }
    Start-Process -FilePath $appPath
} catch {
    [Windows.Forms.MessageBox]::Show($_.Exception.Message, "$appName 安装失败", "OK", "Error") | Out-Null
    exit 1
}
