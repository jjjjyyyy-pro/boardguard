@echo off
title BoardGuard - one click full loop
cd /d "C:\Users\jiayang\WorkBuddy\2026-12-04-12-39-52\dfm-agent"

set "NODE_EXE="
where node >nul 2>nul && set "NODE_EXE=node"
if not defined NODE_EXE if exist "C:\Users\jiayang\.workbuddy\binaries\node\versions\22.22.2-6\node.exe" set "NODE_EXE=C:\Users\jiayang\.workbuddy\binaries\node\versions\22.22.2-6\node.exe"
if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"

if not defined NODE_EXE (
  echo [ERROR] Node.js not found. Tell the assistant: NODE_NOT_FOUND
  pause
  exit /b 1
)

echo ==========================================================
echo   BoardGuard - one click
echo   build a bad board, diagnose, fix, re-check
echo ==========================================================
echo.
echo This creates a NEW project in EasyEDA. Takes 1-2 minutes.
echo.
"%NODE_EXE%" "tools\pipeline.js"
echo.
echo ==========================================================
echo   FINISHED. Tell the assistant: ok
echo ==========================================================
pause
