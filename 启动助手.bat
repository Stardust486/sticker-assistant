@echo off
if /i not "%~1"=="--hidden" (
  powershell.exe -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%~f0' -ArgumentList '--hidden' -WindowStyle Hidden"
  exit /b 0
)
setlocal
cd /d "%~dp0"
>"startup.log" echo Launcher started %DATE% %TIME%

set "PY_RUN="
where py >nul 2>nul && set "PY_RUN=py -3"
if not defined PY_RUN (
  where python >nul 2>nul && set "PY_RUN=python"
)
if not defined PY_RUN if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" (
  set "PY_RUN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
  set "USING_BUNDLED_PYTHON=1"
)

if not defined PY_RUN goto no_python
%PY_RUN% -c "import sys; raise SystemExit(sys.version_info < (3, 10))" >nul 2>nul
if errorlevel 1 goto no_python

if not exist ".venv\Scripts\python.exe" %PY_RUN% -m venv --system-site-packages .venv
if errorlevel 1 goto failed

set "PYTHONPATH=%~dp0src;%PYTHONPATH%"
if defined USING_BUNDLED_PYTHON (
  set "BUNDLED_TCL=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\tcl"
  if not exist ".venv\tcl\tcl8.6\init.tcl" xcopy "%BUNDLED_TCL%\tcl8.6" ".venv\tcl\tcl8.6\" /e /i /y >nul
  if not exist ".venv\tcl\tk8.6\tk.tcl" xcopy "%BUNDLED_TCL%\tk8.6" ".venv\tcl\tk8.6\" /e /i /y >nul
  set "TCL_LIBRARY=%~dp0.venv\tcl\tcl8.6"
  set "TK_LIBRARY=%~dp0.venv\tcl\tk8.6"
)
.venv\Scripts\python.exe -c "import cryptography, PIL" >nul 2>nul
if errorlevel 1 (
  echo Installing required packages. Pip uses your configured package index or mirror.>>"startup.log"
  .venv\Scripts\python.exe -m pip install -e . >>"startup.log" 2>&1
  if errorlevel 1 goto failed
)

if not exist ".venv\Scripts\pythonw.exe" goto failed
start "" ".venv\Scripts\pythonw.exe" -m wechat_meme_export.gui
exit /b 0

:no_python
echo Python 3.10 or newer was not found.>>"startup.log"
echo Install Python from https://www.python.org/downloads/windows/ and enable the Python launcher option.>>"startup.log"
exit /b 1

:failed
echo Startup failed. Review startup.log and check Python 3.10+ and internet access.>>"startup.log"
exit /b 1
