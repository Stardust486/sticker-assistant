@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Missing .venv\Scripts\python.exe. Run 启动助手.bat once to prepare the app environment.
  pause
  exit /b 1
)

set "PYTHONPATH=%CD%\src;%PYTHONPATH%"
if exist ".venv\tcl\tcl8.6\init.tcl" set "TCL_LIBRARY=%CD%\.venv\tcl\tcl8.6"
if exist ".venv\tcl\tk8.6\tk.tcl" set "TK_LIBRARY=%CD%\.venv\tcl\tk8.6"
if not exist "build\spec" mkdir "build\spec"

.venv\Scripts\python.exe -c "import PyInstaller" >nul 2>nul
if errorlevel 1 (
  echo Installing the optional build dependency from the configured pip index...
  .venv\Scripts\python.exe -m pip install -e ".[build]"
  if errorlevel 1 goto failed
)

.venv\Scripts\python.exe -m PyInstaller --clean --noconfirm --onefile --windowed --name "QQ微信表情包导出助手" --icon "%CD%\src\wechat_meme_export\assets\app_icon.ico" --specpath "%CD%\build\spec" --paths "%CD%\src" --add-data "%CD%\src\wechat_meme_export\assets;wechat_meme_export\assets" --distpath "%CD%\dist" --workpath "%CD%\build\pyinstaller" "packaging\gui_launcher.py"
if errorlevel 1 goto failed

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\packaging\build_installer.ps1"
if errorlevel 1 goto failed

echo.
echo Build complete:
echo   %CD%\dist\QQ微信表情包导出助手.exe
echo   %CD%\dist\QQ微信表情包导出助手-安装版.exe
pause
exit /b 0

:failed
echo.
echo Build failed. Review the error output above.
pause
exit /b 1
