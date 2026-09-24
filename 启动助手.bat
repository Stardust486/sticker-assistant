@echo off
setlocal
cd /d "%~dp0"

set "PY_RUN="
where py >nul 2>nul && set "PY_RUN=py -3"
if not defined PY_RUN (
  where python >nul 2>nul && set "PY_RUN=python"
)
if not defined PY_RUN if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" set "PY_RUN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"

if not defined PY_RUN goto no_python
%PY_RUN% -c "import sys; raise SystemExit(sys.version_info < (3, 10))" >nul 2>nul
if errorlevel 1 goto no_python

if not exist ".venv\Scripts\python.exe" %PY_RUN% -m venv --system-site-packages .venv
if errorlevel 1 goto failed

set "PYTHONPATH=%~dp0src;%PYTHONPATH%"
.venv\Scripts\python.exe -c "import cryptography, PIL" >nul 2>nul
if errorlevel 1 (
  echo Installing required packages. Pip uses your configured package index or mirror.
  .venv\Scripts\python.exe -m pip install -e .
  if errorlevel 1 goto failed
)

.venv\Scripts\python.exe -m wechat_meme_export.gui
if errorlevel 1 goto failed
exit /b 0

:no_python
echo Python 3.10 or newer was not found.
echo Install Python from https://www.python.org/downloads/windows/ and enable the Python launcher option.
pause
exit /b 1

:failed
echo Startup failed. Review the error above and check Python 3.10+ and internet access.
pause
exit /b 1
