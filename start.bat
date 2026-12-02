@echo off
title Google Workspace Admin Toolkit
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed.
  echo Download and install the LTS version from https://nodejs.org, then open this file again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo First run: installing, please wait...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

if not exist .env if exist .env.example (
  copy .env.example .env >nul
  echo Created .env - open it in Notepad and fill it in. See README.md.
)

node src\cli.js
pause
