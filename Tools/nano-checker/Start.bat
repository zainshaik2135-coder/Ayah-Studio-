@echo off
title Nano checker
cd /d "%~dp0"
set "PY="
py -3 -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python was not found on this computer. Install it from python.org, then double-click Start.bat again.
  pause
  exit /b 1
)
%PY% serve.py
if errorlevel 1 pause
