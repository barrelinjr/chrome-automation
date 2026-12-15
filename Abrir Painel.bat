@echo off
setlocal
chcp 65001 >nul
title Painel - Chrome Automation
set "PANEL=%~dp0painel.ps1"
if not exist "%PANEL%" (
  echo Nao encontrei painel.ps1 nesta pasta.
  pause
  exit /b 1
)
where pwsh >nul 2>nul
if not errorlevel 1 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%PANEL%" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%PANEL%" %*
)
if errorlevel 1 pause
