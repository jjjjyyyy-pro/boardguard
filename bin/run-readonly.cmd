@echo off
title BoardGuard - read current board (read only)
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
echo   BoardGuard - read the board you have open
echo   READ ONLY. Nothing will be created or changed.
echo ==========================================================
echo.
"%NODE_EXE%" "tools\run.js" "tools\read-only.js"
echo.
echo ==========================================================
echo   FINISHED. Tell the assistant: ok
echo ==========================================================
pause
