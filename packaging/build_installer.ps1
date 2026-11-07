$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$exeName = "QQ微信表情包导出助手.exe"
$sourceExe = Join-Path $root "dist\$exeName"
$buildDir = [IO.Path]::GetFullPath((Join-Path $root "build"))
$stageDir = [IO.Path]::GetFullPath((Join-Path $buildDir "installer_payload"))
$outputDir = Join-Path $root "dist"
$outputExe = Join-Path $outputDir "QQ微信表情包导出助手-安装版.exe"
$iconPath = Join-Path $root "src\wechat_meme_export\assets\app_icon.ico"
$sedPath = Join-Path $buildDir "installer.sed"
$iexpress = Join-Path $env:WINDIR "System32\iexpress.exe"

if (-not (Test-Path $sourceExe)) { throw "EXE 不存在，请先运行 build_exe.bat: $sourceExe" }
if (-not (Test-Path $iexpress)) { throw "找不到 Windows IExpress: $iexpress" }
if (-not (Test-Path $buildDir)) { New-Item -ItemType Directory -Path $buildDir | Out-Null }
if (Test-Path $stageDir) {
    if (-not $stageDir.StartsWith($buildDir + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw "拒绝清理构建目录之外的路径: $stageDir"
    }
    Remove-Item -LiteralPath $stageDir -Recurse -Force
}
New-Item -ItemType Directory -Path $stageDir | Out-Null
Copy-Item -LiteralPath $sourceExe -Destination (Join-Path $stageDir $exeName)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "install.ps1") -Destination $stageDir
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "uninstall.ps1") -Destination $stageDir

$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=0
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$outputExe
FriendlyName=QQ微信表情包导出助手
ExtractTitle=QQ微信表情包导出助手
ExtractIcon=$iconPath
AppLaunched=powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File install.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
FILE0=$exeName
FILE1=install.ps1
FILE2=uninstall.ps1
[SourceFiles]
SourceFiles0=$stageDir
[SourceFiles0]
%FILE0%=
%FILE1%=
%FILE2%=
"@
Set-Content -LiteralPath $sedPath -Value $sed -Encoding Default
if (Test-Path $outputExe) { Remove-Item -LiteralPath $outputExe -Force }
$process = Start-Process -FilePath $iexpress -ArgumentList @("/N", $sedPath) -Wait -PassThru
if ($process.ExitCode -ne 0 -or -not (Test-Path $outputExe)) {
    throw "IExpress 构建失败，退出码 $($process.ExitCode)"
}
Write-Output "安装包已生成: $outputExe"
